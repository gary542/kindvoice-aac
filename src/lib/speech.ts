import {
  ACTIVE_VOICE_CONFIG,
  CONTEXT_PROSODY,
  buildChildSpeechOptions,
  getPersonaById,
  prepareSpeechText,
  resolveEffectiveLocale,
  type ChildVoiceProfile,
  type SpeechContext,
  type VoiceEngineMode,
} from "@/lib/voice-config";
import { normalizeAudioLookupKey } from "@/data/static-audio-catalog";
import {
  STATIC_AUDIO_VOICE_ID,
  isStaticAudioPath,
  resolveSentenceStaticAudioPaths,
  resolveStaticAudioPath,
} from "@/lib/static-audio";

export { buildChildSpeechOptions, type ChildVoiceProfile };

export interface SpeechOptions {
  locale?: string;
  voiceName?: string | null;
  voiceEngine?: VoiceEngineMode | string | null;
  voicePersona?: string | null;
  context?: SpeechContext;
  rate?: number;
  pitch?: number;
  /** Optional direct static MP3 path from `aac_tile.audio_path` */
  audioPath?: string | null;
  onEnd?: () => void;
}

export type SpeechPlaybackEngine =
  | "static-webaudio"
  | "static-webaudio-stitched"
  | "static-htmlaudio"
  | "custom-eve-webaudio"
  | "custom-audio"
  | "device-speech";

export type SpeechCacheStatus =
  | "MEM-BUFFER-HIT"
  | "MEM-STITCH-HIT"
  | "CACHE-API-HIT"
  | "STATIC-FETCH"
  | "CUSTOM-EVE-SYNTH"
  | "CUSTOM"
  | "DEVICE-FALLBACK";

export interface SpeechPlaybackEvent {
  requestId: number;
  text: string;
  preparedText: string;
  context: SpeechContext;
  personaId: string;
  engine: SpeechPlaybackEngine;
  voiceId: string;
  cacheStatus: SpeechCacheStatus;
  latencyMs: number;
  startedAt: number;
}

export interface SpeechEngineState {
  generation: number;
  isSpeaking: boolean;
  activeStreams: number;
  memoryBufferCount: number;
  inFlightCount: number;
}

const STATIC_AUDIO_CACHE = `kindvoice-static-audio-${ACTIVE_VOICE_CONFIG.version}`;
const MAX_MEMORY_BUFFERS = 240;
const MAX_PLAYBACK_HISTORY = 60;
const STATIC_VOICE_CANONICAL_ID = `elevenlabs-static:${ACTIVE_VOICE_CONFIG.modelId}:${STATIC_AUDIO_VOICE_ID}`;

// ── Module-Level Playback & Concurrency State (Stop-Before-Play Guard) ───────
let speechGeneration = 0;
let activeBufferSource: AudioBufferSourceNode | null = null;
let activeAudioEl: HTMLAudioElement | null = null;
let pooledAudioEl: HTMLAudioElement | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let activeAbortController: AbortController | null = null;
let activeSpeechPlaying = false;

// ── Shared AudioContext & L1 Memory Cache ────────────────────────────────────
let sharedAudioCtx: AudioContext | null = null;
let audioUnlockListenersAttached = false;
let voicesListenerAttached = false;
let cachedVoices: SpeechSynthesisVoice[] = [];

const memoryBufferCache = new Map<string, AudioBuffer>();
const inFlightAudioFetch = new Map<string, Promise<AudioBuffer | null>>();
const playbackHistory: SpeechPlaybackEvent[] = [];
const speechEventListeners = new Set<(event: SpeechPlaybackEvent) => void>();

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
  "espeak",
];

function nowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function recordPlaybackEvent(event: SpeechPlaybackEvent): void {
  playbackHistory.push(event);
  if (playbackHistory.length > MAX_PLAYBACK_HISTORY) {
    playbackHistory.splice(0, playbackHistory.length - MAX_PLAYBACK_HISTORY);
  }
  for (const listener of speechEventListeners) {
    try {
      listener(event);
    } catch {
      // Telemetry listeners must never disrupt AAC speech
    }
  }
}

export function getLastPlaybackEvent(): SpeechPlaybackEvent | null {
  return playbackHistory.length > 0
    ? playbackHistory[playbackHistory.length - 1]
    : null;
}

export function getPlaybackHistory(): SpeechPlaybackEvent[] {
  return [...playbackHistory];
}

export function onSpeechEvent(
  listener: (event: SpeechPlaybackEvent) => void
): () => void {
  speechEventListeners.add(listener);
  return () => {
    speechEventListeners.delete(listener);
  };
}

export function getSpeechEngineState(): SpeechEngineState {
  const activeStreams =
    (activeBufferSource ? 1 : 0) +
    (activeAudioEl ? 1 : 0) +
    (activeUtterance ? 1 : 0);
  return {
    generation: speechGeneration,
    isSpeaking: activeSpeechPlaying,
    activeStreams,
    memoryBufferCount: memoryBufferCache.size,
    inFlightCount: inFlightAudioFetch.size,
  };
}

// ── Shared Web Audio Context & iOS/Android Gesture Unlock ────────────────────

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  const ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  return ctor ?? null;
}

