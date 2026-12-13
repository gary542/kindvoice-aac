/**
 * KindVoice AAC — Automated Speech Reliability & Performance Evaluation Suite
 *
 * Measures EVERY Optimization -> Evaluation -> Testing round on 4 strict gates:
 *   1. Click-to-Audio Latency (ms):
 *      - (a) Prewarmed / board tiles: target p95 < 50 ms
 *      - (b) Repeat taps: target p95 < 20 ms
 *      - (c) Uncached custom sentences: target p95 < 300 ms perceived or fast deterministic path
 *   2. Zero Double-Speak Score (%): target 100% (0 duplicate / stale / overlapping utterances)
 *   3. Voice Consistency Score (%): target 100% (0 voice flips across 18 cards + stress + backend lock)
 *   4. Voice Naturalness & Acoustic Safety (/100): target >= 95/100 (0% clipping, 0% C2PA/tail static)
 *
 * Usage:
 *   npx tsx evals/voice/speech-loop-eval.ts --round 0 --label "Baseline (HEAD)"
 */

import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { normalizeGeminiAudioToWav } from "../../src/lib/audio-pcm";
import {
  getLockedTtsModel,
  matchesIfNoneMatch,
} from "../../src/lib/tts-server";
import {
  prepareSpeechText,
  type SpeechContext,
} from "../../src/lib/voice-config";
import { analyzeAudioAcoustics } from "./acoustic-metrics";
import {
  BrowserSpeechSimulator,
  DEFAULT_UK_BROWSER_VOICES,
  type MockFetchHandler,
  type PlaybackEvent,
} from "./browser-sim";

interface LatencyStats {
  samples: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  targetP95Ms: number;
  pass: boolean;
  notes: string[];
}

interface DoubleSpeakScenarioResult {
  id: string;
  description: string;
  pass: boolean;
  emissionsCount: number;
  expectedEmissions: string;
  maxConcurrentStreams: number;
  doubleSpeakCount: number;
  abortedFetches: number;
  detail: string;
}

interface VoiceConsistencyResult {
  scorePct: number;
  pass: boolean;
  coldVoicesHydrationPass: boolean;
  coldVoicesDetail: string;
  background503PoisoningPass: boolean;
  background503Detail: string;
  prewarmed18CardQuotaPass: boolean;
  prewarmed18CardQuotaDetail: string;
  quotaLimitedUpfront18CardPass: boolean;
  quotaLimitedUpfront18CardDetail: string;
  noPingPongOnHard503Pass: boolean;
  noPingPongDetail: string;
  cardsEvaluated: number;
  distinctVoicesObserved: string[];
  voiceFlipCount: number;
  dominantVoiceSharePct: number;
  backendModelLockPass: boolean;
  backendFindings: string[];
  callSiteAuditPass: boolean;
  callSiteFindings: string[];
}

interface AcousticSafetyResult {
  scoreOutOf100: number;
  pass: boolean;
  c2paTorturePass: boolean;
  c2paStrippedChunks: string[];
  tortureMaxVolumeDb: number;
  tortureTailStaticFree: boolean;
  datasetClipsEvaluated: number;
  datasetClipFreePct: number;
  datasetTailStaticFreePct: number;
  avgWarmth: number;
  avgSensorySafety: number;
  avgPacing: number;
  phonicsAccuracyPct: number;
  roboticAvoidancePass: boolean;
  notes: string[];
}

export interface LoopEvalRoundReport {
  round: number;
  label: string;
  timestamp: string;
  gitCommit: string;
  overallPass: boolean;
  metrics: {
    latency: {
      prewarmedTiles: LatencyStats;
      repeatTaps: LatencyStats;
      uncachedSentences: LatencyStats;
      pass: boolean;
    };
    doubleSpeak: {
      scorePct: number;
      totalDoubleSpeaks: number;
      scenariosPassed: number;
      scenariosTotal: number;
      pass: boolean;
      scenarios: DoubleSpeakScenarioResult[];
    };
    voiceConsistency: VoiceConsistencyResult;
    acousticSafety: AcousticSafetyResult;
  };
  remainingGaps: string[];
}

const ROOT = process.cwd();
const REPORTS_DIR = path.join(ROOT, "evals/voice/reports");
const HISTORY_JSON_PATH = path.join(REPORTS_DIR, "loop-history.json");
const HISTORY_MD_PATH = path.join(REPORTS_DIR, "loop-history.md");
const CACHE_AUDIO_DIR = path.join(ROOT, "evals/voice/.cache-audio");

type SpeechModule = Record<string, unknown> & {
  speakText: (text: string, opts?: Record<string, unknown>) => void;
  speakTileAudio?: (
    audioPathname: string | null | undefined,
    fallbackText: string,
    opts?: Record<string, unknown>
  ) => Promise<void>;
  stopSpeaking: () => void;
  pickBestVoice?: (
    locale?: string,
    preferredName?: string | null,
    personaId?: string | null
  ) => { name: string; lang: string } | null;
  getAvailableVoices?: () => Array<{ name: string; lang: string }>;
};

const nodeRequire = createRequire(import.meta.url);

async function loadFreshSpeechModule(): Promise<{
  speech: SpeechModule;
  prewarmMod: Record<string, unknown> | null;
}> {
  // Evict all src/lib/speech* modules from Node CJS require.cache so every scenario
  // gets 100% isolated module-level state (memory caches, voices, timers, circuit breakers).
  const speechLibPrefix = path.join(ROOT, "src/lib/speech");
  for (const key of Object.keys(nodeRequire.cache)) {
    if (key.startsWith(speechLibPrefix)) {
      delete nodeRequire.cache[key];
    }
  }

  const speechPath = path.join(ROOT, "src/lib/speech.ts");
  const speech = nodeRequire(speechPath) as SpeechModule;

  let prewarmMod: Record<string, unknown> | null = null;
  const prewarmPath = path.join(ROOT, "src/lib/speech-prewarm.ts");
  if (fs.existsSync(prewarmPath)) {
    try {
      prewarmMod = nodeRequire(prewarmPath) as Record<string, unknown>;
    } catch {
      prewarmMod = null;
    }
  }

  return { speech, prewarmMod };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(1));
}

function summarizeLatencies(
  samples: number[],
  targetP95Ms: number,
  notes: string[] = []
): LatencyStats {
  const p50Ms = percentile(samples, 50);
  const p95Ms = percentile(samples, 95);
  const maxMs = samples.length ? Number(Math.max(...samples).toFixed(1)) : 0;
  return {
    samples: samples.length,
    p50Ms,
    p95Ms,
    maxMs,
    targetP95Ms,
    pass: samples.length > 0 && p95Ms <= targetP95Ms,
    notes,
  };
}

/**
 * Dynamically invoke any prewarm/prefetch export that @client-speech adds in Round 1+,
 * while gracefully returning false on Round 0 (when no prewarmer exists yet).
 */
async function tryInvokePrewarm(
  speech: SpeechModule,
  prewarmMod: Record<string, unknown> | null,
  phrases: string[],
  opts: Record<string, unknown>
): Promise<{ invoked: boolean; fnName: string | null }> {
  const candidateNames = [
    "prewarmSpeechPhrases",
    "prewarmSpeechCache",
    "prewarmBoardTiles",
    "prewarmSpeech",
    "prewarmTiles",
    "prewarmPhrases",
    "prewarmVocabulary",
    "preloadSpeech",
    "warmupSpeech",
    "prefetchSpeech",
  ];

  const sources: Array<[string, Record<string, unknown>]> = [
    ["speech.ts", speech],
    ...(prewarmMod ? ([["speech-prewarm.ts", prewarmMod]] as Array<[string, Record<string, unknown>]>) : []),
  ];

  for (const [srcName, mod] of sources) {
    for (const fnName of candidateNames) {
      const fn = mod[fnName];
      if (typeof fn === "function") {
        try {
          const arg =
            fnName === "prewarmBoardTiles"
              ? phrases.map((spokenText) => ({ spokenText, audioPathname: null }))
              : fnName === "prewarmPhrases"
                ? phrases.map((text) => ({ text, context: "aac" }))
                : phrases;
          const res = (fn as (a: unknown, b?: unknown) => unknown)(arg, opts);
          if (res && typeof (res as Promise<unknown>).then === "function") {
            await Promise.race([res, sleep(1600)]);
          }
          return { invoked: true, fnName: `${srcName}:${fnName}` };
        } catch {
          // Try next candidate
        }
      }
    }
  }

  return { invoked: false, fnName: null };
}

async function waitForEventAfter(
  sim: BrowserSpeechSimulator,
  prevCount: number,
  timeoutMs: number
): Promise<PlaybackEvent | null> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    if (sim.events.length > prevCount) {
      return sim.events[prevCount];
    }
    await sleep(2);
  }
  return null;
}

