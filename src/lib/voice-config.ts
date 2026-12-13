export type SpeechContext = "aac" | "sos" | "calm" | "phonics" | "diary";
export type VoiceEngineMode = "static" | "device" | "auto";

export interface VoicePersona {
  id: string;
  label: string;
  tagline: string;
  accent: "en-GB" | "en-US";
  gender: "female" | "male";
  elevenLabsVoiceId: string;
  preferredDeviceVoices: string[];
  deviceRate: number;
  devicePitch: number;
}

export const ACTIVE_VOICE_CONFIG = {
  version: "eve-static-mp3-v1",
  defaultPersonaId: "eve-static-calm",
  voiceName: "Eve",
  voiceId: "BZgkqPqms7Kj9ulSkVzn",
  modelId: "eleven_multilingual_v2",
};

/**
 * High-frequency core AAC words pre-warmed at workspace startup so tapped tiles
 * and composed sentences play instantaneously (< 5 ms) completely offline.
 */
export const CORE_STITCH_VOCABULARY: readonly string[] = [
  "I",
  "you",
  "want",
  "need",
  "more",
  "water",
  "help",
  "please",
  "stop",
  "go",
  "yes",
  "no",
  "eat",
  "drink",
  "play",
  "toilet",
  "break",
  "quiet",
  "tired",
  "happy",
  "hurt",
  "thank you",
  "all done",
  "my",
  "a",
];

export const VOICE_PERSONAS: VoicePersona[] = [
  {
    id: "eve-static-calm",
    label: "Eve — Calm & Clear (Offline Studio Voice)",
    tagline:
      "Pre-generated studio ElevenLabs MP3 clips stored locally for instant, zero-API offline AAC speech across every screen",
    accent: "en-US",
    gender: "female",
    elevenLabsVoiceId: "BZgkqPqms7Kj9ulSkVzn",
    preferredDeviceVoices: [
      "Samantha (Enhanced)",
      "Samantha (English (US))",
      "Samantha",
      "Ava (Premium)",
      "Ava (Enhanced)",
      "Zoe (Premium)",
      "Microsoft Jenny Online (Natural)",
      "Google US English",
    ],
    deviceRate: 0.9,
    devicePitch: 1.02,
  },
];

export const CONTEXT_PROSODY: Record<
  SpeechContext,
  {
    rateMultiplier: number;
    pitchOffset: number;
  }
> = {
  aac: { rateMultiplier: 1.0, pitchOffset: 0 },
  sos: { rateMultiplier: 0.98, pitchOffset: 0 },
  calm: { rateMultiplier: 0.94, pitchOffset: 0 },
  phonics: { rateMultiplier: 0.92, pitchOffset: 0 },
  diary: { rateMultiplier: 0.98, pitchOffset: 0 },
};

/**
 * Clean UK Phonics pronunciation map for Elkonin Sound Boxes & Symbol Keyboard keys.
 */
export const PURE_PHONICS_PRONUNCIATION: Record<string, string> = {
  s: "s",
  a: "a",
  t: "t",
  p: "p",
  i: "i",
  n: "n",
  m: "m",
  d: "d",
  g: "g",
  o: "o",
  c: "c",
  k: "k",
  e: "e",
  u: "u",
  r: "r",
  h: "h",
  b: "b",
  f: "f",
  l: "l",
  sh: "shhh",
  ch: "ch",
  th: "th",
  ng: "ng",
  ai: "ay",
  ee: "ee",
  igh: "eye",
  oa: "oh",
  oo: "oo",
  ar: "ar",
  or: "or",
  ow: "ow",
  ay: "ay",
  ea: "ee",
  ou: "ow",
  ie: "eye",
  ck: "k",
};

export function getPersonaById(id?: string | null): VoicePersona {
  return (
    VOICE_PERSONAS.find((p) => p.id === id) ??
    VOICE_PERSONAS.find((p) => p.id === ACTIVE_VOICE_CONFIG.defaultPersonaId) ??
    VOICE_PERSONAS[0]
  );
}

export function resolveEffectiveLocale(
  personaId?: string | null,
  locale?: string | null,
  voiceName?: string | null
): "en-GB" | "en-US" {
  if (voiceName && voiceName.trim()) {
    return locale === "en-US" ? "en-US" : "en-GB";
  }
  const persona = getPersonaById(personaId);
  return persona.accent;
}