function getSharedAudioContext(): AudioContext | null {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

/**
 * Unlocks / resumes the shared AudioContext on the first user gesture so iOS
 * Safari and Android Chrome never silently block audio playback.
 */
export function unlockAudioContext(): AudioContext | null {
  const ctx = getSharedAudioContext();
  if (!ctx) return null;
  if (ctx.state === "suspended" && typeof ctx.resume === "function") {
    try {
      const p = ctx.resume();
      if (p && typeof p.catch === "function") {
        p.catch(() => {});
      }
    } catch {
      // Ignore outside-gesture errors
    }
  }
  return ctx;
}

function getPooledAudioElement(): HTMLAudioElement | null {
  if (typeof window === "undefined" || typeof Audio === "undefined") {
    return null;
  }
  if (!pooledAudioEl) {
    try {
      pooledAudioEl = new Audio();
      pooledAudioEl.preload = "auto";
    } catch {
      return null;
    }
  }
  return pooledAudioEl;
}

function ensureGlobalBootstrapListeners(): void {
  if (typeof window === "undefined") return;

  if (!audioUnlockListenersAttached && typeof window.addEventListener === "function") {
    audioUnlockListenersAttached = true;
    const handleFirstGesture = () => {
      unlockAudioContext();
    };
    window.addEventListener("pointerdown", handleFirstGesture, {
      capture: true,
      passive: true,
    });
    window.addEventListener("touchstart", handleFirstGesture, {
      capture: true,
      passive: true,
    });
    window.addEventListener("keydown", handleFirstGesture, {
      capture: true,
      passive: true,
    });
  }

  if (
    !voicesListenerAttached &&
    "speechSynthesis" in window &&
    window.speechSynthesis
  ) {
    voicesListenerAttached = true;
    try {
      const initial = window.speechSynthesis.getVoices();
      if (initial.length > 0) cachedVoices = initial;
      window.speechSynthesis.addEventListener?.("voiceschanged", () => {
        try {
          const next = window.speechSynthesis.getVoices();
          if (next.length > 0) cachedVoices = next;
        } catch {
          // Ignore
        }
      });
    } catch {
      // Ignore
    }
  }
}

ensureGlobalBootstrapListeners();

// ── Atomic Stop-Before-Play ──────────────────────────────────────────────────

function clearActivePlaybackResources(): void {
  if (activeAbortController) {
    try {
      activeAbortController.abort();
    } catch {
      // Ignore
    }
    activeAbortController = null;
  }

  if (activeBufferSource) {
    const src = activeBufferSource;
    activeBufferSource = null;
    src.onended = null;
    try {
      src.stop(0);
    } catch {
      // Already stopped
    }
    try {
      src.disconnect();
    } catch {
      // Ignore
    }
  }

  if (activeAudioEl) {
    const el = activeAudioEl;
    activeAudioEl = null;
    el.onended = null;
    el.onerror = null;
    try {
      el.pause();
      el.currentTime = 0;
    } catch {
      // Ignore
    }
  }

  if (activeUtterance) {
    activeUtterance.onend = null;
    activeUtterance.onerror = null;
    activeUtterance = null;
  }

  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }

  activeSpeechPlaying = false;
}

/**
 * Immediately stops any active speech or clip playback so rapid AAC taps
 * never overlap or stack.
 */
export function stopSpeaking(): void {
  speechGeneration += 1;
  clearActivePlaybackResources();
}

export function resetSpeechSession(): void {
  stopSpeaking();
}

export function resetSpeechStateForTests(): void {
  stopSpeaking();
  memoryBufferCache.clear();
  inFlightAudioFetch.clear();
  playbackHistory.length = 0;
  cachedVoices = [];
  sharedAudioCtx = null;
  pooledAudioEl = null;
  audioUnlockListenersAttached = false;
  voicesListenerAttached = false;
  ensureGlobalBootstrapListeners();
}

/**
 * Lightweight zero-network bootstrap kept for compatibility with workspace mount hooks.
 */
export async function initSpeechEngine(): Promise<{
  staticAudioAvailable: boolean;
  voiceId: string;
}> {
  ensureGlobalBootstrapListeners();
  getAvailableVoices();
  return {
    staticAudioAvailable: true,
    voiceId: STATIC_VOICE_CANONICAL_ID,
  };
}

// ── L1 Memory Buffer Cache & Static MP3 Loader (Zero API Calls) ──────────────

function setMemoryBuffer(audioUrl: string, buffer: AudioBuffer): void {
  if (memoryBufferCache.has(audioUrl)) {
    memoryBufferCache.delete(audioUrl);
  }
  memoryBufferCache.set(audioUrl, buffer);
  while (memoryBufferCache.size > MAX_MEMORY_BUFFERS) {
    const oldestKey = memoryBufferCache.keys().next().value;
    if (oldestKey === undefined) break;
    memoryBufferCache.delete(oldestKey);
  }
}

export function hasMemoryCachedAudioPath(audioPath: string): boolean {
  return memoryBufferCache.has(audioPath);
}

function withAudioVersion(audioPath: string): string {
  if (!audioPath.startsWith("/audio/")) return audioPath;
  const sep = audioPath.includes("?") ? "&" : "?";
  return `${audioPath}${sep}v=${encodeURIComponent(ACTIVE_VOICE_CONFIG.version)}`;
}