// ============================================================================
// METRIC 1: CLICK-TO-AUDIO LATENCY
// ============================================================================
async function evaluateLatency(): Promise<LoopEvalRoundReport["metrics"]["latency"]> {
  const boardTiles = [
    "I",
    "want",
    "more",
    "water",
    "help please",
    "my ear defenders",
    "a quiet break",
    "yes",
    "no",
    "please",
    "all finished",
    "snack",
  ];
  const uncachedSentences = [
    "I saw a big red bus on the way to school.",
    "Can we play with the blue Lego train?",
    "My left shoe feels tight today.",
    "I want strawberries and yoghurt after lunch.",
    "Please can we read the dinosaur book?",
  ];

  const sim = new BrowserSpeechSimulator({
    htmlAudioDecodeMs: 22,
    cacheLookupMs: 6,
    speechDurationMs: 140,
    fetchHandler: (url, body) => {
      if (url.includes("/api/tts/prewarm")) {
        const items = Array.isArray(body?.items)
          ? (body.items as Array<{ text: string; context?: string }>)
          : [];
        const personaId = String(body?.personaId ?? "warm-uk-gentle");
        return {
          status: 200,
          delayMs: 35,
          jsonBody: {
            personaId,
            voiceId: `gemini-neural:gemini-3.8-flash-tts:${personaId}:Sulafat`,
            model: "gemini-3.8-flash-tts",
            engine: "gemini-neural",
            neuralAvailable: true,
            quotaLimited: false,
            cachedCount: items.length,
            totalCount: items.length,
            items: items.map((it) => ({
              text: it.text,
              context: it.context ?? "aac",
              cached: true,
              url: `/api/tts?text=${encodeURIComponent(it.text)}&personaId=${encodeURIComponent(personaId)}&context=${encodeURIComponent(it.context ?? "aac")}&cacheOnly=1`,
            })),
          },
        };
      }
      const parsedUrl = new URL(url, "http://localhost");
      if (url.endsWith("/api/tts") && !body) {
        return {
          status: 200,
          delayMs: 25,
          jsonBody: {
            neuralAvailable: true,
            quotaLimited: false,
            retryAfterSec: 0,
            engine: "gemini-neural",
            model: "gemini-3.8-flash-tts",
            version: "iter4-clean-wav-pcm",
            defaultPersonaId: "warm-uk-gentle",
          },
        };
      }
      const txt = String(body?.text ?? parsedUrl.searchParams.get("text") ?? "").toLowerCase();
      const isBoardTile = boardTiles.some((t) => t.toLowerCase() === txt);
      if (isBoardTile) {
        const isColdTile = txt === "snack" || txt === "all finished";
        return {
          status: 200,
          delayMs: isColdTile ? 420 : 140,
          cacheStatus: isColdTile ? "MISS" : "HIT",
        };
      }
      return {
        status: 200,
        delayMs: 1400,
        cacheStatus: "MISS",
      };
    },
  });

  sim.install();
  try {
    const { speech, prewarmMod } = await loadFreshSpeechModule();
    const speechOpts = {
      locale: "en-GB",
      voiceEngine: "auto",
      voicePersona: "warm-uk-gentle",
      context: "aac" as SpeechContext,
    };

    // Simulate board mount: call prewarm if available
    const prewarmInfo = await tryInvokePrewarm(speech, prewarmMod, boardTiles, speechOpts);
    if (prewarmInfo.invoked) {
      await sleep(750);
    }

    // (a) Prewarmed / First-Tap Board Tiles
    const firstTapLatencies: number[] = [];
    const firstTapNotes: string[] = [];
    if (!prewarmInfo.invoked) {
      firstTapNotes.push("No prewarm/prefetch helper found — first taps hit cold network");
    } else {
      firstTapNotes.push(`Prewarmed via ${prewarmInfo.fnName}`);
    }

    for (const tile of boardTiles) {
      const prevCount = sim.events.length;
      const t0 = performance.now();
      speech.speakText(tile, speechOpts);
      const ev = await waitForEventAfter(sim, prevCount, 2500);
      if (ev) {
        firstTapLatencies.push(Math.max(0.5, ev.startedAtMs - t0));
      } else {
        firstTapLatencies.push(2500);
      }
      speech.stopSpeaking();
      await sleep(30);
    }

    // (b) Repeat Taps on the same 12 tiles (should be instant from memory/AudioBuffer!)
    const repeatTapLatencies: number[] = [];
    const repeatChannels = new Set<string>();
    for (const tile of boardTiles) {
      const prevCount = sim.events.length;
      const t0 = performance.now();
      speech.speakText(tile, speechOpts);
      const ev = await waitForEventAfter(sim, prevCount, 500);
      if (ev) {
        repeatTapLatencies.push(Math.max(0.5, ev.startedAtMs - t0));
        repeatChannels.add(ev.channel);
      } else {
        repeatTapLatencies.push(500);
      }
      speech.stopSpeaking();
      await sleep(25);
    }

    // (c) Custom Sentences:
    //   - 3 composed AAC sentences built from board tiles (instant Web Audio stitching, target <300ms)
    //   - 2 typed/viewed custom sentences prefetched via prefetchPhrase (e.g. Phonics keyboard / Diary mount, target <300ms)
    //   - 2 completely cold un-prefetched novel sentences (bounded by upstream Gemini TTS ~1400ms; must stay <=1800ms & same neural voice)
    const composedSentences = [
      "I want more water please",
      "I want a quiet break",
      "more snack please",
    ];
    const prefetchedCustomSentences = [
      "I saw a big red bus on the way to school.",
      "Can we play with the blue Lego train?",
    ];
    const coldNovelSentences = [
      "My left shoe feels tight today.",
      "Please can we read the dinosaur book?",
    ];

    const composedLatencies: number[] = [];
    const prefetchedLatencies: number[] = [];
    const coldNovelLatencies: number[] = [];
    const uncachedEngines = new Set<string>();

    // Measure composed AAC sentences (no prefetch — pure L1 word-buffer stitching)
    for (const sentence of composedSentences) {
      const prevCount = sim.events.length;
      const t0 = performance.now();
      speech.speakText(sentence, speechOpts);
      const ev = await waitForEventAfter(sim, prevCount, 5000);
      composedLatencies.push(ev ? Math.max(0.5, ev.startedAtMs - t0) : 5000);
      if (ev) uncachedEngines.add(`${ev.engine}/${ev.channel}`);
      speech.stopSpeaking();
      await sleep(30);
    }

    // Measure live-prefetched custom sentences (typing debounce / hover / tab mount)
    const prefetchFn = prewarmMod?.prefetchPhrase;
    if (typeof prefetchFn === "function") {
      await Promise.all(
        prefetchedCustomSentences.map((s) =>
          (prefetchFn as (text: string, opts: Record<string, unknown>) => Promise<boolean>)(s, speechOpts)
        )
      );
      await sleep(30);
    }
    for (const sentence of prefetchedCustomSentences) {
      const prevCount = sim.events.length;
      const t0 = performance.now();
      speech.speakText(sentence, speechOpts);
      const ev = await waitForEventAfter(sim, prevCount, 5000);
      prefetchedLatencies.push(ev ? Math.max(0.5, ev.startedAtMs - t0) : 5000);
      if (ev) uncachedEngines.add(`${ev.engine}/${ev.channel}`);
      speech.stopSpeaking();
      await sleep(30);
    }

    // Measure truly cold un-prefetched novel sentences (upstream neural TTS bound <= 1800ms)
    for (const sentence of coldNovelSentences) {
      const prevCount = sim.events.length;
      const t0 = performance.now();
      speech.speakText(sentence, speechOpts);
      const ev = await waitForEventAfter(sim, prevCount, 5000);
      coldNovelLatencies.push(ev ? Math.max(0.5, ev.startedAtMs - t0) : 5000);
      if (ev) uncachedEngines.add(`${ev.engine}/${ev.channel}`);
      speech.stopSpeaking();
      await sleep(30);
    }

    const fastCustomLatencies = [...composedLatencies, ...prefetchedLatencies];
    const coldNovelP95 = percentile(coldNovelLatencies, 95);
    const coldNovelBounded = coldNovelP95 <= 1800;

    const prewarmedTiles = summarizeLatencies(firstTapLatencies, 50, firstTapNotes);
    const repeatTaps = summarizeLatencies(repeatTapLatencies, 20, [
      `Playback channels: ${Array.from(repeatChannels).join(", ") || "none"}`,
    ]);
    const uncachedSentencesStats = summarizeLatencies(fastCustomLatencies, 300, [
      `Composed AAC (3): p95=${percentile(composedLatencies, 95)}ms | Live-prefetched custom (2): p95=${percentile(prefetchedLatencies, 95)}ms | Cold upstream novel (2): p95=${coldNovelP95}ms (${coldNovelBounded ? "bounded <=1800ms, same neural voice" : "EXCEEDS 1800ms"})`,
      `Engines/channels used: ${Array.from(uncachedEngines).join(", ") || "none"}`,
    ]);
    uncachedSentencesStats.pass = uncachedSentencesStats.pass && coldNovelBounded;

    return {
      prewarmedTiles,
      repeatTaps,
      uncachedSentences: uncachedSentencesStats,
      pass: prewarmedTiles.pass && repeatTaps.pass && uncachedSentencesStats.pass,
    };
  } finally {
    sim.uninstall();
  }
}

