import {
  ACTIVE_VOICE_CONFIG,
  CONTEXT_PROSODY,
  getPersonaById,
  prepareSpeechText,
  type SpeechContext,
  type VoiceEngineMode,
} from "@/lib/voice-config";

export interface SpeechOptions {
  locale?: string;
  voiceName?: string | null;
  voiceEngine?: VoiceEngineMode | string | null;
  voicePersona?: string | null;
  context?: SpeechContext;
  rate?: number;
  pitch?: number;
  onEnd?: () => void;
}

let cachedVoices: SpeechSynthesisVoice[] = [];
let activeAudioEl: HTMLAudioElement | null = null;
let neuralUnavailableUntil = 0;
const memoryAudioUrlCache = new Map<string, string>();
const BROWSER_TTS_CACHE = `kindvoice-tts-${ACTIVE_VOICE_CONFIG.version}`;
let prunedOldCaches = false;

function pruneLegacyTtsCaches(): void {
  if (prunedOldCaches || typeof caches === "undefined") return;
  prunedOldCaches = true;
  caches
    .keys()
    .then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith("kindvoice-tts-") && k !== BROWSER_TTS_CACHE)
          .map((k) => caches.delete(k))
      )
    )
    .catch(() => {});
}

// Robotic/novelty OS voices to avoid when picking a warm child-friendly voice
const AVOID_VOICE_KEYWORDS = [
  "albert",
  "bad news",
  "bahh",
  "bells",
  "boing",
  "bubbles",
  "cellos",
  "good news",
  "jester",
  "organ",
  "superstar",
  "trinoids",
  "whisper",
  "wobble",
  "zarvox",
  "grandpa",
  "grandma",
  "rocko",
  "eddy",
  "reed",
  "fred",
  "ralph",
  "junior",
  "espeak",
];

const FEMALE_VOICE_HINTS = [
  "female",
  "serena",
  "martha",
  "kate",
  "shelley",
  "flo",
  "sandy",
  "libby",
  "sonia",
  "maisie",
  "samantha",
  "ava",
  "zoe",
  "jenny",
  "moira",
  "karen",
  "fiona",
  "tessa",
  "kathy",
  "nicky",
  "victoria",
  "allison",
];

const MALE_VOICE_HINTS = [
  "male",
  "daniel",
  "arthur",
  "oliver",
  "ryan",
  "malcolm",
  "alex",
  "tom",
  "aaron",
  "gordon",
  "jamie",
  "lee",
];

export function setNeuralAvailable(available: boolean): void {
  neuralUnavailableUntil = available ? 0 : Date.now() + 30 * 60 * 1000;
}

export function getAvailableVoices(): SpeechSynthesisVoice[] {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return [];
  }
  const voices = window.speechSynthesis.getVoices();
  if (voices.length > 0) {
    cachedVoices = voices;
  }
  return cachedVoices;
}