async function fetchStaticArrayBuffer(
  audioPath: string,
  signal?: AbortSignal
): Promise<{ bytes: ArrayBuffer; cacheStatus: "CACHE-API-HIT" | "STATIC-FETCH" } | null> {
  if (typeof window === "undefined") return null;
  const versionedPath = withAudioVersion(audioPath);

  // 1. Check Browser Cache API first for instant offline reads
  if (typeof caches !== "undefined") {
    try {
      const cache = await caches.open(STATIC_AUDIO_CACHE);
      const cached = await cache.match(versionedPath);
      if (cached && cached.ok) {
        const bytes = await cached.arrayBuffer();
        if (bytes.byteLength >= 512) {
          return { bytes, cacheStatus: "CACHE-API-HIT" };
        }
      }
    } catch {
      // Cache API unavailable (e.g. private browsing) — continue to fetch
    }
  }

  // 2. Fetch static MP3 asset (served from SW cache offline or static CDN online)
  try {
    const res = await fetch(versionedPath, {
      method: "GET",
      cache: "force-cache",
      signal,
    });
    if (!res.ok) return null;
    const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
    if (contentType && !contentType.includes("audio") && !contentType.includes("octet-stream")) {
      return null;
    }

    const bytes = await res.arrayBuffer();
    if (bytes.byteLength < 512) return null;

    if (typeof caches !== "undefined") {
      try {
        const cache = await caches.open(STATIC_AUDIO_CACHE);
        await cache.put(
          versionedPath,
          new Response(bytes.slice(0), {
            status: 200,
            headers: { "Content-Type": "audio/mpeg" },
          })
        );
      } catch {
        // Ignore storage quota errors
      }
    }

    return { bytes, cacheStatus: "STATIC-FETCH" };
  } catch {
    return null;
  }
}

/**
 * Loads and decodes a static MP3 into a Web Audio `AudioBuffer`, coalescing
 * concurrent loads for the same path.
 */
export async function loadStaticAudioBuffer(
  audioPath: string,
  signal?: AbortSignal
): Promise<{ buffer: AudioBuffer | null; cacheStatus: SpeechCacheStatus }> {
  const cached = memoryBufferCache.get(audioPath);
  if (cached) {
    return { buffer: cached, cacheStatus: "MEM-BUFFER-HIT" };
  }

  const ctx = getSharedAudioContext();
  if (!ctx || typeof ctx.decodeAudioData !== "function") {
    return { buffer: null, cacheStatus: "STATIC-FETCH" };
  }

  const existing = inFlightAudioFetch.get(audioPath);
  if (existing) {
    const buf = await existing;
    return { buffer: buf, cacheStatus: buf ? "MEM-BUFFER-HIT" : "STATIC-FETCH" };
  }

  let status: SpeechCacheStatus = "STATIC-FETCH";
  const loader = (async (): Promise<AudioBuffer | null> => {
    try {
      const fetched = await fetchStaticArrayBuffer(audioPath, signal);
      if (!fetched) return null;
      status = fetched.cacheStatus;
      const decoded = await ctx.decodeAudioData(fetched.bytes.slice(0));
      if (!decoded || decoded.length <= 0) return null;
      setMemoryBuffer(audioPath, decoded);
      return decoded;
    } catch {
      return null;
    } finally {
      inFlightAudioFetch.delete(audioPath);
    }
  })();

  inFlightAudioFetch.set(audioPath, loader);
  const buffer = await loader;
  return { buffer, cacheStatus: status };
}

// ── Web Audio Playback & Seamless Sentence Stitching ─────────────────────────

function trimSilenceBounds(buffer: AudioBuffer): { start: number; end: number } {
  if (typeof buffer.getChannelData !== "function" || buffer.length < 256) {
    return { start: 0, end: buffer.length };
  }
  const data = buffer.getChannelData(0);
  const threshold = 0.008;
  let start = 0;
  while (start < data.length && Math.abs(data[start]) < threshold) {
    start++;
  }
  let end = data.length - 1;
  while (end > start && Math.abs(data[end]) < threshold) {
    end--;
  }
  const padStart = Math.round(buffer.sampleRate * 0.012);
  const padEnd = Math.round(buffer.sampleRate * 0.03);
  return {
    start: Math.max(0, start - padStart),
    end: Math.min(data.length, Math.max(start + 128, end + padEnd)),
  };
}

function stitchAudioBuffers(
  buffers: AudioBuffer[],
  ctx: AudioContext
): AudioBuffer | null {
  if (buffers.length < 2 || typeof ctx.createBuffer !== "function") return null;

  const sampleRate = buffers[0].sampleRate || 44100;
  const channels = buffers[0].numberOfChannels || 1;
  for (const b of buffers) {
    if (
      b.sampleRate !== sampleRate ||
      b.length <= 0 ||
      typeof b.getChannelData !== "function"
    ) {
      return null;
    }
  }

  const slices = buffers.map((b) => ({
    buf: b,
    ...trimSilenceBounds(b),
  }));

  const gapSamples = Math.round(sampleRate * 0.025);
  const crossfadeSamples = Math.round(sampleRate * 0.006);

  let totalLength = 0;
  for (let i = 0; i < slices.length; i++) {
    totalLength += slices[i].end - slices[i].start;
    if (i > 0) {
      totalLength += gapSamples - crossfadeSamples;
    }
  }
  if (totalLength <= 0) return null;

  try {
    const out = ctx.createBuffer(channels, totalLength, sampleRate);
    for (let ch = 0; ch < channels; ch++) {
      const outData = out.getChannelData(ch);
      let writeOffset = 0;
      for (let i = 0; i < slices.length; i++) {
        const { buf, start, end } = slices[i];
        const srcData = buf.getChannelData(Math.min(ch, buf.numberOfChannels - 1));
        const len = end - start;
        if (i === 0) {
          outData.set(srcData.subarray(start, end), 0);
          writeOffset = len;
        } else {
          const startPos = Math.max(0, writeOffset + gapSamples - crossfadeSamples);
          for (let s = 0; s < len && startPos + s < outData.length; s++) {
            const sample = srcData[start + s];
            if (s < crossfadeSamples && startPos + s < writeOffset) {
              const fadeIn = s / crossfadeSamples;
              outData[startPos + s] =
                outData[startPos + s] * (1 - fadeIn) + sample * fadeIn;
            } else {
              outData[startPos + s] = sample;
            }
          }
          writeOffset = startPos + len;
        }
      }
    }
    return out;
  } catch {
    return null;
  }
}