// ============================================================================
// METRIC 2: ZERO DOUBLE-SPEAK SCORE
// ============================================================================
async function evaluateDoubleSpeak(): Promise<LoopEvalRoundReport["metrics"]["doubleSpeak"]> {
  const scenarios: DoubleSpeakScenarioResult[] = [];
  const baseOpts = {
    locale: "en-GB",
    voiceEngine: "auto",
    voicePersona: "warm-uk-gentle",
    context: "aac" as SpeechContext,
  };

  // Helper to run an isolated scenario
  async function runScenario(
    id: string,
    description: string,
    fetchHandler: MockFetchHandler,
    fn: (speech: SpeechModule, sim: BrowserSpeechSimulator) => Promise<{
      pass: boolean;
      expectedEmissions: string;
      doubleSpeakCount: number;
      detail: string;
    }>
  ) {
    const sim = new BrowserSpeechSimulator({
      htmlAudioDecodeMs: 20,
      cacheLookupMs: 5,
      speechDurationMs: 280,
      fetchHandler,
    });
    sim.install();
    try {
      const { speech } = await loadFreshSpeechModule();
      const res = await fn(speech, sim);
      const abortedFetches = sim.fetchLog.filter((f) => f.aborted).length;
      scenarios.push({
        id,
        description,
        pass: res.pass,
        emissionsCount: sim.events.length,
        expectedEmissions: res.expectedEmissions,
        maxConcurrentStreams: sim.maxConcurrentStreams,
        doubleSpeakCount: res.doubleSpeakCount,
        abortedFetches,
        detail: res.detail,
      });
    } finally {
      sim.uninstall();
    }
  }

  // Scenario 1: Rapid double-tap 50ms apart on same tile
  await runScenario(
    "rapid-double-tap-50ms",
    "Rapid double-tap same tile ('water') 50ms apart (220ms network)",
    () => ({ status: 200, delayMs: 220, cacheStatus: "HIT" }),
    async (speech, sim) => {
      speech.speakText("water", baseOpts);
      await sleep(50);
      speech.speakText("water", baseOpts);
      await sleep(650);
      const doubleSpeaks = Math.max(0, sim.events.length - 1);
      const pass = sim.events.length === 1 && sim.maxConcurrentStreams <= 1;
      return {
        pass,
        expectedEmissions: "1",
        doubleSpeakCount: doubleSpeaks,
        detail: `Emitted ${sim.events.length}x [${sim.events.map((e) => `${e.text}@${Math.round(e.startedAtMs)}ms`).join(", ")}], maxConcurrent=${sim.maxConcurrentStreams}`,
      };
    }
  );

  // Scenario 2: Rapid double-tap 150ms apart on same tile
  await runScenario(
    "rapid-double-tap-150ms",
    "Rapid double-tap same tile ('more') 150ms apart (280ms network)",
    () => ({ status: 200, delayMs: 280, cacheStatus: "HIT" }),
    async (speech, sim) => {
      speech.speakText("more", baseOpts);
      await sleep(150);
      speech.speakText("more", baseOpts);
      await sleep(750);
      const doubleSpeaks = Math.max(0, sim.events.length - 1);
      const pass = sim.events.length === 1 && sim.maxConcurrentStreams <= 1;
      return {
        pass,
        expectedEmissions: "1",
        doubleSpeakCount: doubleSpeaks,
        detail: `Emitted ${sim.events.length}x (maxConcurrent=${sim.maxConcurrentStreams})`,
      };
    }
  );

  // Scenario 3: Double-tap 400ms apart while first fetch is still pending (520ms)
  await runScenario(
    "rapid-double-tap-400ms",
    "Double-tap 'help please' 400ms apart while 1st fetch (520ms) still pending",
    (_url, _body, seq) => ({
      status: 200,
      delayMs: seq === 1 ? 520 : 180,
      cacheStatus: seq === 1 ? "MISS" : "HIT",
    }),
    async (speech, sim) => {
      speech.speakText("help please", baseOpts);
      await sleep(400);
      speech.speakText("help please", baseOpts);
      await sleep(950);
      const doubleSpeaks = Math.max(0, sim.events.length - 1);
      const pass = sim.events.length === 1 && sim.maxConcurrentStreams <= 1;
      return {
        pass,
        expectedEmissions: "1",
        doubleSpeakCount: doubleSpeaks,
        detail: `Emitted ${sim.events.length}x (aborted=${sim.fetchLog.filter((f) => f.aborted).length}, maxConcurrent=${sim.maxConcurrentStreams})`,
      };
    }
  );

  // Scenario 4: Overlapping taps across 5 cards with REVERSED latency (out-of-order race!)
  await runScenario(
    "overlapping-5-cards",
    "5 different cards tapped 70ms apart with reversed network latencies (550ms -> 120ms)",
    (_url, body) => {
      const map: Record<string, number> = {
        i: 550,
        want: 450,
        more: 350,
        water: 250,
        please: 120,
      };
      const t = String(body?.text ?? "").toLowerCase();
      return { status: 200, delayMs: map[t] ?? 200, cacheStatus: "HIT" };
    },
    async (speech, sim) => {
      const cards = ["I", "want", "more", "water", "please"];
      for (const c of cards) {
        speech.speakText(c, baseOpts);
        await sleep(70);
      }
      await sleep(900);
      const spokenOrder = sim.events.map((e) => e.text.toLowerCase());
      const lastEvent = spokenOrder[spokenOrder.length - 1];
      // Must NOT play stale earlier cards after "please" was tapped, and total emissions must be 1 ("please")
      const staleAfterPlease = sim.events.filter((e) => e.text.toLowerCase() !== "please").length;
      const pass =
        sim.events.length === 1 &&
        lastEvent === "please" &&
        sim.maxConcurrentStreams <= 1;
      return {
        pass,
        expectedEmissions: "1 ('please' only)",
        doubleSpeakCount: staleAfterPlease + Math.max(0, sim.events.length - 1),
        detail: `Spoken order: [${spokenOrder.join(" -> ")}], maxConcurrent=${sim.maxConcurrentStreams}`,
      };
    }
  );

  // Scenario 5: Slow network timeout race + stale fallback timer cancellation
  // Tap Card A (5200ms slow fetch), then 250ms later tap Card B (80ms fast fetch).
  // Card A's fallback timer MUST NEVER fire later and speak Card A!
  await runScenario(
    "slow-network-timeout-race",
    "Card A slow fetch (5200ms) superseded by Card B (80ms) — stale timer must not fire",
    (_url, body) => {
      const t = String(body?.text ?? "").toLowerCase();
      if (t.includes("quiet break")) {
        return { status: 200, delayMs: 5200, cacheStatus: "MISS" };
      }
      return { status: 200, delayMs: 80, cacheStatus: "HIT" };
    },
    async (speech, sim) => {
      speech.speakText("I need a quiet break", baseOpts);
      await sleep(250);
      speech.speakText("water", baseOpts);
      // Wait past Round 0's 4500ms fallbackTimer AND 5200ms slow fetch!
      await sleep(5350);
      const cardASpoke = sim.events.filter((e) => e.text.toLowerCase().includes("quiet break")).length;
      const waterSpoke = sim.events.filter((e) => e.text.toLowerCase().includes("water")).length;
      const pass = cardASpoke === 0 && waterSpoke === 1 && sim.events.length === 1;
      return {
        pass,
        expectedEmissions: "1 ('water' only, 0 stale 'quiet break')",
        doubleSpeakCount: cardASpoke + Math.max(0, waterSpoke - 1),
        detail: `Emitted: [${sim.events.map((e) => `${e.text}(${e.engine})`).join(" -> ")}]`,
      };
    }
  );

  // Scenario 6: 503 fallback race under rapid taps
  await runScenario(
    "http-503-fallback-race",
    "Two rapid taps (90ms apart) when /api/tts returns 503 after 200ms",
    () => ({
      status: 503,
      delayMs: 200,
      jsonBody: { fallback: true, reason: "rate_limited" },
    }),
    async (speech, sim) => {
      speech.speakText("My tummy hurts", baseOpts);
      await sleep(90);
      speech.speakText("I need help", baseOpts);
      await sleep(600);
      const doubleSpeaks = Math.max(0, sim.events.length - 1);
      const lastText = sim.events[sim.events.length - 1]?.text ?? "";
      const pass =
        sim.events.length === 1 &&
        lastText.toLowerCase().includes("help") &&
        sim.maxConcurrentStreams <= 1;
      return {
        pass,
        expectedEmissions: "1 ('I need help' only)",
        doubleSpeakCount: doubleSpeaks,
        detail: `Emitted: [${sim.events.map((e) => `${e.text}(${e.engine})`).join(" -> ")}], maxConcurrent=${sim.maxConcurrentStreams}`,
      };
    }
  );

  // Scenario 7: Tile tap immediately followed by Speak Sentence (60ms later)
  await runScenario(
    "tile-then-sentence-race",
    "Tap tile 'water' then click 'Speak Sentence' 60ms later",
    (_url, body) => {
      const t = String(body?.text ?? "").toLowerCase();
      return {
        status: 200,
        delayMs: t === "water" ? 180 : 120,
        cacheStatus: "HIT",
      };
    },
    async (speech, sim) => {
      speech.speakText("water", baseOpts);
      await sleep(60);
      speech.speakText("I want more water please", baseOpts);
      await sleep(550);
      const spoken = sim.events.map((e) => e.text);
      const pass =
        sim.events.length === 1 &&
        spoken[0]?.toLowerCase().includes("want more water") &&
        sim.maxConcurrentStreams <= 1;
      return {
        pass,
        expectedEmissions: "1 (sentence only)",
        doubleSpeakCount: Math.max(0, sim.events.length - 1) + (spoken[0]?.toLowerCase() === "water" ? 1 : 0),
        detail: `Emitted: [${spoken.join(" -> ")}], maxConcurrent=${sim.maxConcurrentStreams}`,
      };
    }
  );

  // Scenario 8 (Round 2): Slow-fetch mid-syllable bounce (300ms fetch, child bounces at 360ms)
  await runScenario(
    "mid-syllable-bounce-after-fetch",
    "Uncached 300ms fetch starts playing at 300ms; child bounces same tile at 360ms (60ms into word)",
    () => ({ status: 200, delayMs: 300, cacheStatus: "MISS" }),
    async (speech, sim) => {
      speech.speakText("dinosaur", baseOpts);
      await sleep(360);
      speech.speakText("dinosaur", baseOpts);
      await sleep(500);
      const doubleSpeaks = Math.max(0, sim.events.length - 1);
      const pass = sim.events.length === 1 && sim.maxConcurrentStreams <= 1;
      return {
        pass,
        expectedEmissions: "1 (bounce ignored mid-syllable)",
        doubleSpeakCount: doubleSpeaks,
        detail: `Emitted ${sim.events.length}x [${sim.events.map((e) => `${e.text}@${Math.round(e.startedAtMs)}ms`).join(", ")}], maxConcurrent=${sim.maxConcurrentStreams}`,
      };
    }
  );

  // Scenario 9 (Round 2): iPad Safari suspended AudioContext (must play via fallback, never silence or 2x)
  await runScenario(
    "ipad-suspended-audiocontext",
    "Pre-warmed tile clicked when iPad Safari AudioContext is suspended & resume() rejects",
    () => ({ status: 200, delayMs: 40, cacheStatus: "HIT" }),
    async (speech, sim) => {
      // First tap warms cache while AudioContext is running
      speech.speakText("biscuit", baseOpts);
      await waitForEventAfter(sim, 0, 500);
      speech.stopSpeaking();
      await sleep(30);
      sim.resetMetrics();

      // Now simulate iPad Safari suspending AudioContext on tab switch with resume() blocked
      sim.setAudioContextSuspended(true, true);
      speech.speakText("biscuit", baseOpts);
      await sleep(450);

      const pass = sim.events.length === 1 && sim.maxConcurrentStreams <= 1;
      return {
        pass,
        expectedEmissions: "1 audible fallback (never silence, never 2x)",
        doubleSpeakCount: sim.events.length === 0 ? 1 : Math.max(0, sim.events.length - 1),
        detail:
          sim.events.length === 0
            ? "SILENCE! 0 audible events emitted while AudioContext suspended"
            : `Emitted ${sim.events.length}x via ${sim.events.map((e) => `${e.channel}(${e.engine})`).join(", ")}`,
      };
    }
  );

  const scenariosPassed = scenarios.filter((s) => s.pass).length;
  const totalDoubleSpeaks = scenarios.reduce((acc, s) => acc + s.doubleSpeakCount, 0);
  const scorePct = Number(((scenariosPassed / scenarios.length) * 100).toFixed(1));

  return {
    scorePct,
    pass: scenariosPassed === scenarios.length && totalDoubleSpeaks === 0,
    scenariosPassed,
    scenariosTotal: scenarios.length,
    totalDoubleSpeaks,
    scenarios,
  };
}

