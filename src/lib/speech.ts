export interface SpeechOptions {
  locale?: string;
  voiceName?: string | null;
  rate?: number;
  pitch?: number;
  onEnd?: () => void;
}

let cachedVoices: SpeechSynthesisVoice[] = [];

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

export function pickBestVoice(
  locale = "en-GB",
  preferredName?: string | null
): SpeechSynthesisVoice | null {
  const voices = getAvailableVoices();
  if (!voices.length) return null;

  if (preferredName) {
    const exact = voices.find((v) => v.name === preferredName);
    if (exact) return exact;
  }

  const normalized = locale.toLowerCase();
  const localeMatches = voices.filter((v) =>
    v.lang.toLowerCase().startsWith(normalized)
  );

  // Prefer natural/enhanced UK or US voices (e.g. Daniel, Serena, Martha, Samantha, Google UK English)
  const preferredKeywords = [
    "natural",
    "enhanced",
    "google uk",
    "serena",
    "martha",
    "daniel",
    "kate",
    "samantha",
    "karen",
  ];
  for (const kw of preferredKeywords) {
    const found = localeMatches.find((v) => v.name.toLowerCase().includes(kw));
    if (found) return found;
  }

  if (localeMatches.length > 0) return localeMatches[0];
  const anyEnglish = voices.find((v) => v.lang.toLowerCase().startsWith("en"));
  return anyEnglish ?? voices[0] ?? null;
}

export function speakText(text: string, opts: SpeechOptions = {}): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const clean = text.trim();
  if (!clean) return;

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(clean);
  const locale = opts.locale ?? "en-GB";
  utterance.lang = locale;
  utterance.rate = opts.rate ?? 0.92;
  utterance.pitch = opts.pitch ?? 1.04;

  const voice = pickBestVoice(locale, opts.voiceName);
  if (voice) {
    utterance.voice = voice;
  }
  if (opts.onEnd) {
    utterance.onend = opts.onEnd;
    utterance.onerror = opts.onEnd;
  }
  window.speechSynthesis.speak(utterance);
}

/**
 * Play a custom parent-recorded audio clip from private Blob API,
 * gracefully falling back to Web Speech TTS if playback fails or none exists.
 */
export async function speakTileAudio(
  audioPathname: string | null | undefined,
  fallbackText: string,
  opts: SpeechOptions = {}
): Promise<void> {
  if (audioPathname && typeof window !== "undefined") {
    try {
      const audio = new Audio(
        `/api/media?pathname=${encodeURIComponent(audioPathname)}`
      );
      await audio.play();
      return;
    } catch {
      // Fallback seamlessly to TTS
    }
  }
  speakText(fallbackText, opts);
}

/**
 * Gentle sensory-safe Web Audio API sounds for Phase 1 environmental listening
 * and soft positive reinforcement (never harsh buzzers!).
 */
export function playEnvironmentalSynth(
  type: "rain" | "bird" | "bell" | "drum" | "cat" | "train" | "waves" | "clock" | "chime-success"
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

  // Filtered pink/white noise for gentle rain or sea waves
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
