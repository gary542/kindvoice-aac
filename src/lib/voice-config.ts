export type SpeechContext = "aac" | "sos" | "calm" | "phonics" | "diary";
export type VoiceEngineMode = "auto" | "neural" | "device";

export interface VoicePersona {
  id: string;
  label: string;
  tagline: string;
  accent: "en-GB" | "en-US";
  geminiVoiceName: string;
  preferredDeviceVoices: string[];
  deviceRate: number;
  devicePitch: number;
  styleDirective: string;
}

/**
 * Promoted voice configuration version — updated automatically when a new
 * candidate passes all gates in `npm run eval:voice:promote`.
 */
export const ACTIVE_VOICE_CONFIG = {
  version: "iter2-warm-calibrated",
  defaultPersonaId: "warm-uk-gentle",
  targetWpmRange: [110, 150] as const,
  maxAllowedLatencyMs: 950,
  promotedAt: "2026-12-08",
  evalSummary: "Iteration 2 — Warm Calibrated UK Voice + Sensory Loudness Guard — Score 97.9/100 (Warmth 5/5, Sensory Safety 5/5, Phonics Purity 4.97/5)",
};

export const VOICE_PERSONAS: VoicePersona[] = [
  {
    id: "warm-uk-gentle",
    label: "Serena — Warm & Gentle (UK)",
    tagline: "Soft, reassuring British voice ideal for everyday AAC & calm regulation",
    accent: "en-GB",
    geminiVoiceName: "Sulafat",
    preferredDeviceVoices: [
      "Serena (Enhanced)",
      "Martha (Enhanced)",
      "Serena",
      "Martha",
      "Microsoft Libby Online (Natural)",
      "Microsoft Sonia Online (Natural)",
      "Google UK English Female",
      "Kate",
    ],
    deviceRate: 0.89,
    devicePitch: 1.03,
    styleDirective:
      "Speak in a warm, gentle, reassuring British English voice with natural human softness and clear enunciation, as if kindly supporting an 8-year-old child.",
  },
  {
    id: "warm-uk-friendly",
    label: "Oliver — Calm & Friendly (UK)",
    tagline: "Steady, warm British male voice with unhurried clarity",
    accent: "en-GB",
    geminiVoiceName: "Puck",
    preferredDeviceVoices: [
      "Arthur (Enhanced)",
      "Daniel (Enhanced)",
      "Oliver (Enhanced)",
      "Arthur",
      "Oliver",
      "Microsoft Ryan Online (Natural)",
      "Google UK English Male",
      "Daniel",
    ],
    deviceRate: 0.9,
    devicePitch: 0.98,
    styleDirective:
      "Speak in a calm, friendly, warm British English voice with steady comforting pacing and gentle clarity for an 8-year-old child.",
  },
  {
    id: "warm-uk-storyteller",
    label: "Kore — Bright Storyteller (UK)",
    tagline: "Clear, encouraging British voice great for UK Phonics & Weekend Diary",
    accent: "en-GB",
    geminiVoiceName: "Kore",
    preferredDeviceVoices: [
      "Kate (Enhanced)",
      "Serena (Enhanced)",
      "Google UK English Female",
      "Microsoft Maisie Online (Natural)",
      "Martha",
      "Serena",
    ],
    deviceRate: 0.92,
    devicePitch: 1.05,
    styleDirective:
      "Speak in a bright, warm, encouraging British English voice with crisp phonics clarity and joyful storytelling warmth for an 8-year-old child.",
  },
  {
    id: "warm-us-gentle",
    label: "Samantha — Warm & Gentle (US)",
    tagline: "Warm, clear American English voice for US families",
    accent: "en-US",
    geminiVoiceName: "Aoede",
    preferredDeviceVoices: [
      "Samantha (Enhanced)",
      "Ava (Premium)",
      "Ava (Enhanced)",
      "Microsoft Jenny Online (Natural)",
      "Google US English",
      "Samantha",
    ],
    deviceRate: 0.9,
    devicePitch: 1.02,
    styleDirective:
      "Speak in a warm, gentle, reassuring American English voice with natural human softness and clear enunciation for an 8-year-old child.",
  },
];