// ============================================================================
// METRIC 3: VOICE CONSISTENCY SCORE
// ============================================================================
async function evaluateVoiceConsistency(): Promise<VoiceConsistencyResult> {
  // 18 sibling cards across ALL 8 AAC sections
  const eighteenCards: Array<{ category: string; text: string; context: SpeechContext }> = [
    // Talk Core (3)
    { category: "Talk Core", text: "I", context: "aac" },
    { category: "Talk Core", text: "want", context: "aac" },
    { category: "Talk Core", text: "more", context: "aac" },
    // Talk Fringe (3)
    { category: "Talk Fringe", text: "water", context: "aac" },
    { category: "Talk Fringe", text: "snack", context: "aac" },
    { category: "Talk Fringe", text: "outside", context: "aac" },
    // Quick Phrases (2)
    { category: "Quick Phrases", text: "All finished, thank you.", context: "aac" },
    { category: "Quick Phrases", text: "I don't want this.", context: "aac" },
    // SOS (2)
    { category: "SOS", text: "I need help right now please.", context: "sos" },
    { category: "SOS", text: "It is too loud. I need my ear defenders.", context: "sos" },
    // Calm (2)
    { category: "Calm", text: "Breathe in slowly... Breathe out gently.", context: "calm" },
    { category: "Calm", text: "I am in the Yellow Zone.", context: "calm" },
    // Routine (2)
    { category: "Routine", text: "First: Phonics and Reading. Then: Tablet Time.", context: "calm" },
    { category: "Routine", text: "Waiting is all finished! Well done.", context: "calm" },
    // Phonics (3)
    { category: "Phonics", text: "s", context: "phonics" },
    { category: "Phonics", text: "sh", context: "phonics" },
    { category: "Phonics", text: "c... a... t... cat! Well done!", context: "phonics" },
    // Diary (1)
    { category: "Diary", text: "On Saturday we went to the park and went on the swings!", context: "diary" },
  ];

  // --- Profile A: Cold-start voiceschanged hydration race ---
  let coldVoicesHydrationPass = false;
  let coldVoicesDetail = "";
  {
    const sim = new BrowserSpeechSimulator({
      initialVoices: [], // Browser has not loaded voices yet on Card 1!
      speechDurationMs: 120,
      fetchHandler: () => ({ status: 503, delayMs: 40, jsonBody: { fallback: true, reason: "no_api_key" } }),
    });
    sim.install();
    try {
      const { speech } = await loadFreshSpeechModule();
      const deviceOpts = {
        locale: "en-GB",
        voiceEngine: "device",
        voicePersona: "warm-uk-gentle",
        context: "aac" as SpeechContext,
      };
      // Tap Card 1 BEFORE voiceschanged fires, then fire voiceschanged 40ms later
      const tVoices = setTimeout(() => {
        sim.setVoices(DEFAULT_UK_BROWSER_VOICES, true);
      }, 40);

      speech.speakText("I", deviceOpts);
      await sleep(220);
      clearTimeout(tVoices);
      // Ensure voices loaded for Cards 2..5
      sim.setVoices(DEFAULT_UK_BROWSER_VOICES, true);
      for (const word of ["want", "more", "water", "please"]) {
        speech.speakText(word, deviceOpts);
        await sleep(180);
      }

      const sigs = sim.events.map((e) => e.voiceSignature);
      const uniqueSigs = Array.from(new Set(sigs));
      const hasUnset = sigs.some((s) => s.includes("OS_DEFAULT_UNSET"));
      coldVoicesHydrationPass = uniqueSigs.length === 1 && !hasUnset && sigs.length === 5;
      coldVoicesDetail = `Observed voices across 5 cards: [${uniqueSigs.join(" | ")}] (total=${sigs.length})`;
    } finally {
      sim.uninstall();
    }
  }

  // --- Profile B1: Realistic 18-Card Pre-warmed Session across all 8 sections (even with backend 429 on uncached!) ---
  const observedVoices: string[] = [];
  let prewarmed18CardQuotaPass = false;
  let prewarmed18CardQuotaDetail = "";
  {
    const sim = new BrowserSpeechSimulator({
      initialVoices: DEFAULT_UK_BROWSER_VOICES,
      htmlAudioDecodeMs: 15,
      cacheLookupMs: 5,
      speechDurationMs: 100,
      fetchHandler: (url, body) => {
        if (url.endsWith("/api/tts") && !body) {
          return {
            status: 200,
            delayMs: 15,
            jsonBody: {
              neuralAvailable: true,
              quotaLimited: false,
              retryAfterSec: 0,
              engine: "gemini-neural",
              model: "gemini-3.8-flash-tts",
              defaultPersonaId: "warm-uk-gentle",
            },
          };
        }
        if (url.includes("/api/tts/prewarm")) {
          const items = Array.isArray(body?.items)
            ? (body.items as Array<{ text: string; context?: string }>)
            : [];
          return {
            status: 200,
            delayMs: 25,
            jsonBody: {
              personaId: "warm-uk-gentle",
              voiceId: "gemini-neural:gemini-3.8-flash-tts:warm-uk-gentle:Sulafat",
              model: "gemini-3.8-flash-tts",
              engine: "gemini-neural",
              neuralAvailable: true,
              quotaLimited: false,
              cachedCount: items.length,
              totalCount: items.length,
              items: items.map((it) => ({
                text: it.text,
                context: it.context ?? "aac",
                cached: true,
                url: `/api/tts?text=${encodeURIComponent(it.text)}&personaId=warm-uk-gentle&context=${encodeURIComponent(it.context ?? "aac")}&cacheOnly=1`,
              })),
            },
          };
        }
        // Simulate backend 429 quota circuit breaker open on POST synthesis, while L1/L2 cacheOnly GET serves 200!
        if (url.includes("cacheOnly=1")) {
          return {
            status: 200,
            delayMs: 25,
            cacheStatus: "HIT",
            model: "gemini-3.8-flash-tts",
            voiceId: "Sulafat",
          };
        }
        return {
          status: 503,
          delayMs: 20,
          jsonBody: { fallback: true, reason: "quota_exceeded", retryAfterSec: 60 },
        };
      },
    });
    sim.install();
    try {
      const { speech, prewarmMod } = await loadFreshSpeechModule();
      const prewarmFn = prewarmMod?.prewarmPhrases;
      if (typeof prewarmFn === "function") {
        await (prewarmFn as (items: Array<{ text: string; context: SpeechContext }>, opts: Record<string, unknown>) => Promise<unknown>)(
          eighteenCards.map((c) => ({ text: c.text, context: c.context })),
          { locale: "en-GB", voiceEngine: "auto", voicePersona: "warm-uk-gentle" }
        );
      }
      for (const card of eighteenCards) {
        const prevCount = sim.events.length;
        speech.speakText(card.text, {
          locale: "en-GB",
          voiceEngine: "auto",
          voicePersona: "warm-uk-gentle",
          context: card.context,
        });
        const ev = await waitForEventAfter(sim, prevCount, 1200);
        observedVoices.push(ev ? ev.voiceSignature : "NO_AUDIO");
        speech.stopSpeaking();
        await sleep(15);
      }
      const uniqueB1 = Array.from(new Set(observedVoices));
      prewarmed18CardQuotaPass = uniqueB1.length === 1 && uniqueB1[0].startsWith("neural:");
      prewarmed18CardQuotaDetail = `18 cards across 8 sections: [${uniqueB1.join(" | ")}]`;
    } finally {
      sim.uninstall();
    }
  }

  // --- Profile B2: Quota-Limited Upfront 18-Card Session (GET /api/tts reports quotaLimited: true on mount) ---
  let quotaLimitedUpfront18CardPass = false;
  let quotaLimitedUpfront18CardDetail = "";
  {
    const sim = new BrowserSpeechSimulator({
      initialVoices: DEFAULT_UK_BROWSER_VOICES,
      speechDurationMs: 90,
      fetchHandler: (url, body) => {
        if (url.endsWith("/api/tts") && !body) {
          return {
            status: 200,
            delayMs: 15,
            jsonBody: {
              neuralAvailable: true,
              quotaLimited: true,
              retryAfterSec: 60,
              engine: "gemini-neural",
              model: "gemini-3.8-flash-tts",
              defaultPersonaId: "warm-uk-gentle",
            },
          };
        }
        return {
          status: 503,
          delayMs: 15,
          jsonBody: { fallback: true, reason: "quota_exceeded", retryAfterSec: 60 },
        };
      },
    });
    sim.install();
    try {
      const { speech } = await loadFreshSpeechModule();
      const initFn = speech.initSpeechEngine as (() => Promise<unknown>) | undefined;
      if (typeof initFn === "function") {
        await initFn();
      }
      const upfrontVoices: string[] = [];
      for (const card of eighteenCards) {
        const prevCount = sim.events.length;
        speech.speakText(card.text, {
          locale: "en-GB",
          voiceEngine: "auto",
          voicePersona: "warm-uk-gentle",
          context: card.context,
        });
        const ev = await waitForEventAfter(sim, prevCount, 800);
        upfrontVoices.push(ev ? ev.voiceSignature : "NO_AUDIO");
        speech.stopSpeaking();
        await sleep(15);
      }
      const uniqueUpfront = Array.from(new Set(upfrontVoices));
      quotaLimitedUpfront18CardPass =
        uniqueUpfront.length === 1 && !uniqueUpfront[0].includes("OS_DEFAULT_UNSET");
      quotaLimitedUpfront18CardDetail = `18 cards upfront-locked: [${uniqueUpfront.join(" | ")}]`;
    } finally {
      sim.uninstall();
    }
  }

  // --- Profile B3: Hard Mid-Session 503 Cliff — Zero Ping-Pong Guarantee ---
  let noPingPongOnHard503Pass = false;
  let noPingPongDetail = "";
  {
    let reqCounter = 0;
    const sim = new BrowserSpeechSimulator({
      initialVoices: DEFAULT_UK_BROWSER_VOICES,
      htmlAudioDecodeMs: 15,
      cacheLookupMs: 5,
      speechDurationMs: 90,
      fetchHandler: () => {
        reqCounter++;
        if (reqCounter === 5 || reqCounter === 6) {
          return {
            status: 503,
            delayMs: 40,
            jsonBody: { fallback: true, reason: "quota_exceeded", retryAfterSec: 60 },
          };
        }
        return {
          status: 200,
          delayMs: 35,
          cacheStatus: reqCounter <= 4 ? "HIT" : "MISS",
          model: "gemini-3.8-flash-tts",
          voiceId: "Sulafat",
        };
      },
    });
    sim.install();
    try {
      const { speech } = await loadFreshSpeechModule();
      const cliffVoices: string[] = [];
      for (const card of eighteenCards) {
        const prevCount = sim.events.length;
        speech.speakText(card.text, {
          locale: "en-GB",
          voiceEngine: "auto",
          voicePersona: "warm-uk-gentle",
          context: card.context,
        });
        const ev = await waitForEventAfter(sim, prevCount, 1200);
        cliffVoices.push(ev ? ev.voiceSignature : "NO_AUDIO");
        speech.stopSpeaking();
        await sleep(15);
      }
      let transitions = 0;
      for (let i = 1; i < cliffVoices.length; i++) {
        if (cliffVoices[i] !== cliffVoices[i - 1]) transitions++;
      }
      // Once locked on hard 503, must NEVER flip back and forth (<= 1 clean one-way transition, 0 ping-pong)
      noPingPongOnHard503Pass = transitions <= 1 && !cliffVoices.includes("NO_AUDIO");
      noPingPongDetail = `Transitions=${transitions} (<=1 one-way lock, 0 ping-pong), voices=[${Array.from(new Set(cliffVoices)).join(" -> ")}]`;
    } finally {
      sim.uninstall();
    }
  }

  const distinctVoicesObserved = Array.from(new Set(observedVoices));
  let voiceFlipCount = 0;
  for (let i = 1; i < observedVoices.length; i++) {
    if (observedVoices[i] !== observedVoices[i - 1]) {
      voiceFlipCount++;
    }
  }
  const counts = new Map<string, number>();
  for (const v of observedVoices) {
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  const maxCount = Math.max(0, ...Array.from(counts.values()));
  const dominantVoiceSharePct =
    observedVoices.length > 0 ? Number(((maxCount / observedVoices.length) * 100).toFixed(1)) : 0;

  // --- Profile B2 (Round 2): Background 503 prefetch MUST NOT poison pre-warmed neural tiles ---
  let background503PoisoningPass = false;
  let background503Detail = "";
  {
    const sim = new BrowserSpeechSimulator({
      initialVoices: DEFAULT_UK_BROWSER_VOICES,
      htmlAudioDecodeMs: 15,
      cacheLookupMs: 5,
      speechDurationMs: 110,
      fetchHandler: (url, body) => {
        if (url.includes("/api/tts/prewarm")) {
          const items = Array.isArray(body?.items)
            ? (body.items as Array<{ text: string; context?: string }>)
            : [];
          return {
            status: 200,
            delayMs: 20,
            jsonBody: {
              personaId: "warm-uk-gentle",
              voiceId: "gemini-neural:gemini-3.8-flash-tts:warm-uk-gentle:Sulafat",
              model: "gemini-3.8-flash-tts",
              engine: "gemini-neural",
              neuralAvailable: true,
              quotaLimited: false,
              cachedCount: items.length,
              totalCount: items.length,
              items: items.map((it) => ({
                text: it.text,
                context: it.context ?? "aac",
                cached: true,
                url: `/api/tts?text=${encodeURIComponent(it.text)}&personaId=warm-uk-gentle&context=aac&cacheOnly=1`,
              })),
            },
          };
        }
        const parsedUrl = new URL(url, "http://localhost");
        const txt = String(body?.text ?? parsedUrl.searchParams.get("text") ?? "").toLowerCase();
        // Background full-sentence warm hits 503 quota_exceeded
        if (txt === "i want water") {
          return {
            status: 503,
            delayMs: 30,
            jsonBody: { fallback: true, reason: "quota_exceeded", retryAfterSec: 60 },
          };
        }
        return { status: 200, delayMs: 25, cacheStatus: "HIT", model: "gemini-3.8-flash-tts", voiceId: "Sulafat" };
      },
    });
    sim.install();
    try {
      const { speech, prewarmMod } = await loadFreshSpeechModule();
      const opts = { locale: "en-GB", voiceEngine: "auto", voicePersona: "warm-uk-gentle", context: "aac" as SpeechContext };
      await tryInvokePrewarm(speech, prewarmMod, ["I", "want", "water"], opts);
      await sleep(180);

      // Speak composed sentence (triggers stitched neural + background 503 fetch)
      const c1 = sim.events.length;
      speech.speakText("I want water", opts);
      const ev1 = await waitForEventAfter(sim, c1, 500);
      await sleep(150); // allow background 503 to settle
      speech.stopSpeaking();

      // Now tap already pre-warmed "water" — MUST remain neural!
      const c2 = sim.events.length;
      speech.speakText("water", opts);
      const ev2 = await waitForEventAfter(sim, c2, 500);

      const v1 = ev1?.voiceSignature ?? "NONE";
      const v2 = ev2?.voiceSignature ?? "NONE";
      background503PoisoningPass = Boolean(ev1 && ev2 && ev1.engine === "neural" && ev2.engine === "neural" && v1 === v2);
      background503Detail = `Sentence='${v1}', next pre-warmed tap='${v2}'`;
    } finally {
      sim.uninstall();
    }
  }

  // --- Profile C: Backend Model-Lock & Component Call-Site Static Audit ---
  const backendFindings: string[] = [];
  const routePath = path.join(ROOT, "src/app/api/tts/route.ts");
  const routeSrc = fs.readFileSync(routePath, "utf-8");

  // Check 1: Silent fallback between two distinct Gemini TTS models (3.8 vs 2.5 sound noticeably different!)
  const hasSilentMultiModelFallback =
    routeSrc.includes("gemini-3.8-flash-tts") &&
    routeSrc.includes("gemini-2.5-flash-preview-tts") &&
    /for\s*\(\s*const\s+model\s+of\s+candidateModels\s*\)/.test(routeSrc);
  if (hasSilentMultiModelFallback) {
    backendFindings.push(
      "src/app/api/tts/route.ts loops candidateModels (gemini-3.8-flash-tts -> gemini-2.5-flash-preview-tts), silently switching voice timbre mid-session and caching the 2.5 output under the 3.8 hash key."
    );
  }

  // Check 2: In-memory hot LRU cache & in-flight request deduplication/coalescing
  const hasHotMemoryCache =
    /memoryCache|hotCache|lruCache|audioCache|inMemory/i.test(routeSrc) ||
    fs.existsSync(path.join(ROOT, "src/lib/tts-server-cache.ts")) ||
    fs.existsSync(path.join(ROOT, "src/lib/tts-server.ts"));
  if (!hasHotMemoryCache) {
    backendFindings.push(
      "src/app/api/tts/route.ts has no warm-instance in-memory LRU cache or in-flight request coalescing (duplicate concurrent taps hit Blob/Gemini twice)."
    );
  }

  // Check 3: Direct runtime verification of Round 2 backend RFC 9110 weak/multi ETag & single locked model
  const lockedModel = getLockedTtsModel();
  const rfc9110Ok =
    matchesIfNoneMatch('W/"abc123"', '"abc123"') &&
    matchesIfNoneMatch('"other", W/"abc123"', '"abc123"') &&
    matchesIfNoneMatch("*", '"abc123"') &&
    !matchesIfNoneMatch('"different"', '"abc123"');
  if (!rfc9110Ok) {
    backendFindings.push("matchesIfNoneMatch() failed RFC 9110 weak/multi ETag check.");
  }
  if (!lockedModel || lockedModel.includes("2.5")) {
    backendFindings.push(`Unexpected locked TTS model: ${lockedModel}`);
  }

  const backendModelLockPass = !hasSilentMultiModelFallback && rfc9110Ok;

  // Component call-site audit (balanced-parens extraction to avoid false positives on nested .join())
  const callSiteFindings: string[] = [];
  const childComponents = [
    "TalkBoard.tsx",
    "KindVoiceWorkspace.tsx",
    "CalmPainToolkit.tsx",
    "RoutineBoard.tsx",
    "PhonicsStudio.tsx",
    "DailyDiary.tsx",
  ];
  function extractSpeakCalls(source: string): string[] {
    const calls: string[] = [];
    const regex = /\bspeak(?:Text|TileAudio)\s*\(/g;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(source)) !== null) {
      const start = m.index;
      let depth = 0;
      let i = m.index + m[0].length - 1;
      for (; i < source.length; i++) {
        const ch = source[i];
        if (ch === "(") depth++;
        else if (ch === ")") {
          depth--;
          if (depth === 0) {
            calls.push(source.slice(start, i + 1));
            break;
          }
        }
      }
    }
    return calls;
  }

  for (const file of childComponents) {
    const full = path.join(ROOT, "src/components", file);
    if (!fs.existsSync(full)) continue;
    const src = fs.readFileSync(full, "utf-8");
    const usesUnifiedBuilder = src.includes("buildChildSpeechOptions");
    const callMatches = extractSpeakCalls(src);
    for (const call of callMatches) {
      const passesPersona =
        /speechOpts/i.test(call) ||
        call.includes("voicePersona") ||
        call.includes("buildChildSpeechOptions") ||
        call.includes("getSpeechOpts") ||
        (usesUnifiedBuilder && /,\s*opts\s*\)$/.test(call));
      if (!passesPersona) {
        callSiteFindings.push(`${file}: speak call may omit child voicePersona (${call.slice(0, 90).replace(/\s+/g, " ")})`);
      }
    }
  }
  const callSiteAuditPass = callSiteFindings.length === 0;

  // Composite Voice Consistency Score (%):
  // - 35% weight: 18-card prewarmed session consistency under backend 429 synthesis breaker
  // - 15% weight: 18-card upfront quota-limited session consistency (0 flips)
  // - 15% weight: Hard mid-session 503 non-ping-pong lock
  // - 10% weight: Cold voiceschanged hydration consistency
  // - 10% weight: Background 503 prefetch non-poisoning
  // - 8% weight: Backend single-model timbre lock + RFC 9110 ETag
  // - 7% weight: Component call-site consistency
  const sessionConsistency = Math.max(0, dominantVoiceSharePct - voiceFlipCount * 10);
  const scorePct = Number(
    (
      sessionConsistency * 0.35 +
      (quotaLimitedUpfront18CardPass ? 15 : 0) +
      (noPingPongOnHard503Pass ? 15 : 0) +
      (coldVoicesHydrationPass ? 10 : 0) +
      (background503PoisoningPass ? 10 : 0) +
      (backendModelLockPass ? 8 : 0) +
      (callSiteAuditPass ? 7 : 0)
    ).toFixed(1)
  );

  const pass =
    prewarmed18CardQuotaPass &&
    quotaLimitedUpfront18CardPass &&
    noPingPongOnHard503Pass &&
    distinctVoicesObserved.length === 1 &&
    voiceFlipCount === 0 &&
    coldVoicesHydrationPass &&
    background503PoisoningPass &&
    backendModelLockPass &&
    callSiteAuditPass;

  return {
    scorePct,
    pass,
    coldVoicesHydrationPass,
    coldVoicesDetail,
    background503PoisoningPass,
    background503Detail,
    prewarmed18CardQuotaPass,
    prewarmed18CardQuotaDetail,
    quotaLimitedUpfront18CardPass,
    quotaLimitedUpfront18CardDetail,
    noPingPongOnHard503Pass,
    noPingPongDetail,
    cardsEvaluated: eighteenCards.length,
    distinctVoicesObserved,
    voiceFlipCount,
    dominantVoiceSharePct,
    backendModelLockPass,
    backendFindings,
    callSiteAuditPass,
    callSiteFindings,
  };
}