export function isPurePhonicsGrapheme(rawText: string): boolean {
  const trimmed = rawText.trim().replace(/\s+/g, " ");
  if (!trimmed || trimmed.includes(" ")) return false;
  return Boolean(PURE_PHONICS_PRONUNCIATION[trimmed.toLowerCase()]);
}

export function resolveTtsCacheContext(
  context: SpeechContext = "aac",
  rawText?: string
): "aac" | "phonics" {
  if (context === "phonics") {
    if (rawText === undefined || isPurePhonicsGrapheme(rawText)) {
      return "phonics";
    }
    return "aac";
  }
  return "aac";
}

export function buildSpeechCacheKey(
  rawText: string,
  personaId?: string | null,
  context: SpeechContext = "aac",
  locale?: string | null
): string {
  const persona = getPersonaById(personaId);
  const effectiveLocale =
    persona.accent ?? (locale === "en-US" ? "en-US" : "en-GB");
  const canonicalContext = resolveTtsCacheContext(context, rawText);
  const prepared = prepareSpeechText(rawText, context);
  return `${ACTIVE_VOICE_CONFIG.version}|${persona.id}|${canonicalContext}|${effectiveLocale}|${prepared.toLowerCase()}`;
}

export interface ChildVoiceProfile {
  voiceLocale?: string | null;
  voiceName?: string | null;
  voiceEngine?: string | null;
  voicePersona?: string | null;
  voiceRate?: number | null;
  voicePitch?: number | null;
}

export function buildChildSpeechOptions(
  child: ChildVoiceProfile,
  context: SpeechContext = "aac"
): {
  locale: "en-GB" | "en-US";
  voiceName: string | null;
  voiceEngine: VoiceEngineMode;
  voicePersona: string;
  context: SpeechContext;
  rate: number;
  pitch: number;
} {
  const persona = getPersonaById(ACTIVE_VOICE_CONFIG.defaultPersonaId);
  return {
    locale: persona.accent,
    voiceName: null,
    voiceEngine: "static",
    voicePersona: persona.id,
    context,
    rate:
      typeof child.voiceRate === "number" && Number.isFinite(child.voiceRate)
        ? child.voiceRate
        : persona.deviceRate,
    pitch:
      typeof child.voicePitch === "number" && Number.isFinite(child.voicePitch)
        ? child.voicePitch
        : persona.devicePitch,
  };
}

const PRESERVE_ACRONYMS = new Set([
  "SOS",
  "AAC",
  "UK",
  "US",
  "NHS",
  "SLT",
  "PECS",
  "LAMP",
  "TV",
]);

/**
 * Normalizes fallback text for clean Web Speech API pronunciation when a static
 * clip is unavailable (e.g. parent-typed freeform text). Strictly idempotent.
 */
export function prepareSpeechText(
  rawText: string,
  context: SpeechContext = "aac"
): string {
  const trimmed = rawText.trim().replace(/\s+/g, " ");
  if (!trimmed) return "";

  if (context === "phonics" && isPurePhonicsGrapheme(trimmed)) {
    return PURE_PHONICS_PRONUNCIATION[trimmed.toLowerCase()];
  }

  let shaped = trimmed
    .replace(/…/g, ", ")
    .replace(/\.\.\./g, ", ")
    .replace(/\s+—\s+/g, ", ")
    .replace(/\s+-\s+/g, ", ")
    .replace(/\s+,/g, ",")
    .replace(/,\s*,+/g, ", ")
    .replace(/\s+/g, " ")
    .trim();

  if (!shaped) return "";

  if (/^[A-Za-z]$/.test(shaped)) {
    if (shaped === "I" || shaped === "i") {
      return "I.";
    }
    return shaped.toLowerCase();
  }

  shaped = shaped.replace(/\b[A-Z]{2,}(?:['\u2019][A-Z]+)?\b/g, (word) => {
    if (PRESERVE_ACRONYMS.has(word)) return word;
    return word.toLowerCase();
  });

  shaped = shaped
    .replace(/(^|[\s"'(\[])i(?=[\s.,!?;:"')\]-]|$)/g, "$1I")
    .replace(
      /(^|[\s"'(\[])i(['\u2019](?:m|ve|ll|d))(?=[\s.,!?;:"')\]-]|$)/gi,
      (_, pre: string, suf: string) => `${pre}I${suf.toLowerCase()}`
    );

  return shaped;
}