async function playAudioBufferGuarded(
  buffer: AudioBuffer,
  gen: number,
  meta: Omit<SpeechPlaybackEvent, "requestId" | "latencyMs" | "startedAt">,
  tapTs: number,
  playbackRate = 1.0,
  onEnd?: () => void
): Promise<boolean> {
  if (gen !== speechGeneration) return false;
  const ctx = unlockAudioContext();
  if (!ctx) return false;

  if (ctx.state === "suspended" && typeof ctx.resume === "function") {
    try {
      await ctx.resume();
    } catch {
      return false;
    }
  }
  if (gen !== speechGeneration) return false;

  try {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    if (
      src.playbackRate &&
      typeof playbackRate === "number" &&
      Number.isFinite(playbackRate)
    ) {
      src.playbackRate.value = Math.min(1.35, Math.max(0.65, playbackRate));
    }
    src.connect(ctx.destination);

    activeBufferSource = src;
    activeSpeechPlaying = true;

    src.onended = () => {
      if (activeBufferSource === src) {
        activeBufferSource = null;
        activeSpeechPlaying = false;
      }
      try {
        src.disconnect();
      } catch {
        // Ignore
      }
      if (gen === speechGeneration) {
        onEnd?.();
      }
    };

    src.start(0);
    recordPlaybackEvent({
      ...meta,
      requestId: gen,
      latencyMs: Math.max(0, Math.round(nowMs() - tapTs)),
      startedAt: Date.now(),
    });
    return true;
  } catch {
    activeBufferSource = null;
    activeSpeechPlaying = false;
    return false;
  }
}

async function playHtmlAudioGuarded(
  srcUrl: string,
  gen: number,
  meta: Omit<SpeechPlaybackEvent, "requestId" | "latencyMs" | "startedAt">,
  tapTs: number,
  playbackRate = 1.0,
  onEnd?: () => void
): Promise<boolean> {
  if (gen !== speechGeneration) return false;
  const el = getPooledAudioElement();
  if (!el) return false;

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    el.onended = () => {
      if (activeAudioEl === el) {
        activeAudioEl = null;
        activeSpeechPlaying = false;
      }
      if (gen === speechGeneration) {
        onEnd?.();
      }
      finish(true);
    };

    el.onerror = () => {
      if (activeAudioEl === el) {
        activeAudioEl = null;
        activeSpeechPlaying = false;
      }
      finish(false);
    };

    try {
      el.pause();
      el.currentTime = 0;
      el.src = srcUrl;
      el.playbackRate = Math.min(1.35, Math.max(0.65, playbackRate));
      activeAudioEl = el;
      activeSpeechPlaying = true;
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === "function") {
        playPromise
          .then(() => {
            if (gen !== speechGeneration) {
              try {
                el.pause();
              } catch {
                // Ignore
              }
              finish(false);
              return;
            }
            recordPlaybackEvent({
              ...meta,
              requestId: gen,
              latencyMs: Math.max(0, Math.round(nowMs() - tapTs)),
              startedAt: Date.now(),
            });
            finish(true);
          })
          .catch(() => {
            if (activeAudioEl === el) {
              activeAudioEl = null;
              activeSpeechPlaying = false;
            }
            finish(false);
          });
      } else {
        recordPlaybackEvent({
          ...meta,
          requestId: gen,
          latencyMs: Math.max(0, Math.round(nowMs() - tapTs)),
          startedAt: Date.now(),
        });
        finish(true);
      }
    } catch {
      if (activeAudioEl === el) {
        activeAudioEl = null;
        activeSpeechPlaying = false;
      }
      finish(false);
    }
  });
}

// ── Quiet Graceful Device Speech Fallback (Only if Static File Missing/Fails) ─

export function getAvailableVoices(): SpeechSynthesisVoice[] {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return [];
  }
  ensureGlobalBootstrapListeners();
  try {
    const voices = window.speechSynthesis.getVoices();
    if (voices && voices.length > 0) cachedVoices = voices;
  } catch {
    // Ignore
  }
  return cachedVoices;
}