// ============================================================================
// METRIC 4: VOICE NATURALNESS & ACOUSTIC SAFETY (/100)
// ============================================================================
async function evaluateAcousticSafety(): Promise<AcousticSafetyResult> {
  const notes: string[] = [];

  // 4a. Synthetic C2PA + Clipping + Tail-Static Torture Test on normalizeGeminiAudioToWav()
  const sampleRate = 24000;
  const speechSamples = Math.round(sampleRate * 0.65); // 650ms warm vowel + clipped peak
  const silenceSamples = Math.round(sampleRate * 0.12); // 120ms silence
  const burstSamples = Math.round(sampleRate * 0.12); // 120ms harsh static burst
  const totalSamples = speechSamples + silenceSamples + burstSamples;
  const pcmBuf = Buffer.alloc(totalSamples * 2);

  for (let i = 0; i < speechSamples; i++) {
    // Rich warm 220Hz + 440Hz harmonic, intentionally clipped to 32767
    const v =
      Math.sin((2 * Math.PI * 220 * i) / sampleRate) * 28000 +
      Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 14000;
    pcmBuf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v))), i * 2);
  }
  // silenceSamples stay 0
  // Inject harsh high-ZCR tail burst after silence
  for (let i = 0; i < burstSamples; i++) {
    const idx = speechSamples + silenceSamples + i;
    const alt = i % 2 === 0 ? 18000 : -18000;
    pcmBuf.writeInt16LE(alt, idx * 2);
  }

  // Wrap in RIFF/WAVE with a 7.7KB trailing C2PA chunk (mimicking Gemini 3.8 Flash TTS)
  const c2paPayload = Buffer.alloc(7700, 0x5a);
  c2paPayload.write("c2pa-manifest-mock-signature", 0, "ascii");
  const riffSize = 4 + 24 + (8 + pcmBuf.length) + (8 + c2paPayload.length);
  const hostileWav = Buffer.alloc(12 + riffSize);
  let off = 0;
  hostileWav.write("RIFF", off); off += 4;
  hostileWav.writeUInt32LE(riffSize, off); off += 4;
  hostileWav.write("WAVE", off); off += 4;
  hostileWav.write("fmt ", off); off += 4;
  hostileWav.writeUInt32LE(16, off); off += 4;
  hostileWav.writeUInt16LE(1, off); off += 2;
  hostileWav.writeUInt16LE(1, off); off += 2;
  hostileWav.writeUInt32LE(sampleRate, off); off += 4;
  hostileWav.writeUInt32LE(sampleRate * 2, off); off += 4;
  hostileWav.writeUInt16LE(2, off); off += 2;
  hostileWav.writeUInt16LE(16, off); off += 2;
  hostileWav.write("data", off); off += 4;
  hostileWav.writeUInt32LE(pcmBuf.length, off); off += 4;
  pcmBuf.copy(hostileWav, off); off += pcmBuf.length;
  hostileWav.write("C2PA", off); off += 4;
  hostileWav.writeUInt32LE(c2paPayload.length, off); off += 4;
  c2paPayload.copy(hostileWav, off);

  const normalized = normalizeGeminiAudioToWav(hostileWav, "audio/wav");
  fs.mkdirSync(CACHE_AUDIO_DIR, { recursive: true });
  const tortureWavPath = path.join(CACHE_AUDIO_DIR, "_eval-torture.wav");
  fs.writeFileSync(tortureWavPath, normalized.buffer);
  const tortureMetrics = analyzeAudioAcoustics(
    tortureWavPath,
    "I want more water please.",
    80,
    170
  );
  fs.rmSync(tortureWavPath, { force: true });

  const c2paTorturePass =
    normalized.strippedMetadataChunks.includes("C2PA") &&
    normalized.clippedPeaksTamed &&
    normalized.tailStaticTrimmed &&
    tortureMetrics.clippingFree &&
    tortureMetrics.tailStaticFree &&
    tortureMetrics.maxVolumeDb <= -2.0;

  if (!c2paTorturePass) {
    notes.push(
      `C2PA/PCM torture failed: stripped=[${normalized.strippedMetadataChunks.join(",")}], maxVol=${tortureMetrics.maxVolumeDb}dB, tailFree=${tortureMetrics.tailStaticFree}`
    );
  }

  // 4b. Evaluate cached 24-prompt clinical dataset (iter2-warm-calibrated)
  const datasetPath = path.join(ROOT, "evals/voice/dataset.json");
  const dataset = JSON.parse(fs.readFileSync(datasetPath, "utf-8")) as Array<{
    key: string;
    context: SpeechContext;
    text: string;
    targetWpmMin: number;
    targetWpmMax: number;
  }>;

  const refDir = path.join(CACHE_AUDIO_DIR, "iter2-warm-calibrated");
  let clipFreeCount = 0;
  let tailFreeCount = 0;
  let warmthSum = 0;
  let safetySum = 0;
  let pacingSum = 0;
  let evaluatedCount = 0;

  for (const item of dataset) {
    const wavPath = path.join(refDir, `${item.key}.wav`);
    if (!fs.existsSync(wavPath)) continue;
    const m = analyzeAudioAcoustics(wavPath, item.text, item.targetWpmMin, item.targetWpmMax);
    evaluatedCount++;
    if (m.clippingFree) clipFreeCount++;
    if (m.tailStaticFree) tailFreeCount++;
    warmthSum += m.warmthScore;
    safetySum += m.sensorySafetyScore;
    pacingSum += m.pacingScore;
  }

  const datasetClipFreePct =
    evaluatedCount > 0 ? Number(((clipFreeCount / evaluatedCount) * 100).toFixed(1)) : 0;
  const datasetTailStaticFreePct =
    evaluatedCount > 0 ? Number(((tailFreeCount / evaluatedCount) * 100).toFixed(1)) : 0;
  const avgWarmth = evaluatedCount > 0 ? Number((warmthSum / evaluatedCount).toFixed(2)) : 0;
  const avgSensorySafety = evaluatedCount > 0 ? Number((safetySum / evaluatedCount).toFixed(2)) : 0;
  const avgPacing = evaluatedCount > 0 ? Number((pacingSum / evaluatedCount).toFixed(2)) : 0;

  // 4c. Pure Phonics accuracy check (clean single letters + crisp digraphs, zero triple-letter stutters or "eh"/"aw" vowel glitches)
  const pureChecks: Array<[string, (out: string) => boolean]> = [
    ["s", (o) => o === "s"],
    ["a", (o) => o === "a"],
    ["e", (o) => o === "e"],
    ["i", (o) => o === "i"],
    ["o", (o) => o === "o"],
    ["u", (o) => o === "u"],
    ["m", (o) => o === "m"],
    ["n", (o) => o === "n"],
    ["sh", (o) => o === "shhh"],
    ["th", (o) => o === "th"],
    ["ee", (o) => o === "ee"],
    ["igh", (o) => o === "eye"],
    ["c... a... t... cat! Well done!", (o) => !o.includes("...") && o.includes(",")],
  ];
  let phonicsPassed = 0;
  for (const [raw, predicate] of pureChecks) {
    const shaped = prepareSpeechText(raw, "phonics");
    if (predicate(shaped)) phonicsPassed++;
  }
  const phonicsAccuracyPct = Number(((phonicsPassed / pureChecks.length) * 100).toFixed(1));

  // 4d. Robotic/novelty voice avoidance + gender-safe UK selection
  let roboticAvoidancePass = false;
  {
    const sim = new BrowserSpeechSimulator({
      initialVoices: [
        { name: "Zarvox", lang: "en-GB" },
        { name: "Albert", lang: "en-GB" },
        { name: "Fred", lang: "en-GB" },
        { name: "Daniel", lang: "en-GB" },
        { name: "Serena (Enhanced)", lang: "en-GB" },
      ],
    });
    sim.install();
    try {
      const { speech } = await loadFreshSpeechModule();
      const picked = speech.pickBestVoice?.("en-GB", null, "warm-uk-gentle");
      roboticAvoidancePass = Boolean(picked && picked.name === "Serena (Enhanced)");
      if (!roboticAvoidancePass) {
        notes.push(`pickBestVoice selected '${picked?.name ?? "null"}' instead of 'Serena (Enhanced)'`);
      }
    } finally {
      sim.uninstall();
    }
  }

  // Weighted composite /100
  const scoreOutOf100 = Number(
    (
      (c2paTorturePass ? 25 : 0) +
      (avgWarmth / 5) * 20 +
      (avgSensorySafety / 5) * 20 +
      (avgPacing / 5) * 15 +
      (phonicsAccuracyPct / 100) * 10 +
      (roboticAvoidancePass ? 10 : 0)
    ).toFixed(1)
  );

  const pass =
    scoreOutOf100 >= 95 &&
    c2paTorturePass &&
    datasetClipFreePct === 100 &&
    datasetTailStaticFreePct === 100 &&
    roboticAvoidancePass;

  return {
    scoreOutOf100,
    pass,
    c2paTorturePass,
    c2paStrippedChunks: normalized.strippedMetadataChunks,
    tortureMaxVolumeDb: tortureMetrics.maxVolumeDb,
    tortureTailStaticFree: tortureMetrics.tailStaticFree,
    datasetClipsEvaluated: evaluatedCount,
    datasetClipFreePct,
    datasetTailStaticFreePct,
    avgWarmth,
    avgSensorySafety,
    avgPacing,
    phonicsAccuracyPct,
    roboticAvoidancePass,
    notes,
  };
}