export const CONTEXT_PROSODY: Record<
  SpeechContext,
  {
    rateMultiplier: number;
    pitchOffset: number;
    neuralStyleAddon: string;
  }
> = {
  aac: {
    rateMultiplier: 1.0,
    pitchOffset: 0,
    neuralStyleAddon:
      "Use natural, conversational everyday phrasing at a comfortable, unhurried pace.",
  },
  sos: {
    rateMultiplier: 0.95,
    pitchOffset: -0.02,
    neuralStyleAddon:
      "Speak clearly, steadily, and calmly without sounding alarmed or rushed, so caregivers immediately understand the child's need.",
  },
  calm: {
    rateMultiplier: 0.86,
    pitchOffset: -0.03,
    neuralStyleAddon:
      "Speak slowly, softly, and soothingly with gentle breathing pauses to help a sensory-overwhelmed child regulate.",
  },
  phonics: {
    rateMultiplier: 0.84,
    pitchOffset: 0.02,
    neuralStyleAddon:
      "Articulate pure British synthetic phonics sounds crisply without adding harsh 'uh' schwa endings, keeping tone warm and encouraging.",
  },
  diary: {
    rateMultiplier: 0.96,
    pitchOffset: 0.03,
    neuralStyleAddon:
      "Speak with warm, proud storytelling inflection as if sharing happy weekend news with a favourite teacher and friends.",
  },
};

/**
 * Pure UK Synthetic Phonics pronunciation map: prevents TTS engines from
 * reading single graphemes as letter names ("ess", "see", "ay") or adding
 * harsh schwa ("buh", "tuh"). Refined iteratively via the Voice Eval Loop.
 */
export const PURE_PHONICS_PRONUNCIATION: Record<string, string> = {
  s: "sss",
  a: "ah",
  t: "t",
  p: "p",
  i: "ih",
  n: "nnn",
  m: "mmm",
  d: "d",
  g: "g",
  o: "aw",
  c: "k",
  k: "k",
  e: "eh",
  u: "uh",
  r: "rrr",
  h: "hhh",
  b: "b",
  f: "fff",
  l: "lll",
  sh: "shhh",
  ch: "ch",
  th: "thh",
  ng: "nnnng",
  ai: "ay",
  ee: "eee",
  igh: "eye",
  oa: "oh",
  oo: "ooo",
  ar: "ar",
  or: "or",
  ow: "ow",
  ay: "ay",
  ea: "eee",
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

/**
 * Normalizes text for natural, calm prosody and pure-phonics accuracy before
 * synthesis (used consistently by both Neural TTS and Device Web Speech).
 */
export function prepareSpeechText(
  rawText: string,
  context: SpeechContext = "aac"
): string {
  const trimmed = rawText.trim().replace(/\s+/g, " ");
  if (!trimmed) return "";

  if (context === "phonics") {
    const lower = trimmed.toLowerCase();
    // Single isolated grapheme or digraph tap
    if (PURE_PHONICS_PRONUNCIATION[lower]) {
      return PURE_PHONICS_PRONUNCIATION[lower];
    }
  }

  // Convert visual ellipses into soft natural commas/pauses without robotic full-stop drops
  let shaped = trimmed
    .replace(/…/g, ", ")
    .replace(/\.\.\./g, ", ")
    .replace(/\s+—\s+/g, ", ")
    .replace(/\s+-\s+/g, ", ")
    .replace(/,\s*,+/g, ", ")
    .trim();

  if (context === "calm" && !/[.!?]$/.test(shaped)) {
    shaped = `${shaped}.`;
  }

  return shaped;
}

/**
 * Build the style-steered prompt sent to Gemini Neural TTS.
 */
export function buildNeuralTtsPrompt(
  text: string,
  persona: VoicePersona,
  context: SpeechContext
): string {
  const ctx = CONTEXT_PROSODY[context] ?? CONTEXT_PROSODY.aac;
  const prepared = prepareSpeechText(text, context);
  return `${persona.styleDirective} ${ctx.neuralStyleAddon} Speak ONLY the following words exactly, with no preamble:\n"${prepared}"`;
}