export function pickBestVoice(
  locale = "en-US",
  preferredName?: string | null,
  personaId?: string | null
): SpeechSynthesisVoice | null {
  const voices = getAvailableVoices();
  if (!voices.length) return null;

  const persona = getPersonaById(personaId);
  const trimmedPreferred = preferredName?.trim();
  if (trimmedPreferred) {
    const exact = voices.find((v) => v.name === trimmedPreferred);
    if (exact) return exact;
  }

  const effectiveLocale = resolveEffectiveLocale(persona.id, locale, null);
  const targetLang = effectiveLocale.toLowerCase();

  let best: SpeechSynthesisVoice | null = null;
  let bestScore = -Infinity;
  for (const v of voices) {
    const name = v.name.toLowerCase();
    const lang = v.lang.replace("_", "-").toLowerCase();
    let score = 0;
    if (lang === targetLang || lang.startsWith(targetLang)) score += 40;
    else if (lang.startsWith("en")) score += 10;
    else continue;

    if (AVOID_VOICE_KEYWORDS.some((kw) => name.includes(kw))) score -= 200;
    for (let i = 0; i < persona.preferredDeviceVoices.length; i++) {
      if (name.includes(persona.preferredDeviceVoices[i].toLowerCase())) {
        score += 80 - i * 5;
        break;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = v;
    }
  }
  return best ?? voices[0] ?? null;
}

export function describePersonaDeviceVoice(personaId: string): string | null {
  const persona = getPersonaById(personaId);
  const voice = pickBestVoice(persona.accent, null, persona.id);
  return voice ? `${voice.name} (${voice.lang})` : null;
}

function speakWithDeviceFallbackGuarded(
  rawText: string,
  opts: SpeechOptions,
  gen: number,
  tapTs: number
): void {
  if (gen !== speechGeneration) return;
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    opts.onEnd?.();
    return;
  }

  const context = opts.context ?? "aac";
  const prepared = prepareSpeechText(rawText, context);
  if (!prepared) {
    opts.onEnd?.();
    return;
  }

  const persona = getPersonaById(opts.voicePersona);
  const prosody = CONTEXT_PROSODY[context] ?? CONTEXT_PROSODY.aac;

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(prepared);
    const voice = pickBestVoice(
      opts.locale ?? persona.accent,
      opts.voiceName,
      persona.id
    );
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = opts.locale ?? persona.accent;
    }

    const baseRate = opts.rate ?? persona.deviceRate;
    const basePitch = opts.pitch ?? persona.devicePitch;
    utterance.rate = Math.min(1.4, Math.max(0.6, baseRate * prosody.rateMultiplier));
    utterance.pitch = Math.min(1.4, Math.max(0.7, basePitch + prosody.pitchOffset));

    activeUtterance = utterance;
    activeSpeechPlaying = true;

    utterance.onend = () => {
      if (activeUtterance === utterance) {
        activeUtterance = null;
        activeSpeechPlaying = false;
      }
      if (gen === speechGeneration) {
        opts.onEnd?.();
      }
    };

    utterance.onerror = () => {
      if (activeUtterance === utterance) {
        activeUtterance = null;
        activeSpeechPlaying = false;
      }
      if (gen === speechGeneration) {
        opts.onEnd?.();
      }
    };

    window.speechSynthesis.speak(utterance);
    recordPlaybackEvent({
      requestId: gen,
      text: rawText.trim(),
      preparedText: prepared,
      context,
      personaId: persona.id,
      engine: "device-speech",
      voiceId: voice ? `device:${voice.name}` : "device:default",
      cacheStatus: "DEVICE-FALLBACK",
      latencyMs: Math.max(0, Math.round(nowMs() - tapTs)),
      startedAt: Date.now(),
    });
  } catch {
    activeUtterance = null;
    activeSpeechPlaying = false;
    opts.onEnd?.();
  }
}

// ── Public Speech Playback API ───────────────────────────────────────────────

function computeClipPlaybackRate(opts: SpeechOptions): number {
  const persona = getPersonaById(opts.voicePersona);
  if (typeof opts.rate !== "number" || !Number.isFinite(opts.rate)) return 1.0;
  // Normalize around the child profile default (~0.92) so default sounds 1.0x natural Eve speed
  const normalized = opts.rate / (persona.deviceRate || 0.9);
  return Math.min(1.25, Math.max(0.75, normalized));
}

async function playStaticPathOrFallback(
  audioPath: string,
  text: string,
  opts: SpeechOptions,
  gen: number,
  tapTs: number
): Promise<void> {
  const context = opts.context ?? "aac";
  const persona = getPersonaById(opts.voicePersona);
  const playbackRate = computeClipPlaybackRate(opts);

  const controller = new AbortController();
  activeAbortController = controller;

  try {
    // 1. Preferred Web Audio API path (sub-5ms when L1 cached, zero overlap)
    const { buffer, cacheStatus } = await loadStaticAudioBuffer(
      audioPath,
      controller.signal
    );
    if (gen !== speechGeneration) return;

    if (buffer) {
      const ok = await playAudioBufferGuarded(
        buffer,
        gen,
        {
          text: text.trim(),
          preparedText: text.trim(),
          context,
          personaId: persona.id,
          engine: "static-webaudio",
          voiceId: STATIC_VOICE_CANONICAL_ID,
          cacheStatus,
        },
        tapTs,
        playbackRate,
        opts.onEnd
      );
      if (ok || gen !== speechGeneration) return;
    }

    // 2. Pooled HTMLAudioElement fallback for browsers without Web Audio decode support
    const htmlOk = await playHtmlAudioGuarded(
      withAudioVersion(audioPath),
      gen,
      {
        text: text.trim(),
        preparedText: text.trim(),
        context,
        personaId: persona.id,
        engine: "static-htmlaudio",
        voiceId: STATIC_VOICE_CANONICAL_ID,
        cacheStatus: "STATIC-FETCH",
      },
      tapTs,
      playbackRate,
      opts.onEnd
    );
    if (htmlOk || gen !== speechGeneration) return;
  } catch {
    // Quiet fallback below
  } finally {
    if (activeAbortController === controller) {
      activeAbortController = null;
    }
  }

  // 3. Quiet graceful fallback to Web Speech API ONLY if static file failed to load
  if (gen === speechGeneration) {
    speakWithDeviceFallbackGuarded(text, opts, gen, tapTs);
  }
}

async function playStitchedPathsOrFallback(
  paths: string[],
  text: string,
  opts: SpeechOptions,
  gen: number,
  tapTs: number
): Promise<void> {
  const context = opts.context ?? "aac";
  const persona = getPersonaById(opts.voicePersona);
  const playbackRate = computeClipPlaybackRate(opts);
  const ctx = unlockAudioContext();

  const controller = new AbortController();
  activeAbortController = controller;

  try {
    if (ctx) {
      const results = await Promise.all(
        paths.map((p) => loadStaticAudioBuffer(p, controller.signal))
      );
      if (gen !== speechGeneration) return;

      const buffers = results
        .map((r) => r.buffer)
        .filter((b): b is AudioBuffer => b !== null);

      if (buffers.length === paths.length) {
        const stitched = stitchAudioBuffers(buffers, ctx);
        if (stitched) {
          const ok = await playAudioBufferGuarded(
            stitched,
            gen,
            {
              text: text.trim(),
              preparedText: text.trim(),
              context,
              personaId: persona.id,
              engine: "static-webaudio-stitched",
              voiceId: STATIC_VOICE_CANONICAL_ID,
              cacheStatus: "MEM-STITCH-HIT",
            },
            tapTs,
            playbackRate,
            opts.onEnd
          );
          if (ok || gen !== speechGeneration) return;
        }
      }
    }
  } catch {
    // Fall through quietly to device fallback
  } finally {
    if (activeAbortController === controller) {
      activeAbortController = null;
    }
  }

  if (gen === speechGeneration) {
    speakWithDeviceFallbackGuarded(text, opts, gen, tapTs);
  }
}