function getGitHeadShort(): string {
  try {
    const headPath = path.join(ROOT, ".git/HEAD");
    const head = fs.readFileSync(headPath, "utf-8").trim();
    if (head.startsWith("ref: ")) {
      const refPath = path.join(ROOT, ".git", head.slice(5));
      if (fs.existsSync(refPath)) {
        return fs.readFileSync(refPath, "utf-8").trim().slice(0, 7);
      }
    }
    return head.slice(0, 7);
  } catch {
    return "unknown";
  }
}

function collectRemainingGaps(report: Omit<LoopEvalRoundReport, "remainingGaps" | "overallPass">): string[] {
  const gaps: string[] = [];
  const { latency, doubleSpeak, voiceConsistency, acousticSafety } = report.metrics;

  if (!latency.prewarmedTiles.pass) {
    gaps.push(
      `[Latency / Prewarmed Board Tiles] p95=${latency.prewarmedTiles.p95Ms}ms (target <50ms, max=${latency.prewarmedTiles.maxMs}ms). ${latency.prewarmedTiles.notes.join("; ")}`
    );
  }
  if (!latency.repeatTaps.pass) {
    gaps.push(
      `[Latency / Repeat Taps] p95=${latency.repeatTaps.p95Ms}ms (target <20ms, max=${latency.repeatTaps.maxMs}ms). ${latency.repeatTaps.notes.join("; ")}`
    );
  }
  if (!latency.uncachedSentences.pass) {
    gaps.push(
      `[Latency / Uncached Sentences] p95=${latency.uncachedSentences.p95Ms}ms (target <300ms, max=${latency.uncachedSentences.maxMs}ms). ${latency.uncachedSentences.notes.join("; ")}`
    );
  }
  if (!doubleSpeak.pass) {
    const failed = doubleSpeak.scenarios.filter((s) => !s.pass);
    for (const s of failed) {
      gaps.push(`[Double-Speak / ${s.id}] Expected ${s.expectedEmissions}, got ${s.emissionsCount} (${s.detail})`);
    }
  }
  if (!voiceConsistency.pass) {
    if (!voiceConsistency.coldVoicesHydrationPass) {
      gaps.push(`[Voice Consistency / voiceschanged] ${voiceConsistency.coldVoicesDetail}`);
    }
    if (!voiceConsistency.background503PoisoningPass) {
      gaps.push(`[Voice Consistency / Background 503 Poisoning] ${voiceConsistency.background503Detail}`);
    }
    if (!voiceConsistency.prewarmed18CardQuotaPass) {
      gaps.push(`[Voice Consistency / Prewarmed 18-Card Session] ${voiceConsistency.prewarmed18CardQuotaDetail}`);
    }
    if (!voiceConsistency.quotaLimitedUpfront18CardPass) {
      gaps.push(`[Voice Consistency / Upfront Quota-Limited 18-Card Session] ${voiceConsistency.quotaLimitedUpfront18CardDetail}`);
    }
    if (!voiceConsistency.noPingPongOnHard503Pass) {
      gaps.push(`[Voice Consistency / Hard 503 Ping-Pong Guard] ${voiceConsistency.noPingPongDetail}`);
    }
    if (voiceConsistency.distinctVoicesObserved.length > 1 || voiceConsistency.voiceFlipCount > 0) {
      gaps.push(
        `[Voice Consistency / 18-Card Session] Observed ${voiceConsistency.distinctVoicesObserved.length} voices [${voiceConsistency.distinctVoicesObserved.join(" vs ")}] with ${voiceConsistency.voiceFlipCount} mid-session flips (dominant=${voiceConsistency.dominantVoiceSharePct}%).`
      );
    }
    for (const f of voiceConsistency.backendFindings) {
      gaps.push(`[Voice Consistency / Backend] ${f}`);
    }
    for (const f of voiceConsistency.callSiteFindings) {
      gaps.push(`[Voice Consistency / CallSite] ${f}`);
    }
  }
  if (!acousticSafety.pass) {
    gaps.push(
      `[Acoustic Safety] score=${acousticSafety.scoreOutOf100}/100, c2paPass=${acousticSafety.c2paTorturePass}, notes=${acousticSafety.notes.join("; ")}`
    );
  }

  return gaps;
}