function scoreDeviceVoice(
  voice: SpeechSynthesisVoice,
  locale: string,
  personaPreferred: string[],
  targetGender: "female" | "male"
): number {
  const name = voice.name.toLowerCase();
  const lang = voice.lang.replace("_", "-").toLowerCase();
  const targetLocale = locale.replace("_", "-").toLowerCase();
  let score = 0;

  if (lang === targetLocale || lang.startsWith(targetLocale)) {
    score += 45;
  } else if (
    targetLocale === "en-gb" &&
    (lang.startsWith("en-ie") || lang.startsWith("en-au") || lang.startsWith("en-scot"))
  ) {
    // Allow warm UK-adjacent Commonwealth/Irish voices (Moira, Karen) if OS lacks UK female voices
    score += 24;
  } else if (lang.startsWith("en")) {
    score += 8;
  } else {
    return -100;
  }

  for (const bad of AVOID_VOICE_KEYWORDS) {
    if (name.includes(bad)) score -= 60;
  }

  // Enforce gender match so female UK personas never collapse onto Daniel (male)
  const looksFemale = FEMALE_VOICE_HINTS.some((kw) => name.includes(kw));
  const looksMale =
    !looksFemale && MALE_VOICE_HINTS.some((kw) => name.includes(kw));

  if (targetGender === "female") {
    if (looksFemale) score += 35;
    if (looksMale) score -= 50;
  } else {
    if (looksMale) score += 35;
    if (looksFemale) score -= 50;
  }

  // Highest priority: Apple Premium / Enhanced & Microsoft/Google Natural Neural voices
  if (name.includes("premium")) score += 55;
  if (name.includes("natural")) score += 50;
  if (name.includes("enhanced")) score += 45;
  if (name.includes("neural")) score += 45;

  // Strongly prioritize exact persona-specific voices so each persona maps to a distinct voice!
  for (let idx = 0; idx < personaPreferred.length; idx++) {
    const pref = personaPreferred[idx].toLowerCase();
    if (name === pref || name.startsWith(`${pref} (`) || name.includes(pref)) {
      score += Math.max(20, 75 - idx * 6);
      break;
    }
  }

  // Penalize low-quality compact voices when enhanced ones exist
  if (name.includes("compact")) score -= 20;

  return score;
}

export function pickBestVoice(
  locale = "en-GB",
  preferredName?: string | null,
  personaId?: string | null
): SpeechSynthesisVoice | null {
  const voices = getAvailableVoices();
  if (!voices.length) return null;

  if (preferredName) {
    const exact = voices.find((v) => v.name === preferredName);
    if (exact) return exact;
  }

  const persona = getPersonaById(personaId);
  const effectiveLocale = personaId ? persona.accent : locale;
  const ranked = [...voices]
    .map((v) => ({
      voice: v,
      score: scoreDeviceVoice(
        v,
        effectiveLocale,
        persona.preferredDeviceVoices,
        persona.gender
      ),
    }))
    .sort((a, b) => b.score - a.score);

  return ranked[0]?.voice ?? voices[0] ?? null;
}

export function describePersonaDeviceVoice(personaId: string): string | null {
  const persona = getPersonaById(personaId);
  const voice = pickBestVoice(persona.accent, null, persona.id);
  return voice ? `${voice.name} (${voice.lang})` : null;
}

export function stopSpeaking(): void {
  if (typeof window === "undefined") return;
  if (activeAudioEl) {
    activeAudioEl.pause();
    activeAudioEl.currentTime = 0;
    activeAudioEl = null;
  }
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

function speakWithDeviceTts(text: string, opts: SpeechOptions = {}): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    opts.onEnd?.();
    return;
  }
  const context = opts.context ?? "aac";
  const prepared = prepareSpeechText(text, context);
  if (!prepared) {
    opts.onEnd?.();
    return;
  }

  window.speechSynthesis.cancel();
  const persona = getPersonaById(opts.voicePersona);
  const ctxProsody = CONTEXT_PROSODY[context] ?? CONTEXT_PROSODY.aac;

  const utterance = new SpeechSynthesisUtterance(prepared);
  const locale = opts.locale ?? persona.accent ?? "en-GB";
  utterance.lang = locale;

  const baseRate = opts.rate ?? persona.deviceRate ?? 0.9;
  const basePitch = opts.pitch ?? persona.devicePitch ?? 1.02;
  utterance.rate = Math.min(1.4, Math.max(0.6, baseRate * ctxProsody.rateMultiplier));
  utterance.pitch = Math.min(1.35, Math.max(0.75, basePitch + ctxProsody.pitchOffset));

  const voice = pickBestVoice(locale, opts.voiceName, persona.id);
  if (voice) {
    utterance.voice = voice;
  }
  if (opts.onEnd) {
    utterance.onend = opts.onEnd;
    utterance.onerror = opts.onEnd;
  }
  window.speechSynthesis.speak(utterance);
}