async function playCustomEveApiOrFallback(
  text: string,
  opts: SpeechOptions,
  gen: number,
  tapTs: number
): Promise<void> {
  const context = opts.context ?? "aac";
  const persona = getPersonaById(opts.voicePersona);
  const playbackRate = computeClipPlaybackRate(opts);
  const lookupKey = normalizeAudioLookupKey(text, context);
  const cacheUrl = `/api/audio/custom/__cache__/${encodeURIComponent(lookupKey)}`;

  // 1. Instant L1 decoded memory buffer hit for repeated custom phrases
  const memBuf = memoryBufferCache.get(cacheUrl);
  if (memBuf) {
    const ok = await playAudioBufferGuarded(
      memBuf,
      gen,
      {
        text: text.trim(),
        preparedText: text.trim(),
        context,
        personaId: persona.id,
        engine: "custom-eve-webaudio",
        voiceId: STATIC_VOICE_CANONICAL_ID,
        cacheStatus: "MEM-BUFFER-HIT",
      },
      tapTs,
      playbackRate,
      opts.onEnd
    );
    if (ok || gen !== speechGeneration) return;
  }

  // 2. Check Browser Cache API so previously played custom words work offline too
  const ctx = getSharedAudioContext();
  if (ctx && typeof caches !== "undefined") {
    try {
      const cache = await caches.open(STATIC_AUDIO_CACHE);
      const cached = await cache.match(cacheUrl);
      if (cached && cached.ok) {
        const bytes = await cached.arrayBuffer();
        if (bytes.byteLength >= 512 && gen === speechGeneration) {
          const decoded = await ctx.decodeAudioData(bytes.slice(0));
          if (decoded && decoded.length > 0) {
            setMemoryBuffer(cacheUrl, decoded);
            const ok = await playAudioBufferGuarded(
              decoded,
              gen,
              {
                text: text.trim(),
                preparedText: text.trim(),
                context,
                personaId: persona.id,
                engine: "custom-eve-webaudio",
                voiceId: STATIC_VOICE_CANONICAL_ID,
                cacheStatus: "CACHE-API-HIT",
              },
              tapTs,
              playbackRate,
              opts.onEnd
            );
            if (ok || gen !== speechGeneration) return;
          }
        }
      }
    } catch {
      // Continue to server fetch
    }
  }

  // 3. Call authenticated pay-once `/api/audio/custom` (Eve) with safety timeout
  const controller = new AbortController();
  activeAbortController = controller;
  const timeoutId = setTimeout(() => {
    try {
      controller.abort();
    } catch {
      // Ignore
    }
  }, 4500);

  try {
    const res = await fetch("/api/audio/custom", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: text.trim(), context }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (gen !== speechGeneration) return;

    if (res.ok) {
      const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
      if (contentType.includes("application/json")) {
        const data = (await res.json().catch(() => null)) as {
          staticAudioPath?: string;
        } | null;
        if (data?.staticAudioPath && gen === speechGeneration) {
          await playStaticPathOrFallback(
            data.staticAudioPath,
            text,
            opts,
            gen,
            tapTs
          );
          return;
        }
      } else if (contentType.includes("audio")) {
        const bytes = await res.arrayBuffer();
        if (bytes.byteLength >= 512 && gen === speechGeneration) {
          // Cache locally for instant offline replays
          if (typeof caches !== "undefined") {
            try {
              const cache = await caches.open(STATIC_AUDIO_CACHE);
              await cache.put(
                cacheUrl,
                new Response(bytes.slice(0), {
                  status: 200,
                  headers: { "Content-Type": "audio/mpeg" },
                })
              );
            } catch {
              // Ignore quota errors
            }
          }

          if (ctx && typeof ctx.decodeAudioData === "function") {
            try {
              const decoded = await ctx.decodeAudioData(bytes.slice(0));
              if (decoded && decoded.length > 0) {
                setMemoryBuffer(cacheUrl, decoded);
                const ok = await playAudioBufferGuarded(
                  decoded,
                  gen,
                  {
                    text: text.trim(),
                    preparedText: text.trim(),
                    context,
                    personaId: persona.id,
                    engine: "custom-eve-webaudio",
                    voiceId: STATIC_VOICE_CANONICAL_ID,
                    cacheStatus: "CUSTOM-EVE-SYNTH",
                  },
                  tapTs,
                  playbackRate,
                  opts.onEnd
                );
                if (ok || gen !== speechGeneration) return;
              }
            } catch {
              // Fall through to HTMLAudio blob URL
            }
          }

          if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
            const blobUrl = URL.createObjectURL(
              new Blob([bytes], { type: "audio/mpeg" })
            );
            const htmlOk = await playHtmlAudioGuarded(
              blobUrl,
              gen,
              {
                text: text.trim(),
                preparedText: text.trim(),
                context,
                personaId: persona.id,
                engine: "static-htmlaudio",
                voiceId: STATIC_VOICE_CANONICAL_ID,
                cacheStatus: "CUSTOM-EVE-SYNTH",
              },
              tapTs,
              playbackRate,
              () => {
                URL.revokeObjectURL(blobUrl);
                opts.onEnd?.();
              }
            );
            if (htmlOk || gen !== speechGeneration) return;
            URL.revokeObjectURL(blobUrl);
          }
        }
      }
    }
  } catch {
    clearTimeout(timeoutId);
  } finally {
    if (activeAbortController === controller) {
      activeAbortController = null;
    }
  }

  // 4. Quiet graceful fallback to Web Speech API only if offline or unavailable
  if (gen === speechGeneration) {
    speakWithDeviceFallbackGuarded(text, opts, gen, tapTs);
  }
}