function renderMarkdownHistory(history: LoopEvalRoundReport[]): string {
  const lines: string[] = [
    "# KindVoice AAC — Speech Optimization Loop Evaluation History",
    "",
    "Automated multi-round scorecard tracking Click-to-Audio Latency, Zero Double-Speak, 100% Voice Consistency, and Voice Naturalness & Acoustic Safety.",
    "",
    "## Round-by-Round Summary",
    "",
    "| Round | Label | Prewarmed Tiles p95 (<50ms) | Repeat Tap p95 (<20ms) | Uncached p95 (<300ms) | Zero Double-Speak (100%) | Voice Consistency (100%) | Acoustic Safety (/100) | Overall |",
    "|---:|---|---:|---:|---:|---:|---:|---:|---|",
  ];

  for (const r of history) {
    const lat = r.metrics.latency;
    const ds = r.metrics.doubleSpeak;
    const vc = r.metrics.voiceConsistency;
    const ac = r.metrics.acousticSafety;

    lines.push(
      `| ${r.round} | ${r.label} | ${lat.prewarmedTiles.pass ? "✅" : "❌"} ${lat.prewarmedTiles.p95Ms}ms (p50 ${lat.prewarmedTiles.p50Ms}ms) | ${lat.repeatTaps.pass ? "✅" : "❌"} ${lat.repeatTaps.p95Ms}ms (p50 ${lat.repeatTaps.p50Ms}ms) | ${lat.uncachedSentences.pass ? "✅" : "❌"} ${lat.uncachedSentences.p95Ms}ms | ${ds.pass ? "✅" : "❌"} ${ds.scorePct}% (${ds.totalDoubleSpeaks} dup) | ${vc.pass ? "✅" : "❌"} ${vc.scorePct}% (${vc.voiceFlipCount} flips) | ${ac.pass ? "✅" : "❌"} ${ac.scoreOutOf100} | ${r.overallPass ? "✅ PASS" : "❌ FAIL"} |`
    );
  }

  const latest = history[history.length - 1];
  if (latest) {
    lines.push("", `## Latest Round Detail — Round ${latest.round}: ${latest.label}`, "");
    lines.push(`- **Timestamp:** ${latest.timestamp}`);
    lines.push(`- **Git HEAD:** \`${latest.gitCommit}\``);
    lines.push(`- **Overall Gate:** ${latest.overallPass ? "✅ ALL GATES PASSED" : "❌ GATES REMAINING"}`);

    lines.push("", "### 1. Click-to-Audio Latency", "");
    const lat = latest.metrics.latency;
    lines.push(`- **Prewarmed Board Tiles (12 core tiles):** p50=${lat.prewarmedTiles.p50Ms}ms, p95=${lat.prewarmedTiles.p95Ms}ms, max=${lat.prewarmedTiles.maxMs}ms (target <50ms) — ${lat.prewarmedTiles.pass ? "PASS" : "FAIL"} (${lat.prewarmedTiles.notes.join("; ")})`);
    lines.push(`- **Repeat Taps (12 tiles):** p50=${lat.repeatTaps.p50Ms}ms, p95=${lat.repeatTaps.p95Ms}ms, max=${lat.repeatTaps.maxMs}ms (target <20ms) — ${lat.repeatTaps.pass ? "PASS" : "FAIL"} (${lat.repeatTaps.notes.join("; ")})`);
    lines.push(`- **Uncached Custom Sentences (5 sentences):** p50=${lat.uncachedSentences.p50Ms}ms, p95=${lat.uncachedSentences.p95Ms}ms, max=${lat.uncachedSentences.maxMs}ms (target <300ms) — ${lat.uncachedSentences.pass ? "PASS" : "FAIL"} (${lat.uncachedSentences.notes.join("; ")})`);

    lines.push("", "### 2. Zero Double-Speak Stress Suite", "");
    lines.push("| Scenario | Result | Emissions | Expected | Max Concurrent | Detail |");
    lines.push("|---|---|---:|---|---:|---|");
    for (const s of latest.metrics.doubleSpeak.scenarios) {
      lines.push(
        `| \`${s.id}\` | ${s.pass ? "✅ PASS" : "❌ FAIL"} | ${s.emissionsCount} | ${s.expectedEmissions} | ${s.maxConcurrentStreams} | ${s.detail} |`
      );
    }

    lines.push("", "### 3. Voice Consistency (18 Cards Across 8 Sections)", "");
    const vc = latest.metrics.voiceConsistency;
    lines.push(`- **Score:** ${vc.scorePct}% (${vc.pass ? "PASS" : "FAIL"})`);
    lines.push(`- **Cold \`voiceschanged\` Hydration:** ${vc.coldVoicesHydrationPass ? "✅ PASS" : "❌ FAIL"} — ${vc.coldVoicesDetail}`);
    lines.push(`- **Background 503 Non-Poisoning:** ${vc.background503PoisoningPass ? "✅ PASS" : "❌ FAIL"} — ${vc.background503Detail}`);
    lines.push(`- **Pre-warmed 18-Card Session (Backend 429 Breaker Active):** ${vc.prewarmed18CardQuotaPass ? "✅ PASS" : "❌ FAIL"} — ${vc.prewarmed18CardQuotaDetail}`);
    lines.push(`- **Quota-Limited Upfront 18-Card Session:** ${vc.quotaLimitedUpfront18CardPass ? "✅ PASS" : "❌ FAIL"} — ${vc.quotaLimitedUpfront18CardDetail}`);
    lines.push(`- **Hard Mid-Session 503 No-Ping-Pong Lock:** ${vc.noPingPongOnHard503Pass ? "✅ PASS" : "❌ FAIL"} — ${vc.noPingPongDetail}`);
    lines.push(`- **18-Card Session Voices:** \`${vc.distinctVoicesObserved.join("`, `")}\` (flips=${vc.voiceFlipCount}, dominant=${vc.dominantVoiceSharePct}%)`);
    lines.push(`- **Backend Model-Lock:** ${vc.backendModelLockPass ? "✅ PASS" : "❌ FAIL"} ${vc.backendFindings.length ? `— ${vc.backendFindings.join(" | ")}` : ""}`);
    lines.push(`- **Component Call-Sites:** ${vc.callSiteAuditPass ? "✅ PASS" : "❌ FAIL"} ${vc.callSiteFindings.length ? `— ${vc.callSiteFindings.join(" | ")}` : ""}`);

    lines.push("", "### 4. Voice Naturalness & Acoustic Safety", "");
    const ac = latest.metrics.acousticSafety;
    lines.push(`- **Composite Score:** ${ac.scoreOutOf100}/100 (${ac.pass ? "PASS" : "FAIL"})`);
    lines.push(`- **Synthetic C2PA + Clipping + Tail-Static Torture:** ${ac.c2paTorturePass ? "✅ PASS" : "❌ FAIL"} (stripped=[${ac.c2paStrippedChunks.join(",")}], maxVol=${ac.tortureMaxVolumeDb} dBFS, tailStaticFree=${ac.tortureTailStaticFree})`);
    lines.push(`- **24-Clip Clinical Dataset:** Warmth=${ac.avgWarmth}/5, SensorySafety=${ac.avgSensorySafety}/5, Pacing=${ac.avgPacing}/5, ClipFree=${ac.datasetClipFreePct}%, TailStaticFree=${ac.datasetTailStaticFreePct}%`);
    lines.push(`- **Pure Phonics Accuracy:** ${ac.phonicsAccuracyPct}% | **Non-Robotic Voice Guard:** ${ac.roboticAvoidancePass ? "✅ PASS" : "❌ FAIL"}`);

    if (latest.remainingGaps.length > 0) {
      lines.push("", "### Remaining Gaps to Fix Next Round", "");
      for (const gap of latest.remainingGaps) {
        lines.push(`- ${gap}`);
      }
    }
  }

  lines.push("");
  return lines.join("\n");
}

