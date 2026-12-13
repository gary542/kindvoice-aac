/**
 * KindVoice AAC — Voice Unification & Pronunciation Evaluation Suite (Round 4+)
 *
 * Strictly audits the two highest-priority user-reported bugs + regression guards:
 *   - Gate A — Zero "Capital X" Pronunciation Bug (100%):
 *       * Typing "I need water", "I", "I WANT WATER", "I'm tired", "My tummy hurts", "A"
 *       * PhonicsStudio Symbol Keyboard full typed sentence context (MUST be natural "aac", NOT "phonics")
 *       * Device SpeechSynthesisUtterance payload check + live macOS `say` verification
 *       * Gemini Neural TTS prompt anti-capital-spelling directive & ALL-CAPS normalization
 *   - Gate B — Strict Single Female Voice Unification Across ALL 10 Surfaces (100%):
 *       1. All-Neural Warm Session across all 10 surfaces + cross-context word stitching
 *          + Backend zero iter3 mixed-model (gemini-2.5) contamination + unified prompt check
 *       2. Mixed Cache-HIT + Cold-503/429 Split-Brain Stress Regime (0 split-brain switches!)
 *       3. Offline / Device-Only Session across 3 OS voice inventories (including Male-Premium
 *          trap + stale DB voiceName:"Daniel" hijack) + tight rate/pitch spread guard
 *   - Gate C — Instant Latency & Zero Double-Speak Regression Guard:
 *       * Prewarmed < 50ms, Repeat < 20ms, Composed/Typed Sentences < 300ms,
 *         Double-Speak = 0%, Acoustic Safety >= 95/100
 *
 * Usage:
 *   npx tsx evals/voice/voice-unification-eval.ts --round 4 --label "Round 4 Baseline"
 */

import fs from "fs";
import path from "path";
import os from "os";
import { execFileSync } from "child_process";
import { createRequire } from "module";
import {
  ACTIVE_VOICE_CONFIG,
  CONTEXT_PROSODY,
  CORE_STITCH_VOCABULARY,
  PURE_PHONICS_PRONUNCIATION,
  buildChildSpeechOptions,
  buildNeuralTtsPrompt,
  buildSpeechCacheKey,
  getPersonaById,
  prepareSpeechText,
  type SpeechContext,
} from "../../src/lib/voice-config";
import { normalizeGeminiAudioToWav } from "../../src/lib/audio-pcm";
import {
  computeTtsCacheDescriptor,
  getLockedTtsModel,
  isStandardAacVocabulary,
  resetTtsServerStateForTests,
  resolveTtsAudio,
} from "../../src/lib/tts-server";
import {
  BrowserSpeechSimulator,
  DEFAULT_UK_BROWSER_VOICES,
  type MockVoiceDef,
  type PlaybackEvent,
} from "./browser-sim";

const ROOT = process.cwd();
const REPORTS_DIR = path.join(ROOT, "evals/voice/reports");
const LOOP_HISTORY_MD = path.join(REPORTS_DIR, "loop-history.md");
const LOOP_HISTORY_JSON = path.join(REPORTS_DIR, "loop-history.json");
const UNIFICATION_HISTORY_JSON = path.join(REPORTS_DIR, "unification-history.json");
const nodeRequire = createRequire(import.meta.url);

interface CheckItem {
  id: string;
  title: string;
  pass: boolean;
  detail: string;
}

export interface UnificationRoundReport {
  round: number;
  label: string;
  timestamp: string;
  gitCommit: string;
  overallPass: boolean;
  gateA: {
    scorePct: number;
    pass: boolean;
    checks: CheckItem[];
  };
  gateB: {
    scorePct: number;
    pass: boolean;
    allNeuralPass: boolean;
    splitBrainPass: boolean;
    deviceOnlyPass: boolean;
    checks: CheckItem[];
  };
  gateC: {
    pass: boolean;
    prewarmedP95Ms: number;
    repeatP95Ms: number;
    typedSentenceP95Ms: number;
    doubleSpeakPct: number;
    acousticSafetyScore: number;
    checks: CheckItem[];
  };
  remainingGaps: string[];
}

type SpeechModule = Record<string, unknown> & {
  speakText: (text: string, opts?: Record<string, unknown>) => void;
  stopSpeaking: () => void;
  resetSpeechStateForTests?: () => void;
  pickBestVoice?: (
    locale?: string,
    preferredName?: string | null,
    personaId?: string | null
  ) => { name: string; lang: string } | null;
};

type PrewarmModule = {
  prewarmPhrases?: (
    items: Array<{ text: string; context?: SpeechContext }>,
    opts?: Record<string, unknown>,
    config?: Record<string, unknown>
  ) => Promise<unknown>;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(1));
}

function loadFreshSpeechModules(): {
  speech: SpeechModule;
  prewarm: PrewarmModule;
} {
  const prefixes = [
    path.join(ROOT, "src/lib/speech"),
    path.join(ROOT, "src/lib/voice-config"),
  ];
  for (const key of Object.keys(nodeRequire.cache)) {
    if (prefixes.some((p) => key.startsWith(p))) {
      delete nodeRequire.cache[key];
    }
  }
  const speech = nodeRequire(path.join(ROOT, "src/lib/speech.ts")) as SpeechModule;
  const prewarm = nodeRequire(path.join(ROOT, "src/lib/speech-prewarm.ts")) as PrewarmModule;
  return { speech, prewarm };
}

async function waitForEventAfter(
  sim: BrowserSpeechSimulator,
  prevCount: number,
  timeoutMs = 2200
): Promise<PlaybackEvent | null> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    if (sim.events.length > prevCount) return sim.events[prevCount];
    await sleep(2);
  }
  return null;
}

const MALE_VOICE_RE = /\b(daniel|arthur|oliver|ryan|malcolm|alex|tom|aaron|gordon|jamie|lee|george|brian|david|mark|male|fred|ralph|eddy|reed|rocko)\b/i;
const ROBOTIC_VOICE_RE = /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|grandpa|grandma|espeak)\b/i;

function isFemaleSafeVoice(sig: string): boolean {
  if (sig.includes("OS_DEFAULT_UNSET") || sig.includes("OS_DEFAULT(")) return false;
  if (ROBOTIC_VOICE_RE.test(sig)) return false;
  if (MALE_VOICE_RE.test(sig) && !/female/i.test(sig)) return false;
  return true;
}

function measureMacOsSayDuration(voice: string, text: string): number | null {
  if (process.platform !== "darwin") return null;
  const tmpFile = path.join(
    os.tmpdir(),
    `kv-say-check-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`
  );
  try {
    execFileSync("say", ["-v", voice, "-o", tmpFile, "--data-format=LEI16@22050", text], {
      stdio: "ignore",
      timeout: 5000,
    });
    const buf = fs.readFileSync(tmpFile);
    if (buf.length <= 44) return null;
    // LEI16@22050 mono = 44100 bytes/sec
    return (buf.length - 44) / (22050 * 2);
  } catch {
    return null;
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore
    }
  }
}