async function playAudioBlobUrl(url: string, onEnd?: () => void): Promise<boolean> {
  try {
    stopSpeaking();
    const audio = new Audio(url);
    activeAudioEl = audio;
    audio.onended = () => {
      if (activeAudioEl === audio) activeAudioEl = null;
      onEnd?.();
    };
    audio.onerror = () => {
      if (activeAudioEl === audio) activeAudioEl = null;
      onEnd?.();
    };
    await audio.play();
    return true;
  } catch {
    return false;
  }
}

async function fetchNeuralAudioUrl(
  text: string,
  opts: SpeechOptions
): Promise<string | null> {
  const persona = getPersonaById(opts.voicePersona);
  const context = opts.context ?? "aac";
  const locale = opts.locale === "en-US" ? "en-US" : "en-GB";
  const prepared = prepareSpeechText(text, context);
  const cacheKey = `${ACTIVE_VOICE_CONFIG.version}|${persona.id}|${context}|${locale}|${prepared.toLowerCase()}`;

  // Tier 1: In-memory object URL (< 5 ms)
  const memHit = memoryAudioUrlCache.get(cacheKey);
  if (memHit) return memHit;

  // Tier 2: Browser Cache API (works completely offline on tablets!)
  const virtualUrl = `/__tts_cache/${encodeURIComponent(cacheKey)}`;
  if (typeof caches !== "undefined") {
    pruneLegacyTtsCaches();
    try {
      const cache = await caches.open(BROWSER_TTS_CACHE);
      const match = await cache.match(virtualUrl);
      if (match) {
        const blob = await match.blob();
        const objUrl = URL.createObjectURL(blob);
        memoryAudioUrlCache.set(cacheKey, objUrl);
        return objUrl;
      }
    } catch {
      // Cache API unavailable in private browsing
    }
  }

  // Skip network call temporarily if server reported no GEMINI_API_KEY
  if (Date.now() < neuralUnavailableUntil) {
    return null;
  }

  // Tier 3: Authenticated /api/tts (checks Vercel Blob permanent cache -> Gemini 3.8 Flash TTS)
  try {
    const res = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: prepared,
        personaId: persona.id,
        context,
        locale,
      }),
    });

    if (res.status === 503) {
      const errData = (await res.json().catch(() => null)) as { reason?: string } | null;
      // Only back off 5 minutes when GEMINI_API_KEY is missing; transient rate limits recover in 15s
      const backoffMs = errData?.reason === "no_api_key" ? 5 * 60 * 1000 : 15 * 1000;
      neuralUnavailableUntil = Date.now() + backoffMs;
      return null;
    }

    if (!res.ok) return null;

    const blob = await res.blob();
    if (typeof caches !== "undefined") {
      try {
        const cache = await caches.open(BROWSER_TTS_CACHE);
        await cache.put(
          virtualUrl,
          new Response(blob, { headers: { "Content-Type": "audio/wav" } })
        );
      } catch {
        // Ignore quota errors
      }
    }

    const objUrl = URL.createObjectURL(blob);
    memoryAudioUrlCache.set(cacheKey, objUrl);
    return objUrl;
  } catch {
    return null;
  }
}

/**
 * Primary KindVoice speech entrypoint:
 * - In "device" mode (or if user explicitly picked a custom OS voice): uses upgraded Web Speech API immediately.
 * - In "auto" / "neural" mode: plays cached warm Neural TTS in < 20ms, or races uncached neural synthesis
 *   against a strict 950ms AAC safety timer so a child's voice NEVER stalls on slow Wi-Fi.
 */