/**
 * Primary speech entry point used across every KindVoice screen.
 * Plays pre-generated static ElevenLabs MP3 clips with zero runtime API calls,
 * synthesizes & caches brand-new custom words once via `/api/audio/custom` (Eve),
 * and falls back quietly to `window.speechSynthesis` only if offline or unavailable.
 */
export function speakText(text: string, opts: SpeechOptions = {}): void {
  const clean = text.trim();
  if (!clean) {
    opts.onEnd?.();
    return;
  }

  const tapTs = nowMs();
  stopSpeaking();
  const gen = speechGeneration;
  unlockAudioContext();

  const context = opts.context ?? "aac";

  // 1. Direct DB-provided `audioPath` (static `/audio/...` or cached custom `/api/audio/custom?blob=...`)
  if (isStaticAudioPath(opts.audioPath)) {
    void playStaticPathOrFallback(opts.audioPath, clean, opts, gen, tapTs);
    return;
  }

  // 2. Direct static manifest match (`/audio/<id>.mp3`) — zero API calls
  const directPath = resolveStaticAudioPath(clean, context);
  if (directPath) {
    void playStaticPathOrFallback(directPath, clean, opts, gen, tapTs);
    return;
  }

  // 3. Composed multi-word sentence stitched seamlessly from static MP3 clips — zero API calls
  const stitchedPaths = resolveSentenceStaticAudioPaths(clean, context);
  if (stitchedPaths && stitchedPaths.length >= 2) {
    void playStitchedPathsOrFallback(stitchedPaths, clean, opts, gen, tapTs);
    return;
  }

  // 4. Brand-new custom/edited text -> pay-once Eve synthesis (`/api/audio/custom`) with quiet fallback
  void playCustomEveApiOrFallback(clean, opts, gen, tapTs);
}

/**
 * Speaks an AAC tile or diary card:
 * 1. Parent-recorded custom audio clip (`audioPathname` in private Blob) if set
 * 2. Pre-generated static Eve MP3 (`audioPath` from DB or static manifest)
 * 3. Quiet `window.speechSynthesis` fallback only if audio fails to load
 */
export async function speakTileAudio(
  audioPathname: string | null | undefined,
  fallbackText: string,
  opts: SpeechOptions = {}
): Promise<void> {
  if (audioPathname && typeof window !== "undefined") {
    const tapTs = nowMs();
    stopSpeaking();
    const gen = speechGeneration;
    unlockAudioContext();

    // If a static `/audio/...` path was passed directly, route through static player
    if (isStaticAudioPath(audioPathname)) {
      await playStaticPathOrFallback(audioPathname, fallbackText, opts, gen, tapTs);
      return;
    }

    const persona = getPersonaById(opts.voicePersona);
    const context = opts.context ?? "aac";
    const ok = await playHtmlAudioGuarded(
      `/api/media?pathname=${encodeURIComponent(audioPathname)}`,
      gen,
      {
        text: fallbackText,
        preparedText: fallbackText.trim(),
        context,
        personaId: persona.id,
        engine: "custom-audio",
        voiceId: `custom:${audioPathname}`,
        cacheStatus: "CUSTOM",
      },
      tapTs,
      1.0,
      opts.onEnd
    );
    if (ok || gen !== speechGeneration) return;
  }

  speakText(fallbackText, opts);
}

/**
 * Speaks an ordered sequence of AAC tiles from the sentence builder bar,
 * stitching each tile's static `audioPath` MP3 cleanly in Eve's voice.
 */
export function speakTileSequence(
  items: Array<{ audioPath?: string | null; spokenText: string }>,
  opts: SpeechOptions = {}
): void {
  if (items.length === 0) {
    opts.onEnd?.();
    return;
  }

  const fullText = items.map((t) => t.spokenText.trim()).filter(Boolean).join(" ");
  if (!fullText) {
    opts.onEnd?.();
    return;
  }

  // If the exact composed sentence has its own dedicated clip, play it directly
  const wholeMatch = resolveStaticAudioPath(fullText, opts.context ?? "aac");
  if (wholeMatch) {
    speakText(fullText, { ...opts, audioPath: wholeMatch });
    return;
  }

  // Otherwise resolve each tile's DB `audioPath` (or manifest lookup) for seamless stitching
  const paths: string[] = [];
  for (const item of items) {
    const p = isStaticAudioPath(item.audioPath)
      ? item.audioPath
      : resolveStaticAudioPath(item.spokenText, "aac");
    if (!p) {
      // Fall back to general sentence resolver / speechSynthesis
      speakText(fullText, opts);
      return;
    }
    paths.push(p);
  }

  if (paths.length === 1) {
    speakText(fullText, { ...opts, audioPath: paths[0] });
    return;
  }

  const tapTs = nowMs();
  stopSpeaking();
  const gen = speechGeneration;
  unlockAudioContext();
  void playStitchedPathsOrFallback(paths, fullText, opts, gen, tapTs);
}