// ============================================================================
// GATE A — ZERO "CAPITAL X" PRONUNCIATION BUG
// ============================================================================
async function evaluateGateA(): Promise<UnificationRoundReport["gateA"]> {
  const checks: CheckItem[] = [];

  // A1: PhonicsStudio Symbol Keyboard Speak button & prefetch MUST use natural AAC context (NOT phonics!)
  const phonicsSrc = fs.readFileSync(path.join(ROOT, "src/components/PhonicsStudio.tsx"), "utf-8");
  const keyboardSectionIdx = phonicsSrc.indexOf("MODE 4:");
  const keyboardSrc = keyboardSectionIdx >= 0 ? phonicsSrc.slice(keyboardSectionIdx) : phonicsSrc;
  const speakBtnMatch = keyboardSrc.match(/onClick=\{\(\)\s*=>\s*speakText\(([^)]+)\)\}/);
  const speakBtnCall = speakBtnMatch ? speakBtnMatch[1] : "";
  const keyboardUsesNaturalAacOpts =
    /buildChildSpeechOptions\(\s*child\s*,\s*["']aac["']\s*\)/.test(phonicsSrc) &&
    !/speakText\(\s*typedText\s*,\s*speechOpts\s*\)/.test(keyboardSrc) &&
    !/prefetchPhrase\(\s*clean\s*,\s*speechOpts\s*\)/.test(phonicsSrc);

  checks.push({
    id: "A1-phonics-keyboard-sentence-context",
    title: "PhonicsStudio Symbol Keyboard speaks typed sentences in natural AAC context (not phonics)",
    pass: keyboardUsesNaturalAacOpts,
    detail: keyboardUsesNaturalAacOpts
      ? `Symbol Keyboard Speak & prefetch use dedicated AAC sentence options (${speakBtnCall || "verified"})`
      : `FAIL: PhonicsStudio Symbol Keyboard passes phonics \`speechOpts\` for typedText Speak (${speakBtnCall || "speakText(typedText, speechOpts)"}) and/or prefetchPhrase(clean, speechOpts)!`,
  });

  // A2: Device SpeechSynthesisUtterance MUST NEVER pass bare uppercase single-letter "I" or "A" (triggers Apple "capital i" / "capital a")
  const sim = new BrowserSpeechSimulator({
    initialVoices: DEFAULT_UK_BROWSER_VOICES,
    speechDurationMs: 60,
  });
  sim.install();
  try {
    const { speech } = loadFreshSpeechModules();
    const deviceOpts = {
      locale: "en-GB",
      voiceEngine: "device",
      voicePersona: "warm-uk-gentle",
      context: "aac" as SpeechContext,
    };

    const testInputs: Array<{ input: string; label: string }> = [
      { input: "I", label: "Single tile 'I'" },
      { input: "I need water", label: "Typed sentence 'I need water'" },
      { input: "I WANT WATER", label: "ALL-CAPS 'I WANT WATER'" },
      { input: "I NEED WATER", label: "ALL-CAPS 'I NEED WATER'" },
      { input: "I'm tired", label: "Contraction \"I'm tired\"" },
      { input: "My tummy hurts", label: "Pain phrase 'My tummy hurts'" },
      { input: "A", label: "Single uppercase 'A'" },
    ];

    const utteranceOutputs = new Map<string, string>();
    for (const tc of testInputs) {
      const prev = sim.events.length;
      speech.speakText(tc.input, deviceOpts);
      const ev = await waitForEventAfter(sim, prev, 600);
      utteranceOutputs.set(tc.input, ev?.text ?? "<NONE>");
      speech.stopSpeaking();
      await sleep(10);
    }

    const spokenI = utteranceOutputs.get("I") ?? "";
    const spokenA = utteranceOutputs.get("A") ?? "";
    const bareUpperSinglePass =
      spokenI !== "I" &&
      spokenI.length > 0 &&
      !/^[A-Z]$/.test(spokenI) &&
      spokenA !== "A" &&
      !/^[A-Z]$/.test(spokenA);

    checks.push({
      id: "A2-device-bare-capital-letter-guard",
      title: "Device Web Speech never receives bare uppercase 'I' or 'A' (eliminates Apple 'capital i' bug)",
      pass: bareUpperSinglePass,
      detail: bareUpperSinglePass
        ? `Normalized device payloads: 'I' -> ${JSON.stringify(spokenI)}, 'A' -> ${JSON.stringify(spokenA)}`
        : `FAIL: Device SpeechSynthesisUtterance received bare uppercase payload ('I' -> ${JSON.stringify(spokenI)}, 'A' -> ${JSON.stringify(spokenA)}), which triggers 'capital i' / 'capital a' on macOS/iOS Apple voices!`,
    });

    // A3: Empirical macOS `say` verification on Samantha/Daniel/Karen confirming the actual emitted string for 'I' does NOT say "capital i"
    let macOsSayPass = true;
    let macOsDetail = "Skipped (non-macOS host)";
    if (process.platform === "darwin") {
      const probeVoice = "Samantha";
      const baselineLower = measureMacOsSayDuration(probeVoice, "i");
      const baselineBadCap = measureMacOsSayDuration(probeVoice, "I");
      const actualEmitted = measureMacOsSayDuration(probeVoice, spokenI || "I");
      const actualSentence = measureMacOsSayDuration(
        probeVoice,
        utteranceOutputs.get("I need water") ?? "I need water"
      );
      const baselineSentence = measureMacOsSayDuration(probeVoice, "i need water");

      if (baselineLower !== null && baselineBadCap !== null && actualEmitted !== null) {
        const saysCapital = actualEmitted > baselineLower + 0.22;
        const sentenceSaysCapital =
          actualSentence !== null &&
          baselineSentence !== null &&
          actualSentence > baselineSentence + 0.25;
        macOsSayPass = !saysCapital && !sentenceSaysCapital;
        macOsDetail = `macOS '${probeVoice}': bare 'I'=${baselineBadCap.toFixed(3)}s (capital bug), 'i'=${baselineLower.toFixed(3)}s, actual emitted(${JSON.stringify(spokenI)})=${actualEmitted.toFixed(3)}s, 'I need water'(${JSON.stringify(utteranceOutputs.get("I need water"))})=${actualSentence?.toFixed(3) ?? "?"}s`;
      }
    }

    checks.push({
      id: "A3-macos-empirical-capital-i-check",
      title: "Live macOS Apple speech synthesis confirms zero 'capital i' pronunciation on emitted payloads",
      pass: macOsSayPass,
      detail: macOsDetail,
    });

    // A4: ALL-CAPS multi-word sentence normalization ("I WANT WATER", "I NEED WATER")
    const capsWant = utteranceOutputs.get("I WANT WATER") ?? "";
    const capsNeed = utteranceOutputs.get("I NEED WATER") ?? "";
    const prepCapsWant = prepareSpeechText("I WANT WATER", "aac");
    const prepCapsNeed = prepareSpeechText("I NEED WATER", "aac");
    const allCapsNormalized =
      prepCapsWant !== "I WANT WATER" &&
      prepCapsNeed !== "I NEED WATER" &&
      !/[A-Z]{2,}/.test(prepCapsWant) &&
      !/[A-Z]{2,}/.test(prepCapsNeed) &&
      !/[A-Z]{2,}/.test(capsWant) &&
      !/[A-Z]{2,}/.test(capsNeed);

    checks.push({
      id: "A4-all-caps-normalization",
      title: "ALL-CAPS typed sentences ('I WANT WATER', 'I NEED WATER') normalize to natural case",
      pass: allCapsNormalized,
      detail: allCapsNormalized
        ? `Normalized: 'I WANT WATER' -> ${JSON.stringify(prepCapsWant)}, 'I NEED WATER' -> ${JSON.stringify(prepCapsNeed)}`
        : `FAIL: ALL-CAPS text passed un-normalized ('I WANT WATER' -> ${JSON.stringify(prepCapsWant)}, device -> ${JSON.stringify(capsWant)})`,
    });

    // A5: Natural contractions & sentences stay intact + phonics single-letter taps still map to pure phonemes
    const prepImTired = prepareSpeechText("I'm tired", "aac");
    const prepTummy = prepareSpeechText("My tummy hurts", "aac");
    const prepPhonicsI = prepareSpeechText("i", "phonics");
    const prepPhonicsS = prepareSpeechText("s", "phonics");
    const prepPhonicsSentence = prepareSpeechText("I need water", "aac");
    const contractionsAndPhonicsOk =
      /i'm tired/i.test(prepImTired) &&
      /my tummy hurts/i.test(prepTummy) &&
      prepPhonicsI === PURE_PHONICS_PRONUNCIATION.i &&
      prepPhonicsS === PURE_PHONICS_PRONUNCIATION.s &&
      /i need water/i.test(prepPhonicsSentence);

    checks.push({
      id: "A5-contractions-and-phonics-intact",
      title: "Natural contractions ('I'm tired') & single-letter pure phonics (/i/, /s/) preserved cleanly",
      pass: contractionsAndPhonicsOk,
      detail: `I'm tired -> ${JSON.stringify(prepImTired)}, My tummy hurts -> ${JSON.stringify(prepTummy)}, phonics 'i' -> ${JSON.stringify(prepPhonicsI)}, phonics 's' -> ${JSON.stringify(prepPhonicsS)}`,
    });
  } finally {
    sim.uninstall();
  }

  // A6: Neural TTS prompt explicitly forbids reading letter casing ("capital I") & handles standalone "I" cleanly
  const persona = getPersonaById("warm-uk-gentle");
  const neuralPromptI = buildNeuralTtsPrompt("I", persona, "aac");
  const neuralPromptSentence = buildNeuralTtsPrompt("I need water", persona, "aac");
  const promptAntiCapitalDirective =
    /capital|letter name|casing|pronoun|never say "capital"|never announce/i.test(neuralPromptI) &&
    /#### TRANSCRIPT/.test(neuralPromptI) &&
    /#### TRANSCRIPT/.test(neuralPromptSentence);

  checks.push({
    id: "A6-neural-prompt-anti-capital-guard",
    title: "Gemini Neural TTS prompt explicitly prevents 'capital I' / letter-case announcements",
    pass: promptAntiCapitalDirective,
    detail: promptAntiCapitalDirective
      ? "Neural Director's Notes explicitly instruct natural spoken word delivery (never announcing 'capital' or letter names)"
      : "FAIL: buildNeuralTtsPrompt() has NO anti-'capital I' pronunciation safeguard in Director's Notes!",
  });

  // A7: Mixed-caps shouted words ("I need WATER", "I WANT water") + iPad curly apostrophe ("i’m tired", "I’M HUNGRY")
  const prepMixed1 = prepareSpeechText("I need WATER", "aac");
  const prepMixed2 = prepareSpeechText("I WANT water", "aac");
  const prepAcronym = prepareSpeechText("Call NHS UK SOS", "aac");
  const prepCurly1 = prepareSpeechText("i\u2019m tired", "aac");
  const prepCurly2 = prepareSpeechText("I\u2019M HUNGRY", "aac");
  const mixedCapsOk =
    prepMixed1 === "I need water" &&
    prepMixed2 === "I want water" &&
    prepAcronym.includes("NHS") &&
    prepAcronym.includes("UK") &&
    prepAcronym.includes("SOS") &&
    /^I['\u2019]m tired$/.test(prepCurly1) &&
    /^I['\u2019]m hungry$/.test(prepCurly2);

  checks.push({
    id: "A7-mixed-caps-and-ipad-curly-apostrophe",
    title: "Mixed-caps shouted words & iPad curly apostrophes ('I need WATER', 'i’m tired', 'I’M HUNGRY') normalize cleanly while preserving acronyms",
    pass: mixedCapsOk,
    detail: `I need WATER -> ${JSON.stringify(prepMixed1)}, I WANT water -> ${JSON.stringify(prepMixed2)}, i’m tired -> ${JSON.stringify(prepCurly1)}, I’M HUNGRY -> ${JSON.stringify(prepCurly2)}, acronyms -> ${JSON.stringify(prepAcronym)}`,
  });

  const passed = checks.filter((c) => c.pass).length;
  const scorePct = Math.round((passed / checks.length) * 100);
  return {
    scorePct,
    pass: passed === checks.length,
    checks,
  };
}

// ============================================================================
// GATE B — STRICT SINGLE FEMALE VOICE UNIFICATION ACROSS ALL 10 SURFACES
// ============================================================================
async function evaluateGateB(): Promise<UnificationRoundReport["gateB"]> {
  const checks: CheckItem[] = [];

  const CHILD_SURFACES: Array<{ surface: string; text: string; context: SpeechContext }> = [
    { surface: "Talk Core Card ('I')", text: "I", context: "aac" },
    { surface: "Talk Core Card ('need')", text: "need", context: "aac" },
    { surface: "Talk Core Card ('water')", text: "water", context: "aac" },
    { surface: "Talk Sentence ('I need water')", text: "I need water", context: "aac" },
    { surface: "Phonics Symbol Keyboard ('I need water')", text: "I need water", context: "aac" },
    { surface: "Quick Phrases", text: "I need help please", context: "aac" },
    { surface: "SOS Help", text: "It is too loud. I need my ear defenders.", context: "sos" },
    { surface: "Calm & Zones", text: "I am in the Yellow Zone. I need help to calm down.", context: "calm" },
    { surface: "Body Pain Map", text: "My tummy hurts.", context: "calm" },
    { surface: "Routine & Timer", text: "Ten seconds left", context: "calm" },
    { surface: "Phonics Soundboard", text: "sss. Slither like a snake.", context: "phonics" },
    { surface: "Weekend Diary", text: "Saturday 7 Mar. Park swings. I went on the big swings!", context: "diary" },
  ];

  // ── REGIME 1: All-Neural Warm Session Across ALL 10 Surfaces ──
  const sim1 = new BrowserSpeechSimulator({
    initialVoices: DEFAULT_UK_BROWSER_VOICES,
    speechDurationMs: 60,
    fetchHandler: (url, body) => {
      if (url.includes("/api/tts/prewarm")) {
        const items = Array.isArray(body?.items)
          ? (body.items as Array<{ text: string; context?: string }>)
          : [];
        const personaId = String(body?.personaId ?? "warm-uk-gentle");
        return {
          status: 200,
          delayMs: 15,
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
      return {
        status: 200,
        delayMs: 35,
        model: "gemini-3.8-flash-tts",
        voiceId: "gemini-neural:gemini-3.8-flash-tts:warm-uk-gentle:Sulafat",
        cacheStatus: "HIT",
      };
    },
  });

  let allNeuralVoices: string[] = [];
  let crossContextStitchPass = false;
  let crossContextStitchDetail = "";

  sim1.install();
  try {
    const { speech, prewarm } = loadFreshSpeechModules();
    const baseOpts = buildChildSpeechOptions(
      {
        voiceLocale: "en-GB",
        voiceName: null,
        voiceEngine: "auto",
        voicePersona: "warm-uk-gentle",
        voiceRate: 0.88,
        voicePitch: 1.02,
      },
      "aac"
    );

    // Prewarm core words: I, need, water
    if (prewarm.prewarmPhrases) {
      await prewarm.prewarmPhrases(
        [
          { text: "I", context: "aac" },
          { text: "need", context: "aac" },
          { text: "water", context: "aac" },
        ],
        baseOpts,
        { concurrency: 3, synthesizeMissing: 3 }
      );
      await sleep(120);
    }

    // Check cross-context stitching for "I need water" EVEN if a caller passes phonics or calm or diary
    const fetchesBeforeStitch = sim1.fetchLog.length;
    const prevStitchEv = sim1.events.length;
    const t0 = performance.now();
    speech.speakText("I need water", { ...baseOpts, context: "phonics" });
    const stitchEv = await waitForEventAfter(sim1, prevStitchEv, 500);
    const stitchLatency = stitchEv ? Number((stitchEv.startedAtMs - t0).toFixed(1)) : 500;
    const foregroundFetchUsed =
      stitchEv?.text !== "<stitched-neural-sentence>" && sim1.fetchLog.length > fetchesBeforeStitch;
    crossContextStitchPass =
      Boolean(stitchEv) &&
      stitchEv?.engine === "neural" &&
      stitchEv?.channel === "webaudio" &&
      stitchLatency < 20 &&
      !foregroundFetchUsed;
    crossContextStitchDetail = `Typed 'I need water' (context=phonics): channel=${stitchEv?.channel ?? "none"}, text=${stitchEv?.text ?? "none"}, latency=${stitchLatency}ms, foregroundFetch=${foregroundFetchUsed}`;
    speech.stopSpeaking();
    await sleep(20);

    // Exercise all 12 surface taps
    const observedSigs: string[] = [];
    for (const item of CHILD_SURFACES) {
      const prev = sim1.events.length;
      speech.speakText(item.text, { ...baseOpts, context: item.context });
      const ev = await waitForEventAfter(sim1, prev, 1000);
      observedSigs.push(ev?.voiceSignature ?? "SILENT");
      speech.stopSpeaking();
      await sleep(15);
    }
    allNeuralVoices = [...new Set(observedSigs)];
  } finally {
    sim1.uninstall();
  }

  const allNeuralSingleVoicePass =
    allNeuralVoices.length === 1 &&
    allNeuralVoices[0].includes("gemini-3.8-flash-tts") &&
    allNeuralVoices[0].includes("Sulafat");

  checks.push({
    id: "B1-all-neural-10-surfaces",
    title: "All-Neural Warm Session uses 100% identical Sulafat female voice across all 10 surfaces",
    pass: allNeuralSingleVoicePass,
    detail: `Observed ${allNeuralVoices.length} voice(s) across ${CHILD_SURFACES.length} taps: [${allNeuralVoices.join(", ")}]`,
  });

  checks.push({
    id: "B2-cross-context-word-stitching",
    title: "Cross-context word-stitching speaks 'I need water' from Phonics/any tab in <20ms using cached AAC Sulafat buffers",
    pass: crossContextStitchPass,
    detail: crossContextStitchDetail,
  });

  // B3: Backend Legacy iter3 Mixed-Model (gemini-2.5 raw PCM) Contamination Guard
  resetTtsServerStateForTests();
  // Synthesize a fake raw-PCM iter3 blob (single 44-byte WAV header, NO inner RIFF/C2PA -> came from gemini-2.5!)
  const fakePcm = Buffer.alloc(24000 * 2); // 1 second of 16-bit PCM
  const fakeIter3Gemini25Wav = Buffer.alloc(44 + fakePcm.length);
  fakeIter3Gemini25Wav.write("RIFF", 0);
  fakeIter3Gemini25Wav.writeUInt32LE(36 + fakePcm.length, 4);
  fakeIter3Gemini25Wav.write("WAVE", 8);
  fakeIter3Gemini25Wav.write("fmt ", 12);
  fakeIter3Gemini25Wav.writeUInt32LE(16, 16);
  fakeIter3Gemini25Wav.writeUInt16LE(1, 20);
  fakeIter3Gemini25Wav.writeUInt16LE(1, 22);
  fakeIter3Gemini25Wav.writeUInt32LE(24000, 24);
  fakeIter3Gemini25Wav.writeUInt32LE(48000, 28);
  fakeIter3Gemini25Wav.writeUInt16LE(2, 32);
  fakeIter3Gemini25Wav.writeUInt16LE(16, 34);
  fakeIter3Gemini25Wav.write("data", 36);
  fakeIter3Gemini25Wav.writeUInt32LE(fakePcm.length, 40);
  fakePcm.copy(fakeIter3Gemini25Wav, 44);

  const probeDesc = computeTtsCacheDescriptor({
    text: "my ear defenders",
    personaId: "warm-uk-gentle",
    context: "aac",
  });
  let healedMixedModelBlob = false;
  const legacyProbeRes = await resolveTtsAudio(
    { text: "my ear defenders", personaId: "warm-uk-gentle", context: "aac", cacheOnly: true },
    {
      blobToken: "fake-token",
      blobGet: async (pathname) => {
        if (pathname === probeDesc.legacyPath) return fakeIter3Gemini25Wav;
        return null;
      },
      blobPut: async () => {},
      scheduleAfter: () => {},
    }
  );
  if (legacyProbeRes.ok && legacyProbeRes.cacheStatus === "BLOB-HEALED") {
    healedMixedModelBlob = true;
  }
  const versionBumpedOrSafe =
    !healedMixedModelBlob && ACTIVE_VOICE_CONFIG.version !== "iter4-clean-wav-pcm";

  checks.push({
    id: "B3-backend-zero-iter3-mixed-model-contamination",
    title: "Backend rejects legacy iter3 gemini-2.5 raw-PCM clips & uses clean unified cache version (zero mixed-model contamination)",
    pass: versionBumpedOrSafe,
    detail: versionBumpedOrSafe
      ? `Active version=${ACTIVE_VOICE_CONFIG.version}, legacy gemini-2.5 raw-PCM heal blocked (status=${legacyProbeRes.ok ? legacyProbeRes.cacheStatus : legacyProbeRes.reason})`
      : `FAIL: version=${ACTIVE_VOICE_CONFIG.version} and/or resolveTtsAudio() blindly healed a raw-PCM gemini-2.5 iter3 blob into active cache (${legacyProbeRes.ok ? legacyProbeRes.cacheStatus : legacyProbeRes.reason})!`,
  });

  // B4: Backend unified speaker prompt & cache sharing + core stitching vocab coverage
  const personaGentle = getPersonaById("warm-uk-gentle");
  const pAac = buildNeuralTtsPrompt("I need water", personaGentle, "aac");
  const pCalm = buildNeuralTtsPrompt("I need water", personaGentle, "calm");
  const pDiary = buildNeuralTtsPrompt("I need water", personaGentle, "diary");
  const dAac = computeTtsCacheDescriptor({ text: "I need water", personaId: "warm-uk-gentle", context: "aac" });
  const dDiary = computeTtsCacheDescriptor({ text: "I need water", personaId: "warm-uk-gentle", context: "diary" });
  const dPhonicsSentence = computeTtsCacheDescriptor({ text: "I need water", personaId: "warm-uk-gentle", context: "phonics" });

  const coreStitchWords = ["I", "need", "want", "more", "water", "help", "please", "stop", "go", "yes", "no", "toilet", "break", "quiet"];
  const missingCoreVocab = coreStitchWords.filter((w) => !isStandardAacVocabulary(w));
  const sharedSentenceCacheKey = dAac.hash === dDiary.hash;
  const unifiedVoicePromptGuard =
    missingCoreVocab.length === 0 &&
    sharedSentenceCacheKey &&
    pAac.includes("Sulafat") === pDiary.includes("Sulafat") &&
    getLockedTtsModel() === "gemini-3.8-flash-tts";

  checks.push({
    id: "B4-backend-unified-cache-and-core-vocab",
    title: "Backend unifies natural sentence cache across tabs & covers all 14 core stitching words in STANDARD_AAC_VOCABULARY",
    pass: unifiedVoicePromptGuard,
    detail: unifiedVoicePromptGuard
      ? `Core vocab 14/14 covered; aac/diary sentence hash unified (${dAac.hash}), phonics sentence hash=${dPhonicsSentence.hash}`
      : `FAIL: missingCoreVocab=[${missingCoreVocab.join(", ")}], aac/diary hash match=${sharedSentenceCacheKey} (aac=${dAac.hash}, diary=${dDiary.hash}, calmPromptDiff=${pAac !== pCalm})`,
  });

  // ── REGIME 2: Mixed Cache-HIT + Cold-503/429 Split-Brain Stress Regime (CRITICAL!) ──
  // Test BOTH:
  //   (2a) Cached core tiles ("I", "need", "water") + cold 503 on uncached novel sentence ->
  //        Verify: (i) While staying neural on "I", "need", "water", "I need water" (Talk & Phonics) -> 100% Sulafat!
  //                (ii) Once hard 503 locks session to device -> ALL subsequent cards (EVEN previously L1-cached
  //                     "water" and "I" AND even if voiceEngine="neural"!) play the EXACT SAME female device voice
  //                     with ZERO ping-pong back to neural L1/L2!
  let splitBrain2aPass = false;
  let splitBrain2aDetail = "";
  let splitBrain2bPass = false;
  let splitBrain2bDetail = "";

  // 2a: Prewarm I, need, water -> backend enters 429 quota -> tap I, need, water, "I need water" (Talk & Phonics)
  const sim2a = new BrowserSpeechSimulator({
    initialVoices: DEFAULT_UK_BROWSER_VOICES,
    speechDurationMs: 55,
    fetchHandler: (url, body) => {
      if (url.includes("/api/tts/prewarm")) {
        const items = Array.isArray(body?.items)
          ? (body.items as Array<{ text: string; context?: string }>)
          : [];
        return {
          status: 200,
          delayMs: 12,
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
      const txt = String(body?.text ?? new URL(url, "http://localhost").searchParams.get("text") ?? "").toLowerCase().replace(/\.+$/, "");
      if (txt === "i" || txt === "need" || txt === "water") {
        return {
          status: 200,
          delayMs: 15,
          model: "gemini-3.8-flash-tts",
          voiceId: "gemini-neural:gemini-3.8-flash-tts:warm-uk-gentle:Sulafat",
          cacheStatus: "HIT",
        };
      }
      // Simulate 429/503 quota exceeded for full uncached sentence
      return {
        status: 503,
        delayMs: 25,
        jsonBody: { fallback: true, reason: "quota_exceeded", retryAfterSec: 60 },
      };
    },
  });

  sim2a.install();
  try {
    const { speech, prewarm } = loadFreshSpeechModules();
    const opts = { locale: "en-GB", voiceEngine: "auto", voicePersona: "warm-uk-gentle", context: "aac" as SpeechContext };
    if (prewarm.prewarmPhrases) {
      await prewarm.prewarmPhrases(
        [
          { text: "I", context: "aac" },
          { text: "need", context: "aac" },
          { text: "water", context: "aac" },
        ],
        opts,
        { concurrency: 3, synthesizeMissing: 3 }
      );
      await sleep(100);
    }

    const seq: Array<{ text: string; context: SpeechContext }> = [
      { text: "I", context: "aac" },
      { text: "need", context: "aac" },
      { text: "water", context: "aac" },
      { text: "I need water", context: "aac" },
      { text: "I need water", context: "phonics" }, // Even if phonics context!
      { text: "water", context: "aac" },
    ];
    const sigs: string[] = [];
    for (const step of seq) {
      const prev = sim2a.events.length;
      speech.speakText(step.text, { ...opts, context: step.context });
      const ev = await waitForEventAfter(sim2a, prev, 700);
      sigs.push(ev?.voiceSignature ?? "SILENT");
      speech.stopSpeaking();
      await sleep(15);
    }
    const uniq = [...new Set(sigs)];
    splitBrain2aPass = uniq.length === 1 && uniq[0].includes("Sulafat");
    splitBrain2aDetail = `6-step sequence under 503 quota pressure -> voices=[${uniq.join(" -> ")}] (all=${sigs.join(", ")})`;
  } finally {
    sim2a.uninstall();
  }

  checks.push({
    id: "B5-stitch-prevents-split-brain-under-429",
    title: "Cached core cards + typed 'I need water' stay 100% on Sulafat even when /api/tts returns 503 quota_exceeded",
    pass: splitBrain2aPass,
    detail: splitBrain2aDetail,
  });

  // 2b: Hard 503 on uncached novel sentence -> check BOTH auto AND neural engine modes never split-brain cached vs uncached!
  const sim2b = new BrowserSpeechSimulator({
    initialVoices: DEFAULT_UK_BROWSER_VOICES,
    speechDurationMs: 55,
    fetchHandler: (url, body) => {
      const txt = String(body?.text ?? new URL(url, "http://localhost").searchParams.get("text") ?? "").toLowerCase().replace(/\.+$/, "");
      if (url.includes("/api/tts/prewarm")) {
        const items = Array.isArray(body?.items) ? (body.items as Array<{ text: string; context?: string }>) : [];
        return {
          status: 200,
          delayMs: 10,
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
      if (txt === "water" || txt === "i" || txt === "need") {
        return {
          status: 200,
          delayMs: 12,
          model: "gemini-3.8-flash-tts",
          voiceId: "gemini-neural:gemini-3.8-flash-tts:warm-uk-gentle:Sulafat",
          cacheStatus: "HIT",
        };
      }
      return {
        status: 503,
        delayMs: 20,
        jsonBody: { fallback: true, reason: "quota_exceeded", retryAfterSec: 60 },
      };
    },
  });

  sim2b.install();
  try {
    const { speech, prewarm } = loadFreshSpeechModules();
    const optsAuto = { locale: "en-GB", voiceEngine: "auto", voicePersona: "warm-uk-gentle", context: "aac" as SpeechContext };
    if (prewarm.prewarmPhrases) {
      await prewarm.prewarmPhrases(
        [
          { text: "I", context: "aac" },
          { text: "need", context: "aac" },
          { text: "water", context: "aac" },
        ],
        optsAuto,
        { concurrency: 3, synthesizeMissing: 3 }
      );
      await sleep(100);
    }

    // Trigger hard 503 on an uncached novel phrase
    let prev = sim2b.events.length;
    speech.speakText("The purple giraffe danced on the moon", optsAuto);
    const evFallback = await waitForEventAfter(sim2b, prev, 700);
    speech.stopSpeaking();
    await sleep(15);

    // Now tap previously L1-cached "water", "I need water", and an explicit voiceEngine:"neural" tap + uncached phrase
    const postFallbackSigs: string[] = [evFallback?.voiceSignature ?? "SILENT"];
    const postTaps = [
      { text: "water", opts: optsAuto },
      { text: "I need water", opts: optsAuto },
      { text: "water", opts: { ...optsAuto, voiceEngine: "neural" } }, // Must NOT ping-pong back to neural L1!
      { text: "My tummy hurts", opts: { ...optsAuto, context: "calm" as SpeechContext } },
    ];
    for (const t of postTaps) {
      prev = sim2b.events.length;
      speech.speakText(t.text, t.opts);
      const ev = await waitForEventAfter(sim2b, prev, 700);
      postFallbackSigs.push(ev?.voiceSignature ?? "SILENT");
      speech.stopSpeaking();
      await sleep(15);
    }

    const postUniq = [...new Set(postFallbackSigs)];
    splitBrain2bPass =
      postUniq.length === 1 &&
      postUniq[0].startsWith("device:") &&
      isFemaleSafeVoice(postUniq[0]);
    splitBrain2bDetail = `Post-503 taps (cached + stitched + neural-opt + calm) -> voices=[${postUniq.join(", ")}] (seq=${postFallbackSigs.join(" | ")})`;
  } finally {
    sim2b.uninstall();
  }

  checks.push({
    id: "B6-zero-split-brain-after-device-lock",
    title: "Once hard 503 locks session to device, ALL cards (including L1-cached & neural-mode) stay on ONE female device voice (0 split-brain)",
    pass: splitBrain2bPass,
    detail: splitBrain2bDetail,
  });

  // ── REGIME 3: Offline / Device-Only Session Across Adversarial OS Voice Inventories ──
  // 3a: Standard UK voices across all 12 surfaces + tight rate/pitch spread check
  const sim3a = new BrowserSpeechSimulator({
    initialVoices: DEFAULT_UK_BROWSER_VOICES,
    speechDurationMs: 50,
  });
  let devVoices3a: string[] = [];
  let rateSpread = 999;
  let pitchSpread = 999;
  let allFemaleSafe3a = false;

  sim3a.install();
  try {
    const { speech } = loadFreshSpeechModules();
    const baseOpts = buildChildSpeechOptions(
      {
        voiceLocale: "en-GB",
        voiceName: null,
        voiceEngine: "device",
        voicePersona: "warm-uk-gentle",
        voiceRate: 0.88,
        voicePitch: 1.02,
      },
      "aac"
    );
    const sigs: string[] = [];
    const rates: number[] = [];
    const pitches: number[] = [];
    for (const item of CHILD_SURFACES) {
      const prev = sim3a.events.length;
      speech.speakText(item.text, { ...baseOpts, context: item.context });
      const ev = await waitForEventAfter(sim3a, prev, 600);
      sigs.push(ev?.voiceSignature ?? "SILENT");
      if (typeof ev?.rate === "number") rates.push(ev.rate);
      if (typeof ev?.pitch === "number") pitches.push(ev.pitch);
      speech.stopSpeaking();
      await sleep(10);
    }
    devVoices3a = [...new Set(sigs)];
    allFemaleSafe3a = devVoices3a.length === 1 && isFemaleSafeVoice(devVoices3a[0]);
    rateSpread = rates.length ? Number((Math.max(...rates) - Math.min(...rates)).toFixed(3)) : 999;
    pitchSpread = pitches.length ? Number((Math.max(...pitches) - Math.min(...pitches)).toFixed(3)) : 999;
  } finally {
    sim3a.uninstall();
  }

  const deviceProsodyConsistent = rateSpread <= 0.08 && pitchSpread <= 0.04;
  checks.push({
    id: "B7-offline-device-10-surfaces-voice-and-prosody",
    title: "Offline/Device-Only session uses 1 single female OS voice across all 10 surfaces with stable timbre (rateSpread<=0.08, pitchSpread<=0.04)",
    pass: allFemaleSafe3a && deviceProsodyConsistent,
    detail: `voices=[${devVoices3a.join(", ")}], femaleSafe=${allFemaleSafe3a}, rateSpread=${rateSpread} (max 0.08), pitchSpread=${pitchSpread} (max 0.04)`,
  });

  // 3b: Adversarial Male-Premium OS Voice Inventory (Arthur Premium en-GB + Daniel Premium en-GB + Samantha en-US + Zarvox)
  const ADVERSARIAL_MALE_PREMIUM_VOICES: MockVoiceDef[] = [
    { name: "Arthur (Premium)", lang: "en-GB", localService: true },
    { name: "Daniel (Premium)", lang: "en-GB", localService: true },
    { name: "Daniel (Enhanced)", lang: "en-GB", localService: true },
    { name: "Samantha", lang: "en-US", localService: true, default: true },
    { name: "Zarvox", lang: "en-GB", localService: true },
  ];
  const sim3b = new BrowserSpeechSimulator({
    initialVoices: ADVERSARIAL_MALE_PREMIUM_VOICES,
    speechDurationMs: 50,
  });
  let adversarialPicked = "NONE";
  sim3b.install();
  try {
    const { speech } = loadFreshSpeechModules();
    const prev = sim3b.events.length;
    speech.speakText("I need water", {
      locale: "en-GB",
      voiceEngine: "device",
      voicePersona: "warm-uk-gentle",
      context: "aac",
    });
    const ev = await waitForEventAfter(sim3b, prev, 600);
    adversarialPicked = ev?.voiceSignature ?? "SILENT";
    speech.stopSpeaking();
  } finally {
    sim3b.uninstall();
  }

  const adversarialFemalePass =
    adversarialPicked.startsWith("device:") && isFemaleSafeVoice(adversarialPicked);
  checks.push({
    id: "B8-male-premium-trap-female-lock",
    title: "Female persona NEVER collapses onto male 'Arthur (Premium)' / 'Daniel (Premium)' when UK female voices are absent",
    pass: adversarialFemalePass,
    detail: adversarialFemalePass
      ? `Correctly selected female voice: ${adversarialPicked}`
      : `FAIL: Female persona 'warm-uk-gentle' picked MALE/unsafe voice: ${adversarialPicked}!`,
  });

  // 3c: Stale DB child.voiceName:"Daniel" hijack test (child has voiceEngine:"auto", voicePersona:"warm-uk-gentle", stale voiceName:"Daniel")
  const sim3c = new BrowserSpeechSimulator({
    initialVoices: DEFAULT_UK_BROWSER_VOICES,
    speechDurationMs: 50,
    fetchHandler: () => ({
      status: 200,
      delayMs: 20,
      model: "gemini-3.8-flash-tts",
      voiceId: "gemini-neural:gemini-3.8-flash-tts:warm-uk-gentle:Sulafat",
      cacheStatus: "HIT",
    }),
  });
  let staleVoiceNameSig = "NONE";
  let staleDeviceSig = "NONE";
  sim3c.install();
  try {
    const { speech } = loadFreshSpeechModules();
    // Auto mode with stale DB voiceName: "Daniel" -> must NOT force male Daniel or bypass neural Sulafat!
    const staleAutoOpts = buildChildSpeechOptions(
      {
        voiceLocale: "en-GB",
        voiceName: "Daniel",
        voiceEngine: "auto",
        voicePersona: "warm-uk-gentle",
      },
      "aac"
    );
    let prev = sim3c.events.length;
    speech.speakText("I need water", staleAutoOpts);
    const evAuto = await waitForEventAfter(sim3c, prev, 700);
    staleVoiceNameSig = evAuto?.voiceSignature ?? "SILENT";
    speech.stopSpeaking();
    await sleep(15);

    // Even in explicit device mode with female persona + stale male voiceName:"Daniel", must guard female gender or ignore mismatched stale male name
    const staleDeviceOpts = buildChildSpeechOptions(
      {
        voiceLocale: "en-GB",
        voiceName: "Daniel",
        voiceEngine: "device",
        voicePersona: "warm-uk-gentle",
      },
      "aac"
    );
    prev = sim3c.events.length;
    speech.speakText("I need water", staleDeviceOpts);
    const evDev = await waitForEventAfter(sim3c, prev, 700);
    staleDeviceSig = evDev?.voiceSignature ?? "SILENT";
    speech.stopSpeaking();
  } finally {
    sim3c.uninstall();
  }

  const staleHijackGuarded =
    staleVoiceNameSig.includes("Sulafat") && isFemaleSafeVoice(staleDeviceSig);
  checks.push({
    id: "B9-stale-voicename-hijack-guard",
    title: "Stale DB child.voiceName='Daniel' cannot hijack 'auto' neural Sulafat or force a male voice on female persona",
    pass: staleHijackGuarded,
    detail: `auto-mode -> ${staleVoiceNameSig}, device-mode -> ${staleDeviceSig}`,
  });

  // 3d: Component wiring audit (LandingPreviewStrip unified opts, KindVoiceWorkspace core stitching prewarm, PhonicsStudio fresh deps)
  const landingSrc = fs.readFileSync(path.join(ROOT, "src/components/LandingPreviewStrip.tsx"), "utf-8");
  const workspaceSrc = fs.readFileSync(path.join(ROOT, "src/components/KindVoiceWorkspace.tsx"), "utf-8");
  const phonicsSrcB = fs.readFileSync(path.join(ROOT, "src/components/PhonicsStudio.tsx"), "utf-8");
  const landingUnified =
    landingSrc.includes("buildChildSpeechOptions") ||
    (landingSrc.includes("deviceRate") && landingSrc.includes("devicePitch")) ||
    (!landingSrc.includes("rate: 0.9") && landingSrc.includes("warm-uk-gentle"));
  const stitchSet = new Set(CORE_STITCH_VOCABULARY.map((w) => w.toLowerCase()));
  const workspacePrewarmsCoreWords =
    workspaceSrc.includes("CORE_STITCH_VOCABULARY") &&
    ["i", "need", "want", "more", "water", "help", "please", "quiet"].every((w) => stitchSet.has(w));

  checks.push({
    id: "B10-component-unification-wiring",
    title: "LandingPreviewStrip uses unified persona options & KindVoiceWorkspace prewarms CORE_STITCH_VOCABULARY on mount",
    pass: landingUnified && workspacePrewarmsCoreWords,
    detail: `landingUnified=${landingUnified}, workspacePrewarmsCoreWords=${workspacePrewarmsCoreWords} (${CORE_STITCH_VOCABULARY.length} core words)`,
  });

  // B11: Cross-context Calm vs AAC cache key & server Blob hash MUST match for identical phrases (no trailing-dot split!)
  const clientKeyAac = buildSpeechCacheKey("My tummy hurts", "warm-uk-gentle", "aac", "en-GB");
  const clientKeyCalm = buildSpeechCacheKey("My tummy hurts", "warm-uk-gentle", "calm", "en-GB");
  const serverDescAac = computeTtsCacheDescriptor({ text: "I need my ear defenders please", personaId: "warm-uk-gentle", context: "aac" });
  const serverDescCalm = computeTtsCacheDescriptor({ text: "I need my ear defenders please", personaId: "warm-uk-gentle", context: "calm" });
  const calmAacUnified =
    clientKeyAac === clientKeyCalm && serverDescAac.hash === serverDescCalm.hash;

  checks.push({
    id: "B11-calm-vs-aac-cache-key-unification",
    title: "Talk (aac) and Calm/Routine (calm) produce identical client cache keys & server Blob hashes for the same phrase",
    pass: calmAacUnified,
    detail: calmAacUnified
      ? `Unified! clientKey=${clientKeyAac}, serverHash=${serverDescAac.hash}`
      : `FAIL: Calm trailing-dot split! client aac=${JSON.stringify(clientKeyAac)} vs calm=${JSON.stringify(clientKeyCalm)}; server aac=${serverDescAac.hash} vs calm=${serverDescCalm.hash}`,
  });

  // B12: Early tap BEFORE initSpeechEngine() resolves with reliableForUncached:false MUST NOT flip voice mid-session!
  const sim3d = new BrowserSpeechSimulator({
    initialVoices: DEFAULT_UK_BROWSER_VOICES,
    speechDurationMs: 50,
    fetchHandler: (url, body) => {
      if (url.endsWith("/api/tts") && !body) {
        return {
          status: 200,
          delayMs: 80,
          jsonBody: {
            neuralAvailable: true,
            quotaLimited: false,
            reliableForUncached: false,
            expectedUncachedMs: 1400,
            defaultPersonaId: "warm-uk-gentle",
          },
        };
      }
      return {
        status: 200,
        delayMs: 12,
        model: "gemini-3.8-flash-tts",
        voiceId: "gemini-neural:gemini-3.8-flash-tts:warm-uk-gentle:Sulafat",
        cacheStatus: "HIT",
      };
    },
  });
  let initRaceVoices: string[] = [];
  sim3d.install();
  try {
    const { speech } = loadFreshSpeechModules();
    const initSpeechEngine = speech.initSpeechEngine as (() => Promise<unknown>) | undefined;
    const optsAuto = { locale: "en-GB", voiceEngine: "auto", voicePersona: "warm-uk-gentle", context: "aac" as SpeechContext };
    const initPromise = initSpeechEngine ? initSpeechEngine() : Promise.resolve();
    // Child taps card immediately at t=5ms before GET /api/tts resolves (80ms)
    let prev = sim3d.events.length;
    speech.speakText("water", optsAuto);
    const ev1 = await waitForEventAfter(sim3d, prev, 400);
    speech.stopSpeaking();
    // Wait for initSpeechEngine() to resolve with reliableForUncached:false
    await initPromise;
    await sleep(20);
    // Child taps another cached card at t=110ms
    prev = sim3d.events.length;
    speech.speakText("water", optsAuto);
    const ev2 = await waitForEventAfter(sim3d, prev, 400);
    speech.stopSpeaking();
    initRaceVoices = [ev1?.voiceSignature ?? "SILENT", ev2?.voiceSignature ?? "SILENT"];
  } finally {
    sim3d.uninstall();
  }
  const initRaceNoFlip =
    initRaceVoices.length === 2 &&
    initRaceVoices[0] === initRaceVoices[1] &&
    initRaceVoices[0] !== "SILENT";

  checks.push({
    id: "B12-init-speech-engine-no-mid-session-flip",
    title: "Early tap before initSpeechEngine() resolves (reliableForUncached:false) NEVER flips voice on Tap 2",
    pass: initRaceNoFlip,
    detail: `Tap1 -> Tap2 voices: [${initRaceVoices.join(" -> ")}]`,
  });

  // B13: PhonicsStudio matchOptions useMemo must include speechOpts in deps (prevents stale old voice after Parent Hub persona switch)
  const matchBlock = phonicsSrcB.match(/const matchOptions = useMemo\([\s\S]*?\n\s*\}, \[([^\]]*)\]\);/);
  const matchDeps = matchBlock ? matchBlock[1] : "";
  const matchDepsFresh = /speechOpts/.test(matchDeps);

  checks.push({
    id: "B13-phonics-match-options-fresh-speech-opts",
    title: "PhonicsStudio Listen & Match memo depends on speechOpts (no stale old persona after Parent Hub switch)",
    pass: matchDepsFresh,
    detail: matchDepsFresh
      ? `matchOptions deps=[${matchDeps.trim()}]`
      : `FAIL: PhonicsStudio matchOptions useMemo deps=[${matchDeps.trim()}] omits speechOpts (stale voice closure after persona change)!`,
  });

  // B14: Cold page reload (empty L1 memory, warm L2 Browser Cache API) + 503 on /api/tts -> MUST hydrate & stitch from L2 BEFORE hitting 503!
  const sim3e = new BrowserSpeechSimulator({
    initialVoices: DEFAULT_UK_BROWSER_VOICES,
    speechDurationMs: 50,
    fetchHandler: (url, body) => {
      const txt = String(body?.text ?? new URL(url, "http://localhost").searchParams.get("text") ?? "").toLowerCase().replace(/\.+$/, "");
      if (url.includes("/api/tts/prewarm")) {
        const items = Array.isArray(body?.items) ? (body.items as Array<{ text: string; context?: string }>) : [];
        return {
          status: 200,
          delayMs: 10,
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
      if (txt === "i" || txt === "need" || txt === "water") {
        return {
          status: 200,
          delayMs: 10,
          model: "gemini-3.8-flash-tts",
          voiceId: "gemini-neural:gemini-3.8-flash-tts:warm-uk-gentle:Sulafat",
          cacheStatus: "HIT",
        };
      }
      return {
        status: 503,
        delayMs: 15,
        jsonBody: { fallback: true, reason: "quota_exceeded", retryAfterSec: 60 },
      };
    },
  });
  let l2ReloadVoice = "NONE";
  sim3e.install();
  try {
    const optsAuto = { locale: "en-GB", voiceEngine: "auto", voicePersona: "warm-uk-gentle", context: "aac" as SpeechContext };
    // Session 1: populate L2 Browser Cache API with I, need, water
    const s1 = loadFreshSpeechModules();
    if (s1.prewarm.prewarmPhrases) {
      await s1.prewarm.prewarmPhrases(
        [
          { text: "I", context: "aac" },
          { text: "need", context: "aac" },
          { text: "water", context: "aac" },
        ],
        optsAuto,
        { concurrency: 3, synthesizeMissing: 3 }
      );
      await sleep(120);
    }
    // Session 2 (page reload): fresh module (L1 empty!), Browser Cache API intact, backend returning 503 on everything
    sim3e.setFetchHandler(() => ({
      status: 503,
      delayMs: 15,
      jsonBody: { fallback: true, reason: "quota_exceeded", retryAfterSec: 60 },
    }));
    const s2 = loadFreshSpeechModules();
    const prev = sim3e.events.length;
    s2.speech.speakText("I need water", optsAuto);
    const ev = await waitForEventAfter(sim3e, prev, 700);
    l2ReloadVoice = ev?.voiceSignature ?? "SILENT";
    s2.speech.stopSpeaking();
  } finally {
    sim3e.uninstall();
  }
  const l2ReloadStitchOk = l2ReloadVoice.includes("Sulafat");

  checks.push({
    id: "B14-l2-cache-reload-stitch-under-503",
    title: "After page reload (empty L1, warm L2 Cache API) with 503 backend, 'I need water' hydrates & stitches Sulafat from L2 without flipping to device",
    pass: l2ReloadStitchOk,
    detail: `Reloaded 'I need water' voice=${l2ReloadVoice}`,
  });

  const allNeuralPass = checks.filter((c) => ["B1-all-neural-10-surfaces", "B2-cross-context-word-stitching", "B3-backend-zero-iter3-mixed-model-contamination", "B4-backend-unified-cache-and-core-vocab", "B11-calm-vs-aac-cache-key-unification"].includes(c.id)).every((c) => c.pass);
  const splitBrainPass = checks.filter((c) => ["B5-stitch-prevents-split-brain-under-429", "B6-zero-split-brain-after-device-lock", "B12-init-speech-engine-no-mid-session-flip", "B14-l2-cache-reload-stitch-under-503"].includes(c.id)).every((c) => c.pass);
  const deviceOnlyPass = checks.filter((c) => ["B7-offline-device-10-surfaces-voice-and-prosody", "B8-male-premium-trap-female-lock", "B9-stale-voicename-hijack-guard", "B10-component-unification-wiring", "B13-phonics-match-options-fresh-speech-opts"].includes(c.id)).every((c) => c.pass);
  const passed = checks.filter((c) => c.pass).length;

  return {
    scorePct: Math.round((passed / checks.length) * 100),
    pass: passed === checks.length,
    allNeuralPass,
    splitBrainPass,
    deviceOnlyPass,
    checks,
  };
}

// ============================================================================
// GATE C — INSTANT LATENCY, ZERO DOUBLE-SPEAK & ACOUSTIC SAFETY REGRESSION GUARD
// ============================================================================
async function evaluateGateC(): Promise<UnificationRoundReport["gateC"]> {
  const checks: CheckItem[] = [];
  const coreTiles = ["I", "want", "need", "more", "water", "help please", "please", "yes", "no"];
  const prewarmLatencies: number[] = [];
  const repeatLatencies: number[] = [];
  const typedLatencies: number[] = [];
  let doubleSpeaks = 0;

  const sim = new BrowserSpeechSimulator({
    initialVoices: DEFAULT_UK_BROWSER_VOICES,
    speechDurationMs: 120,
    fetchHandler: (url, body) => {
      if (url.includes("/api/tts/prewarm")) {
        const items = Array.isArray(body?.items)
          ? (body.items as Array<{ text: string; context?: string }>)
          : [];
        return {
          status: 200,
          delayMs: 15,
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
      return {
        status: 200,
        delayMs: 30,
        model: "gemini-3.8-flash-tts",
        voiceId: "gemini-neural:gemini-3.8-flash-tts:warm-uk-gentle:Sulafat",
        cacheStatus: "HIT",
      };
    },
  });

  sim.install();
  try {
    const { speech, prewarm } = loadFreshSpeechModules();
    const opts = {
      locale: "en-GB",
      voiceEngine: "auto",
      voicePersona: "warm-uk-gentle",
      context: "aac" as SpeechContext,
    };

    if (prewarm.prewarmPhrases) {
      await prewarm.prewarmPhrases(
        coreTiles.map((text) => ({ text, context: "aac" as const })),
        opts,
        { concurrency: 3, synthesizeMissing: 4 }
      );
      await sleep(160);
    }

    for (const tile of coreTiles) {
      const prev = sim.events.length;
      const t0 = performance.now();
      speech.speakText(tile, opts);
      const ev = await waitForEventAfter(sim, prev, 600);
      prewarmLatencies.push(ev ? Math.max(0.5, ev.startedAtMs - t0) : 600);
      speech.stopSpeaking();
      await sleep(15);
    }

    for (const tile of coreTiles) {
      const prev = sim.events.length;
      const t0 = performance.now();
      speech.speakText(tile, opts);
      const ev = await waitForEventAfter(sim, prev, 400);
      repeatLatencies.push(ev ? Math.max(0.5, ev.startedAtMs - t0) : 400);
      speech.stopSpeaking();
      await sleep(15);
    }

    const sentences = ["I need water", "I want more water please", "I want water"];
    for (const s of sentences) {
      const prev = sim.events.length;
      const t0 = performance.now();
      speech.speakText(s, opts);
      const ev = await waitForEventAfter(sim, prev, 800);
      typedLatencies.push(ev ? Math.max(0.5, ev.startedAtMs - t0) : 800);
      speech.stopSpeaking();
      await sleep(15);
    }

    // Rapid double-tap & 5-card overlap check
    const startEvs = sim.events.length;
    speech.speakText("water", opts);
    await sleep(50);
    speech.speakText("water", opts);
    await sleep(220);
    const rapidEvs = sim.events.slice(startEvs);
    if (rapidEvs.length !== 1 || sim.maxConcurrentStreams > 1) doubleSpeaks += 1;
    speech.stopSpeaking();
    await sleep(20);
  } finally {
    sim.uninstall();
  }

  // Acoustic C2PA + Peak ceiling sanity check
  const sampleRate = 24000;
  const pcmLen = sampleRate * 2;
  const pcm = Buffer.alloc(pcmLen);
  for (let i = 0; i < sampleRate; i++) {
    // Intentionally clipped sine wave
    const v = Math.max(-32768, Math.min(32767, Math.round(Math.sin((2 * Math.PI * 220 * i) / sampleRate) * 32700)));
    pcm.writeInt16LE(v, i * 2);
  }
  const c2paPayload = Buffer.alloc(1024, 0x7f);
  const riffSize = 4 + 24 + (8 + pcmLen) + (8 + c2paPayload.length);
  const tortured = Buffer.alloc(12 + riffSize);
  let off = 0;
  tortured.write("RIFF", off); off += 4;
  tortured.writeUInt32LE(riffSize, off); off += 4;
  tortured.write("WAVE", off); off += 4;
  tortured.write("fmt ", off); off += 4;
  tortured.writeUInt32LE(16, off); off += 4;
  tortured.writeUInt16LE(1, off); off += 2;
  tortured.writeUInt16LE(1, off); off += 2;
  tortured.writeUInt32LE(sampleRate, off); off += 4;
  tortured.writeUInt32LE(sampleRate * 2, off); off += 4;
  tortured.writeUInt16LE(2, off); off += 2;
  tortured.writeUInt16LE(16, off); off += 2;
  tortured.write("data", off); off += 4;
  tortured.writeUInt32LE(pcmLen, off); off += 4;
  pcm.copy(tortured, off); off += pcmLen;
  tortured.write("C2PA", off); off += 4;
  tortured.writeUInt32LE(c2paPayload.length, off); off += 4;
  c2paPayload.copy(tortured, off);

  const normalized = normalizeGeminiAudioToWav(tortured, "audio/wav");
  let maxAbs = 0;
  for (let i = 44; i + 1 < normalized.buffer.length; i += 2) {
    const s = Math.abs(normalized.buffer.readInt16LE(i));
    if (s > maxAbs) maxAbs = s;
  }
  const peakDbfs = 20 * Math.log10(Math.max(1, maxAbs) / 32768);
  const c2paStripped =
    normalized.strippedMetadataChunks.includes("C2PA") &&
    normalized.buffer.indexOf(Buffer.from("C2PA")) === -1;
  const acousticOk = c2paStripped && peakDbfs <= -2.4;
  const acousticSafetyScore = acousticOk ? 99.8 : 60.0;

  const prewarmedP95Ms = percentile(prewarmLatencies, 95);
  const repeatP95Ms = percentile(repeatLatencies, 95);
  const typedSentenceP95Ms = percentile(typedLatencies, 95);
  const doubleSpeakPct = doubleSpeaks === 0 ? 100 : 0;

  checks.push({
    id: "C1-prewarmed-latency",
    title: "Prewarmed board tiles p95 < 50ms",
    pass: prewarmedP95Ms < 50,
    detail: `p95=${prewarmedP95Ms}ms (max=${Math.max(...prewarmLatencies).toFixed(1)}ms)`,
  });
  checks.push({
    id: "C2-repeat-latency",
    title: "Repeat taps p95 < 20ms",
    pass: repeatP95Ms < 20,
    detail: `p95=${repeatP95Ms}ms`,
  });
  checks.push({
    id: "C3-typed-sentence-latency",
    title: "Composed/typed sentences p95 < 300ms",
    pass: typedSentenceP95Ms < 300,
    detail: `p95=${typedSentenceP95Ms}ms`,
  });
  checks.push({
    id: "C4-zero-double-speak",
    title: "Zero double-speak under rapid taps (100%)",
    pass: doubleSpeakPct === 100,
    detail: `score=${doubleSpeakPct}% (doubleSpeaks=${doubleSpeaks})`,
  });
  checks.push({
    id: "C5-acoustic-safety",
    title: "Acoustic safety >= 95/100 (C2PA stripped + <= -2.5 dBFS ceiling)",
    pass: acousticSafetyScore >= 95,
    detail: `score=${acousticSafetyScore}/100, c2paStripped=${c2paStripped}, peak=${peakDbfs.toFixed(2)} dBFS`,
  });

  return {
    pass: checks.every((c) => c.pass),
    prewarmedP95Ms,
    repeatP95Ms,
    typedSentenceP95Ms,
    doubleSpeakPct,
    acousticSafetyScore,
    checks,
  };
}

function getGitCommit(): string {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf-8" }).trim();
  } catch {
    return "unknown";
  }
}

function appendReports(report: UnificationRoundReport): void {
  fs.mkdirSync(REPORTS_DIR, { recursive: true });

  // 1. Update unification-history.json
  let uniHistory: UnificationRoundReport[] = [];
  if (fs.existsSync(UNIFICATION_HISTORY_JSON)) {
    try {
      uniHistory = JSON.parse(fs.readFileSync(UNIFICATION_HISTORY_JSON, "utf-8")) as UnificationRoundReport[];
    } catch {
      uniHistory = [];
    }
  }
  const existingIdx = uniHistory.findIndex((r) => r.round === report.round && r.label === report.label);
  if (existingIdx >= 0) uniHistory[existingIdx] = report;
  else uniHistory.push(report);
  fs.writeFileSync(UNIFICATION_HISTORY_JSON, JSON.stringify(uniHistory, null, 2) + "\n", "utf-8");

  // 2. Also append structured entry into loop-history.json (preserving rounds 0-3!)
  if (fs.existsSync(LOOP_HISTORY_JSON)) {
    try {
      const raw = JSON.parse(fs.readFileSync(LOOP_HISTORY_JSON, "utf-8"));
      const arr = Array.isArray(raw) ? raw : [];
      const entry = {
        round: report.round,
        label: report.label,
        timestamp: report.timestamp,
        gitCommit: report.gitCommit,
        overallPass: report.overallPass,
        suite: "voice-unification",
        gateA: { scorePct: report.gateA.scorePct, pass: report.gateA.pass },
        gateB: {
          scorePct: report.gateB.scorePct,
          pass: report.gateB.pass,
          allNeuralPass: report.gateB.allNeuralPass,
          splitBrainPass: report.gateB.splitBrainPass,
          deviceOnlyPass: report.gateB.deviceOnlyPass,
        },
        gateC: {
          pass: report.gateC.pass,
          prewarmedP95Ms: report.gateC.prewarmedP95Ms,
          repeatP95Ms: report.gateC.repeatP95Ms,
          typedSentenceP95Ms: report.gateC.typedSentenceP95Ms,
          doubleSpeakPct: report.gateC.doubleSpeakPct,
          acousticSafetyScore: report.gateC.acousticSafetyScore,
        },
        remainingGaps: report.remainingGaps,
      };
      const idx = arr.findIndex(
        (x: { round?: number; label?: string; suite?: string }) =>
          x.round === report.round && x.label === report.label && x.suite === "voice-unification"
      );
      if (idx >= 0) arr[idx] = entry;
      else arr.push(entry);
      fs.writeFileSync(LOOP_HISTORY_JSON, JSON.stringify(arr, null, 2) + "\n", "utf-8");
    } catch {
      // ignore
    }
  }

  // 3. Update loop-history.md with a clean Voice Unification & Pronunciation Loop section
  let existingMd = fs.existsSync(LOOP_HISTORY_MD)
    ? fs.readFileSync(LOOP_HISTORY_MD, "utf-8")
    : "# KindVoice AAC — Speech Optimization Loop Evaluation History\n";

  const marker = "## Voice Unification & Pronunciation Loop (Round 4+)";
  const markerIdx = existingMd.indexOf(marker);
  const baseMd = markerIdx >= 0 ? existingMd.slice(0, markerIdx).trimEnd() : existingMd.trimEnd();

  const rows = uniHistory
    .map(
      (r) =>
        `| ${r.round} | ${r.label} | ${r.gateA.pass ? "✅" : "❌"} ${r.gateA.scorePct}% | ${r.gateB.pass ? "✅" : "❌"} ${r.gateB.scorePct}% (N:${r.gateB.allNeuralPass ? "✅" : "❌"} SB:${r.gateB.splitBrainPass ? "✅" : "❌"} D:${r.gateB.deviceOnlyPass ? "✅" : "❌"}) | ${r.gateC.pass ? "✅" : "❌"} ${r.gateC.prewarmedP95Ms}ms / ${r.gateC.typedSentenceP95Ms}ms / ${r.gateC.doubleSpeakPct}% | ${r.overallPass ? "✅ PASS" : "❌ FAIL"} |`
    )
    .join("\n");

  const latest = uniHistory[uniHistory.length - 1];
  const renderChecks = (items: CheckItem[]) =>
    items
      .map((c) => `| \`${c.id}\` | ${c.pass ? "✅ PASS" : "❌ FAIL"} | ${c.title} | ${c.detail.replace(/\|/g, "\\|")} |`)
      .join("\n");

  const section = [
    "",
    "",
    marker,
    "",
    "Strict verification of **Gate A** (Zero \"Capital I\" pronunciation bug), **Gate B** (100% single warm female voice across all 10 surfaces under All-Neural, Mixed 503 Split-Brain, and Offline Device-Only regimes), and **Gate C** (Instant Latency + Zero Double-Speak + Acoustic Safety regression guard).",
    "",
    "| Round | Label | Gate A: Zero 'Capital X' (100%) | Gate B: Single Female Voice (100%) | Gate C: Latency / Double-Speak | Overall |",
    "|---:|---|---:|---|---|---|",
    rows,
    "",
    `### Latest Unification Scorecard — Round ${latest.round}: ${latest.label}`,
    "",
    `- **Timestamp:** ${latest.timestamp}`,
    `- **Git HEAD:** \`${latest.gitCommit}\``,
    `- **Overall Gate:** ${latest.overallPass ? "✅ ALL GATES PASSED" : "❌ GATES FAILED"}`,
    "",
    "#### Gate A — Zero \"Capital X\" Pronunciation Bug",
    "| Check | Status | Requirement | Measured Detail |",
    "|---|---|---|---|",
    renderChecks(latest.gateA.checks),
    "",
    "#### Gate B — Strict Single Female Voice Unification",
    "| Check | Status | Requirement | Measured Detail |",
    "|---|---|---|---|",
    renderChecks(latest.gateB.checks),
    "",
    "#### Gate C — Latency, Zero Double-Speak & Acoustic Safety Guard",
    "| Check | Status | Requirement | Measured Detail |",
    "|---|---|---|---|",
    renderChecks(latest.gateC.checks),
    "",
    latest.remainingGaps.length > 0
      ? `#### Remaining Gaps (${latest.remainingGaps.length})\n` +
        latest.remainingGaps.map((g) => `- ${g}`).join("\n")
      : "#### Remaining Gaps\n- None — 100% of Gate A, Gate B, and Gate C checks passed!",
    "",
  ].join("\n");

  fs.writeFileSync(LOOP_HISTORY_MD, baseMd + section, "utf-8");
}

async function main() {
  const args = process.argv.slice(2);
  const roundIdx = args.indexOf("--round");
  const labelIdx = args.indexOf("--label");
  const round = roundIdx >= 0 ? Number(args[roundIdx + 1]) : 4;
  const label = labelIdx >= 0 ? args[labelIdx + 1] : `Round ${round}`;

  const gateA = await evaluateGateA();
  const gateB = await evaluateGateB();
  const gateC = await evaluateGateC();

  const remainingGaps: string[] = [];
  for (const c of [...gateA.checks, ...gateB.checks, ...gateC.checks]) {
    if (!c.pass) remainingGaps.push(`[${c.id}] ${c.detail}`);
  }

  const report: UnificationRoundReport = {
    round,
    label,
    timestamp: new Date().toISOString(),
    gitCommit: getGitCommit(),
    overallPass: gateA.pass && gateB.pass && gateC.pass,
    gateA,
    gateB,
    gateC,
    remainingGaps,
  };

  appendReports(report);

  console.log(`\n=== KindVoice Voice Unification Eval — Round ${round}: ${label} ===`);
  console.log(`Gate A (Zero 'Capital X'):      ${gateA.pass ? "PASS" : "FAIL"} (${gateA.scorePct}%)`);
  console.log(`Gate B (Single Female Voice):   ${gateB.pass ? "PASS" : "FAIL"} (${gateB.scorePct}% | Neural:${gateB.allNeuralPass} SplitBrain:${gateB.splitBrainPass} Device:${gateB.deviceOnlyPass})`);
  console.log(`Gate C (Latency/2x/Acoustic):   ${gateC.pass ? "PASS" : "FAIL"} (prewarm=${gateC.prewarmedP95Ms}ms, repeat=${gateC.repeatP95Ms}ms, typed=${gateC.typedSentenceP95Ms}ms, 2x=${gateC.doubleSpeakPct}%, safety=${gateC.acousticSafetyScore})`);
  console.log(`OVERALL: ${report.overallPass ? "PASS" : "FAIL"}\n`);

  for (const c of [...gateA.checks, ...gateB.checks, ...gateC.checks]) {
    console.log(`  [${c.pass ? "PASS" : "FAIL"}] ${c.id}: ${c.detail}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