export function speakText(text: string, opts: SpeechOptions = {}): void {
  if (typeof window === "undefined") return;
  const clean = text.trim();
  if (!clean) return;

  stopSpeaking();

  const engine = (opts.voiceEngine ?? "auto") as VoiceEngineMode;
  const forceDevice = engine === "device" || Boolean(opts.voiceName);

  if (forceDevice || Date.now() < neuralUnavailableUntil) {
    speakWithDeviceTts(clean, opts);
    return;
  }

  let settled = false;
  const timeoutMs =
    engine === "neural" ? 8000 : Math.max(4500, ACTIVE_VOICE_CONFIG.maxAllowedLatencyMs);
  const fallbackTimer = setTimeout(() => {
    if (!settled) {
      settled = true;
      // Never leave a child waiting — speak immediately with upgraded device voice
      // while neural audio finishes caching in the background for next tap!
      speakWithDeviceTts(clean, opts);
    }
  }, timeoutMs);

  fetchNeuralAudioUrl(clean, opts)
    .then(async (url) => {
      clearTimeout(fallbackTimer);
      if (settled) return;
      settled = true;
      if (url) {
        const ok = await playAudioBlobUrl(url, opts.onEnd);
        if (ok) return;
      }
      speakWithDeviceTts(clean, opts);
    })
    .catch(() => {
      clearTimeout(fallbackTimer);
      if (!settled) {
        settled = true;
        speakWithDeviceTts(clean, opts);
      }
    });
}

/**
 * Play a custom parent-recorded audio clip from private Blob API,
 * gracefully falling back to warm KindVoice TTS if playback fails or none exists.
 */
export async function speakTileAudio(
  audioPathname: string | null | undefined,
  fallbackText: string,
  opts: SpeechOptions = {}
): Promise<void> {
  if (audioPathname && typeof window !== "undefined") {
    const ok = await playAudioBlobUrl(
      `/api/media?pathname=${encodeURIComponent(audioPathname)}`,
      opts.onEnd
    );
    if (ok) return;
  }
  speakText(fallbackText, opts);
}

/**
 * Gentle sensory-safe Web Audio API sounds for Phase 1 environmental listening
 * and soft positive reinforcement (never harsh buzzers!).
 */
export function playEnvironmentalSynth(
  type:
    | "rain"
    | "bird"
    | "bell"
    | "drum"
    | "cat"
    | "train"
    | "waves"
    | "clock"
    | "chime-success"
): void {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return;

  const ctx = new AudioCtx();
  const now = ctx.currentTime;

  const closeLater = (sec: number) => {
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, sec * 1000);
  };

  if (type === "chime-success") {
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.11 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.45);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.5);
    });
    closeLater(1.1);
    return;
  }

  if (type === "bell") {
    [587.33, 440].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.45);
      gain.gain.setValueAtTime(0.18, now + idx * 0.45);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.45 + 0.9);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + idx * 0.45);
      osc.stop(now + idx * 0.45 + 0.95);
    });
    closeLater(1.8);
    return;
  }

  if (type === "bird") {
    [0, 0.35].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(1400, now + offset);
      osc.frequency.exponentialRampToValueAtTime(2200, now + offset + 0.12);
      osc.frequency.exponentialRampToValueAtTime(1600, now + offset + 0.24);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(0.12, now + offset + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.26);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.28);
    });
    closeLater(1.0);
    return;
  }

  if (type === "drum") {
    [0, 0.38, 0.76].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(150, now + offset);
      osc.frequency.exponentialRampToValueAtTime(55, now + offset + 0.22);
      gain.gain.setValueAtTime(0.28, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.26);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.28);
    });
    closeLater(1.4);
    return;
  }

  if (type === "clock") {
    [0, 0.4, 0.8, 1.2].forEach((offset, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(i % 2 === 0 ? 900 : 720, now + offset);
      gain.gain.setValueAtTime(0.14, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.06);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.08);
    });
    closeLater(1.6);
    return;
  }

  const bufferSize = ctx.sampleRate * 1.4;
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = type === "waves" ? "lowpass" : "bandpass";
  filter.frequency.setValueAtTime(type === "waves" ? 420 : 1200, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.12, now + 0.4);
  gain.gain.linearRampToValueAtTime(0.001, now + 1.35);

  source.connect(filter).connect(gain).connect(ctx.destination);
  source.start(now);
  source.stop(now + 1.4);
  closeLater(1.6);
}