// ── Sensory-Safe Environmental Web Audio Synth (Phase 1 Listening & Chimes) ──

let activeSynthCleanup: (() => void) | null = null;

export function stopEnvironmentalSynth(): void {
  if (activeSynthCleanup) {
    try {
      activeSynthCleanup();
    } catch {
      // Ignore already-stopped nodes
    }
    activeSynthCleanup = null;
  }
}

function scheduleEnvironmentalSynthNodes(
  ctx: AudioContext,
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
  stopEnvironmentalSynth();

  const now = ctx.currentTime + 0.015;
  const master = ctx.createGain();
  master.gain.setValueAtTime(1.0, now);
  master.connect(ctx.destination);

  const stoppables: Array<{ stop: () => void }> = [];
  activeSynthCleanup = () => {
    try {
      master.gain.setValueAtTime(0.0001, ctx.currentTime);
      master.disconnect();
    } catch {
      // Ignore
    }
    for (const node of stoppables) {
      try {
        node.stop();
      } catch {
        // Already stopped
      }
    }
  };

  if (type === "chime-success") {
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.24, now + idx * 0.11 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.45);
      osc.connect(gain).connect(master);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.5);
      stoppables.push(osc);
    });
    return;
  }

  if (type === "bell") {
    [
      { freq: 587.33, offset: 0.0 },
      { freq: 440.0, offset: 0.48 },
    ].forEach(({ freq, offset }) => {
      [
        { mult: 1, amp: 0.3, decay: 0.85 },
        { mult: 2, amp: 0.1, decay: 0.45 },
      ].forEach(({ mult, amp, decay }) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq * mult, now + offset);
        gain.gain.setValueAtTime(0.001, now + offset);
        gain.gain.linearRampToValueAtTime(amp, now + offset + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + decay);
        osc.connect(gain).connect(master);
        osc.start(now + offset);
        osc.stop(now + offset + decay + 0.05);
        stoppables.push(osc);
      });
    });
    return;
  }

  if (type === "bird") {
    [0, 0.38, 0.72].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      const base = idx === 1 ? 1650 : 1450;
      const peak = idx === 1 ? 2650 : 2350;
      osc.frequency.setValueAtTime(base, now + offset);
      osc.frequency.exponentialRampToValueAtTime(peak, now + offset + 0.11);
      osc.frequency.exponentialRampToValueAtTime(base + 220, now + offset + 0.24);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(0.28, now + offset + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.26);
      osc.connect(gain).connect(master);
      osc.start(now + offset);
      osc.stop(now + offset + 0.28);
      stoppables.push(osc);
    });
    return;
  }

  if (type === "drum") {
    [0, 0.38, 0.76].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(165, now + offset);
      osc.frequency.exponentialRampToValueAtTime(58, now + offset + 0.24);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(0.48, now + offset + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.28);
      osc.connect(gain).connect(master);
      osc.start(now + offset);
      osc.stop(now + offset + 0.3);
      stoppables.push(osc);
    });
    return;
  }

  if (type === "clock") {
    [0, 0.34, 0.68, 1.02].forEach((offset, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(i % 2 === 0 ? 1100 : 840, now + offset);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(0.32, now + offset + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.08);
      osc.connect(gain).connect(master);
      osc.start(now + offset);
      osc.stop(now + offset + 0.09);
      stoppables.push(osc);
    });
    return;
  }

  const durationSec = 1.35;
  const bufferSize = Math.max(1024, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  if (type === "waves") {
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(280, now);
    filter.frequency.linearRampToValueAtTime(680, now + 0.65);
    filter.frequency.linearRampToValueAtTime(240, now + durationSec);
  } else {
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1450, now);
    filter.Q.setValueAtTime(0.65, now);
  }

  const gain = ctx.createGain();
  const peakGain = type === "waves" ? 0.55 : 0.44;
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(peakGain, now + 0.25);
  gain.gain.linearRampToValueAtTime(peakGain * 0.85, now + 0.95);
  gain.gain.linearRampToValueAtTime(0.001, now + durationSec);

  source.connect(filter).connect(gain).connect(master);
  source.start(now);
  source.stop(now + durationSec + 0.02);
  stoppables.push(source);

  if (type === "rain") {
    [0.14, 0.34, 0.52, 0.74, 0.92, 1.08].forEach((offset, idx) => {
      const dropOsc = ctx.createOscillator();
      const dropGain = ctx.createGain();
      dropOsc.type = "sine";
      const startFreq = 1550 + (idx % 3) * 260;
      dropOsc.frequency.setValueAtTime(startFreq, now + offset);
      dropOsc.frequency.exponentialRampToValueAtTime(
        startFreq * 1.35,
        now + offset + 0.045
      );
      dropGain.gain.setValueAtTime(0.001, now + offset);
      dropGain.gain.linearRampToValueAtTime(0.14, now + offset + 0.008);
      dropGain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.055);
      dropOsc.connect(dropGain).connect(master);
      dropOsc.start(now + offset);
      dropOsc.stop(now + offset + 0.06);
      stoppables.push(dropOsc);
    });
  }
}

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
  const ctx = unlockAudioContext();
  if (!ctx) return;

  if (ctx.state === "running") {
    scheduleEnvironmentalSynthNodes(ctx, type);
    return;
  }

  try {
    const resumePromise = ctx.resume();
    if (resumePromise && typeof resumePromise.then === "function") {
      void resumePromise
        .then(() => {
          if (ctx.state === "running") {
            scheduleEnvironmentalSynthNodes(ctx, type);
          }
        })
        .catch(() => {});
    }
  } catch {
    // Ignore
  }
}