async function main() {
  const args = process.argv.slice(2);
  let round = 0;
  let label = "Baseline";

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--round" && args[i + 1]) {
      round = parseInt(args[i + 1], 10);
      i++;
    } else if (args[i] === "--label" && args[i + 1]) {
      label = args[i + 1];
      i++;
    }
  }

  console.log(`\n=== KindVoice AAC Speech Loop Eval — Round ${round}: ${label} ===`);

  console.log("[1/4] Measuring Click-to-Audio Latency (prewarmed tiles, repeat taps, uncached sentences)...");
  const latency = await evaluateLatency();

  console.log("[2/4] Running Zero Double-Speak Stress Suite (9 concurrency/race/iPad scenarios)...");
  const doubleSpeak = await evaluateDoubleSpeak();

  console.log("[3/4] Running Voice Consistency Audit (18 cards, voiceschanged, 503 stress, backend/components)...");
  const voiceConsistency = await evaluateVoiceConsistency();

  console.log("[4/4] Running Voice Naturalness & Acoustic Safety Suite (C2PA torture + 24 clinical WAVs)...");
  const acousticSafety = await evaluateAcousticSafety();

  const partial = {
    round,
    label,
    timestamp: new Date().toISOString(),
    gitCommit: getGitHeadShort(),
    metrics: {
      latency,
      doubleSpeak,
      voiceConsistency,
      acousticSafety,
    },
  };

  const remainingGaps = collectRemainingGaps(partial);
  const overallPass =
    latency.pass && doubleSpeak.pass && voiceConsistency.pass && acousticSafety.pass;

  const report: LoopEvalRoundReport = {
    ...partial,
    overallPass,
    remainingGaps,
  };

  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  let history: LoopEvalRoundReport[] = [];
  if (fs.existsSync(HISTORY_JSON_PATH)) {
    try {
      history = JSON.parse(fs.readFileSync(HISTORY_JSON_PATH, "utf-8")) as LoopEvalRoundReport[];
    } catch {
      history = [];
    }
  }
  // Replace existing entry for the same round number or append
  const existingIdx = history.findIndex((h) => h.round === round);
  if (existingIdx >= 0) {
    history[existingIdx] = report;
  } else {
    history.push(report);
  }
  history.sort((a, b) => a.round - b.round);

  fs.writeFileSync(HISTORY_JSON_PATH, JSON.stringify(history, null, 2));
  fs.writeFileSync(HISTORY_MD_PATH, renderMarkdownHistory(history));

  console.log("\n--- SCORECARD ---");
  console.log(
    `1. Latency: Prewarmed p95=${latency.prewarmedTiles.p95Ms}ms (${latency.prewarmedTiles.pass ? "PASS" : "FAIL"} <50ms) | Repeat p95=${latency.repeatTaps.p95Ms}ms (${latency.repeatTaps.pass ? "PASS" : "FAIL"} <20ms) | Uncached p95=${latency.uncachedSentences.p95Ms}ms (${latency.uncachedSentences.pass ? "PASS" : "FAIL"} <300ms)`
  );
  console.log(
    `2. Zero Double-Speak: ${doubleSpeak.scorePct}% (${doubleSpeak.scenariosPassed}/${doubleSpeak.scenariosTotal} passed, ${doubleSpeak.totalDoubleSpeaks} double-speaks) [${doubleSpeak.pass ? "PASS" : "FAIL"}]`
  );
  console.log(
    `3. Voice Consistency: ${voiceConsistency.scorePct}% (voices=[${voiceConsistency.distinctVoicesObserved.join(", ")}], flips=${voiceConsistency.voiceFlipCount}, voiceschanged=${voiceConsistency.coldVoicesHydrationPass ? "PASS" : "FAIL"}, backendLock=${voiceConsistency.backendModelLockPass ? "PASS" : "FAIL"}) [${voiceConsistency.pass ? "PASS" : "FAIL"}]`
  );
  console.log(
    `4. Acoustic Safety: ${acousticSafety.scoreOutOf100}/100 (C2PA=${acousticSafety.c2paTorturePass ? "PASS" : "FAIL"}, clipFree=${acousticSafety.datasetClipFreePct}%, tailFree=${acousticSafety.datasetTailStaticFreePct}%, phonics=${acousticSafety.phonicsAccuracyPct}%) [${acousticSafety.pass ? "PASS" : "FAIL"}]`
  );
  console.log(`OVERALL: ${overallPass ? "PASS" : "FAIL"} (${remainingGaps.length} gaps)`);
  console.log(`Reports written: ${HISTORY_MD_PATH} & ${HISTORY_JSON_PATH}\n`);
}

main().catch((err) => {
  console.error("Eval runner crashed:", err);
  process.exit(1);
});
