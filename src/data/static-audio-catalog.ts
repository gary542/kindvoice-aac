import {
  DEFAULT_AAC_TILES,
  DEFAULT_SCHEDULES,
  SMART_PREDICTIONS,
} from "@/data/aac-defaults";
import {
  PHASE_1_SOUNDS,
  PHONICS_ITEMS,
  PHONICS_WORDS,
} from "@/data/phonics-uk";
import {
  CORE_STITCH_VOCABULARY,
  prepareSpeechText,
  type SpeechContext,
} from "@/lib/voice-config";

export type StaticAudioCategory =
  | "tile"
  | "core_word"
  | "phonics_syllable"
  | "phonics_card"
  | "phonics_word"
  | "phonics_game"
  | "phase1_hint"
  | "sos"
  | "calm"
  | "pain"
  | "routine"
  | "landing"
  | "diary";

export interface StaticAudioSpec {
  /** Human-readable, URL-safe ID used for `/public/audio/<id>.mp3` and `--force <id>` */
  id: string;
  category: StaticAudioCategory;
  /** Canonical lookup context: `"phonics"` for isolated sounds/letters, `"aac"` for everything else */
  context: "aac" | "phonics";
  /** Canonical lookup key (`${context}:${normalizedText}`) stored in `static_audio_clip.lookup_key` */
  lookupKey: string;
  /** Additional lookup keys that resolve to this exact same MP3 clip (zero duplicate charges) */
  aliases: string[];
  /** Human-readable display text as shown in the UI / DB */
  displayText: string;
  /** Exact phonetic text sent to ElevenLabs (with punctuation/abbreviation overrides) */
  ttsText: string;
  /** True when `ttsText` differs meaningfully from `displayText` (stored as `spoken_text_override`) */
  hasOverride: boolean;
  /** Relative public path `/audio/<id>.mp3` */
  audioPath: string;
  /** Optional model override (e.g. `eleven_v4` with `languageCode: "en"` for pure English phonics) */
  modelOverride?: "eleven_v4";
  /** Optional text normalization control (`"off"` keeps `ssss`/`ffff` as pure hiss/breath) */
  applyTextNormalization?: "auto" | "on" | "off";
}

export const ELEVENLABS_VOICE_NAME = "Eve";
export const ELEVENLABS_VOICE_ID = "BZgkqPqms7Kj9ulSkVzn";
export const ELEVENLABS_MODEL_ID = "eleven_multilingual_v2";
export const ELEVENLABS_OUTPUT_FORMAT = "mp3_44100_64" as const;
export const ELEVENLABS_VOICE_SETTINGS = {
  stability: 0.8,
  similarityBoost: 0.75,
  style: 0.0,
  useSpeakerBoost: true,
} as const;

/**
 * Pure phonetic/spoken overrides for isolated letters, digraphs, trigraphs, and blends
 * so ElevenLabs never reads "st" as "Saint", "dr" as "Doctor", or spells digraphs as acronyms.
 */
export const PHONICS_SYLLABLE_TTS_OVERRIDES: Record<string, string> = {
  // Single letters (clear, crisp lowercase phonetic cues)
  a: "ah.",
  b: "buh.",
  c: "kuh.",
  d: "duh.",
  e: "eh.",
  f: "fff.",
  g: "guh.",
  h: "huh.",
  i: "ih.",
  j: "juh.",
  k: "kuh.",
  l: "lll.",
  m: "mmm.",
  n: "nnn.",
  o: "oh.",
  p: "puh.",
  q: "kwuh.",
  r: "rrr.",
  s: "sss.",
  t: "tuh.",
  u: "uh.",
  v: "vvv.",
  w: "wuh.",
  x: "ks.",
  y: "yuh.",
  z: "zzz.",
  // Digraphs & trigraphs (Phase 3 & 5)
  sh: "shhh.",
  ch: "chuh.",
  th: "thhh.",
  ng: "nng.",
  ai: "ay.",
  ee: "ee.",
  igh: "eye.",
  oa: "oh.",
  oo: "ooh.",
  ar: "ahh.",
  or: "orr.",
  ow: "ouw.",
  ay: "ay.",
  ea: "ee.",
  ou: "ouw.",
  ie: "eye.",
  ck: "kuh.",
  "a-e": "ay.",
  "o-e": "oh.",
  "i-e": "eye.",
  "u-e": "ooh.",
  // Phase 4 blends (prevents "st" -> "Saint", "dr" -> "Doctor", etc.)
  st: "sst.",
  pl: "pluh.",
  fr: "fruh.",
  tr: "truh.",
  sw: "swuh.",
  sn: "snn.",
  dr: "druh.",
  cl: "kluh.",
};

/**
 * Inline phonetic lead-in cue for Phonics cards ("s for sun", "dr as in drink", etc.)
 */
export const PHONICS_INLINE_CUE: Record<string, string> = {
  s: "sss",
  a: "ah",
  t: "tuh",
  p: "puh",
  i: "ih",
  n: "nnn",
  m: "mmm",
  d: "duh",
  g: "guh",
  o: "oh",
  c: "kuh",
  k: "kuh",
  e: "eh",
  u: "uh",
  r: "rrr",
  h: "huh",
  b: "buh",
  f: "fff",
  l: "lll",
  j: "juh",
  q: "kwuh",
  v: "vvv",
  w: "wuh",
  x: "ks",
  y: "yuh",
  z: "zzz",
  ch: "chuh",
  sh: "shhh",
  th: "thhh",
  ng: "nng",
  ai: "ay",
  ee: "ee",
  igh: "eye",
  oa: "oh",
  oo: "ooh",
  ar: "ahh",
  or: "orr",
  ow: "ouw",
  st: "sst",
  pl: "pluh",
  fr: "fruh",
  tr: "truh",
  sw: "swuh",
  sn: "snn",
  dr: "druh",
  cl: "kluh",
  ay: "ay",
  ea: "ee",
  ou: "ouw",
  ie: "eye",
  "a-e": "ay",
  "o-e": "oh",
  "i-e": "eye",
  "u-e": "ooh",
  ck: "kuh",
};

/**
 * Explicit exact-string overrides for specific phonics card IDs (verified by ear with Eve + eleven_v4 English lock).
 */
export const PHONICS_CARD_EXACT_TTS_OVERRIDES: Record<
  string,
  {
    text: string;
    modelOverride?: "eleven_v4";
    applyTextNormalization?: "auto" | "on" | "off";
  }
> = {
  "p2:s": {
    text: "ssss, for sun",
    modelOverride: "eleven_v4",
    applyTextNormalization: "off",
  },
  "p2:t": {
    text: "tuh for tree",
    modelOverride: "eleven_v4",
  },
  "p2:f": {
    text: "ffff, for fish",
    modelOverride: "eleven_v4",
    applyTextNormalization: "off",
  },
  "p2:i": {
    text: "ih for in",
    modelOverride: "eleven_v4",
  },
  "p2:k": {
    text: "kuh for key",
    modelOverride: "eleven_v4",
  },
  "p2:u": {
    text: "uh for up",
    modelOverride: "eleven_v4",
  },
  // Phase 4 blends (verified by ear with Eve + eleven_v4 English lock)
  "p4:st": {
    text: "ssst, as in stop",
    modelOverride: "eleven_v4",
    applyTextNormalization: "off",
  },
  "p4:sn": {
    text: "snuh, as in snack",
    modelOverride: "eleven_v4",
  },
  "p4:fr": {
    text: "fruh, as in frog",
    modelOverride: "eleven_v4",
  },
  "p4:tr": {
    text: "truh, as in tree",
    modelOverride: "eleven_v4",
  },
  "p4:cl": {
    text: "cluh, as in clap",
    modelOverride: "eleven_v4",
  },
};

/**
 * Exact AAC phrase overrides for abbreviations, symbols, or pacing.
 */
export const EXACT_PHRASE_TTS_OVERRIDES: Record<string, string> = {
  "watch tv": "Watch T. V.",
  tv: "T. V.",
  i: "I.",
  "please wait — no questions until i feel calmer":
    "Please wait, no questions until I feel calmer.",
  "first: phonics & reading. then: tablet time.":
    "First, Phonics and Reading. Then, Tablet Time.",
  "phonics & reading": "Phonics and Reading.",
  "phonics & reading is all finished!": "Phonics and Reading is all finished!",
  "wake up & stretch": "Wake up and stretch.",
  "wake up & stretch is all finished!": "Wake up and stretch is all finished!",
  "shoes & coat for school": "Shoes and coat for school.",
  "shoes & coat for school is all finished!":
    "Shoes and coat for school is all finished!",
  "lights dim & sleep": "Lights dim and sleep.",
  "lights dim & sleep is all finished!": "Lights dim and sleep is all finished!",
};

export function sanitizeAudioId(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/['\u2018\u2019]/g, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
}

/**
 * Deterministic lookup normalization shared by the generator script, DB table,
 * and client-side audio player so every screen resolves the exact static MP3.
 */
export function normalizeAudioLookupKey(
  rawText: string,
  context: SpeechContext | "aac" | "phonics" = "aac"
): string {
  const trimmed = rawText
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/…/g, "...")
    .replace(/\s+/g, " ")
    .trim();

  if (!trimmed) return "";

  const isIsolatedPhonics =
    context === "phonics" &&
    !trimmed.includes(" ") &&
    Boolean(PHONICS_SYLLABLE_TTS_OVERRIDES[trimmed.toLowerCase()]);

  if (isIsolatedPhonics) {
    return `phonics:${trimmed.toLowerCase()}`;
  }

  const normalized = trimmed
    .replace(/\s+—\s+/g, ", ")
    .replace(/\s+-\s+/g, ", ")
    .replace(/\.\.\./g, ", ")
    .replace(/\s*&+\s*/g, " and ")
    .replace(/\s+,/g, ",")
    .replace(/,\s*,+/g, ", ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!?]+$/, "")
    .trim()
    .toLowerCase();

  return `aac:${normalized}`;
}

/**
 * Computes calm, predictable TTS input text with phonetic/abbreviation overrides
 * and a trailing full stop on bare single words to avoid rising inflection.
 */
export function buildCalmTtsText(
  displayText: string,
  context: "aac" | "phonics" = "aac",
  explicitOverride?: string
): string {
  if (explicitOverride && explicitOverride.trim()) {
    return explicitOverride.trim();
  }

  const trimmed = displayText.trim().replace(/\s+/g, " ");
  const lower = trimmed.toLowerCase();

  if (context === "phonics" && PHONICS_SYLLABLE_TTS_OVERRIDES[lower]) {
    return PHONICS_SYLLABLE_TTS_OVERRIDES[lower];
  }

  if (EXACT_PHRASE_TTS_OVERRIDES[lower]) {
    return EXACT_PHRASE_TTS_OVERRIDES[lower];
  }

  let shaped = trimmed
    .replace(/…/g, ", ")
    .replace(/\.\.\./g, ", ")
    .replace(/\s+—\s+/g, ", ")
    .replace(/\s+–\s+/g, ", ")
    .replace(/\s*&\s*/g, " and ")
    .replace(/\bTV\b/g, "T. V.")
    .replace(/\.\.+/g, ".")
    .replace(/\s+,/g, ",")
    .replace(/,\s*,+/g, ", ")
    .replace(/\s+/g, " ")
    .trim();

  // Capitalize first letter for steady declarative prosody
  if (/^[a-z]/.test(shaped)) {
    shaped = shaped.charAt(0).toUpperCase() + shaped.slice(1);
  }

  // Add a calm trailing full stop if there is no terminal punctuation
  if (!/[.!?]$/.test(shaped)) {
    shaped = `${shaped}.`;
  }

  return shaped;
}

const SOS_PHRASES: Array<{ id: string; text: string }> = [
  { id: "sos-header-help", text: "I need help please." },
  { id: "sos-help-now", text: "I need help right now please." },
  { id: "sos-too-loud", text: "It is too loud. I need my ear defenders." },
  { id: "sos-quiet-break", text: "I feel overwhelmed. I need a quiet break." },
  {
    id: "sos-something-hurts",
    text: "Something hurts on my body. Please help me.",
  },
  { id: "sos-toilet-now", text: "I need to go to the toilet right now." },
  { id: "sos-calm-space", text: "Please stop and give me some calm space." },
];

const CALM_PHRASES: Array<{ id: string; text: string }> = [
  { id: "calm-breathe-in", text: "Breathe in slowly" },
  { id: "calm-breathe-out", text: "Breathe out gently" },
  {
    id: "calm-zone-blue",
    text: "I am in the Blue Zone. I feel tired, sad, or need gentle comfort.",
  },
  { id: "calm-blue-rest", text: "I need to rest in a cosy spot" },
  { id: "calm-blue-water", text: "Can I have a drink of water please?" },
  { id: "calm-blue-hug", text: "I would like a gentle hug" },
  {
    id: "calm-zone-green",
    text: "I am in the Green Zone. I feel calm, happy, and ready.",
  },
  { id: "calm-green-ready", text: "I feel good and ready to carry on" },
  { id: "calm-green-play", text: "I am ready to play or read" },
  { id: "calm-green-happy", text: "I am feeling happy right now" },
  {
    id: "calm-zone-yellow",
    text: "I am in the Yellow Zone. Things feel tricky or too loud. I need help to calm down.",
  },
  { id: "calm-yellow-ears", text: "I need my ear defenders please" },
  { id: "calm-yellow-breaths", text: "Let's do five slow breaths together" },
  { id: "calm-yellow-break", text: "I need a quiet break for five minutes" },
  {
    id: "calm-zone-red",
    text: "I am in the Red Zone. I feel overwhelmed. Please stay calm, lower voices, and give me safe space.",
  },
  {
    id: "calm-red-space",
    text: "Please take me to a quiet safe space right now",
  },
  {
    id: "calm-red-voices",
    text: "Please use quiet voices and dim the lights",
  },
  {
    id: "calm-red-no-questions",
    text: "Please wait — no questions until I feel calmer",
  },
  // Sensory comforts
  { id: "calm-sensory-quiet", text: "I want to go to the quiet corner" },
  {
    id: "calm-sensory-cold-water",
    text: "Can I have a cold drink of water please?",
  },
  {
    id: "calm-sensory-lights",
    text: "The lights are too bright. Please dim the lights.",
  },
  {
    id: "calm-sensory-hug",
    text: "I would like a firm hug or weighted blanket",
  },
  {
    id: "calm-sensory-clothes",
    text: "My clothes or label feel itchy and uncomfortable",
  },
];

const BODY_PAIN_PARTS: Array<{ id: string; text: string }> = [
  { id: "head", text: "My head hurts" },
  { id: "ears", text: "My ears hurt. It is too loud." },
  { id: "teeth", text: "My mouth or teeth hurt" },
  { id: "throat", text: "My throat hurts" },
  { id: "chest", text: "My chest feels tight or hurts" },
  { id: "tummy", text: "My tummy hurts" },
  { id: "left-arm", text: "My arm or hand hurts" },
  { id: "right-arm", text: "My other arm or hand hurts" },
  { id: "legs", text: "My legs hurt" },
  { id: "feet", text: "My feet hurt or my shoes feel tight" },
];

const LANDING_AND_UI_EXTRAS: Array<{ id: string; text: string }> = [
  { id: "landing-ear-defenders", text: "my ear defenders" },
  { id: "landing-quiet-break", text: "a quiet break" },
  { id: "landing-want-break", text: "I want a quiet break" },
  { id: "landing-want-water", text: "I want water please" },
  { id: "landing-want-help", text: "I want help please" },
  {
    id: "parent-voice-preview",
    text: "Hello! This is my KindVoice board.",
  },
];

const DIARY_PHRASES: Array<{ id: string; text: string }> = [
  {
    id: "diary-starter-story",
    text: "My Weekend Adventures. At the weekend we spent cosy time together and did my favourite things. Mum and Dad can add our real weekend photos here so I can show my teacher on Monday!",
  },
  { id: "diary-feeling-happy", text: "I felt happy!" },
  { id: "diary-feeling-excited", text: "I felt really excited!" },
  { id: "diary-feeling-calm", text: "I felt calm and cosy." },
  { id: "diary-feeling-proud", text: "I felt proud of myself!" },
  { id: "diary-feeling-tired", text: "I felt a bit tired afterwards." },
  {
    id: "diary-feeling-tricky",
    text: "It felt a bit tricky, and I was brave.",
  },
  {
    id: "diary-react-loved-starter",
    text: "I loved My Weekend Adventures! It was great!",
  },
  {
    id: "diary-react-again-starter",
    text: "Can we do My Weekend Adventures again soon please?",
  },
  {
    id: "diary-react-look-starter",
    text: "Look at my photo from My Weekend Adventures! I felt happy!",
  },
];

const WAITING_IDEAS: Array<{ id: string; text: string }> = [
  { id: "routine-wait-toy", text: "Squeeze a sensory toy" },
  { id: "routine-wait-book", text: "Look at a picture book" },
  { id: "routine-wait-count", text: "Count slowly to 10" },
  { id: "routine-wait-music", text: "Listen to calm music" },
];

/**
 * Builds the complete, deduplicated catalog of EVERY spoken letter, syllable,
 * digraph, blend, word, abbreviation, and sentence across KindVoice.
 */
export function buildStaticAudioCatalog(): StaticAudioSpec[] {
  const byLookupKey = new Map<string, StaticAudioSpec>();
  const usedIds = new Set<string>();

  function register(params: {
    preferredId: string;
    category: StaticAudioCategory;
    context: "aac" | "phonics";
    displayText: string;
    explicitTtsOverride?: string;
    extraAliases?: string[];
    modelOverride?: "eleven_v4";
    applyTextNormalization?: "auto" | "on" | "off";
  }): StaticAudioSpec {
    const lookupKey = normalizeAudioLookupKey(params.displayText, params.context);
    const existing = byLookupKey.get(lookupKey);
    if (existing) {
      for (const alias of params.extraAliases ?? []) {
        const normAlias = normalizeAudioLookupKey(alias, params.context);
        if (normAlias && normAlias !== existing.lookupKey && !existing.aliases.includes(normAlias)) {
          existing.aliases.push(normAlias);
        }
      }
      return existing;
    }

    let id = sanitizeAudioId(params.preferredId);
    if (!id) id = `clip-${usedIds.size + 1}`;
    let suffix = 2;
    const baseId = id;
    while (usedIds.has(id)) {
      id = `${baseId}-${suffix++}`;
    }
    usedIds.add(id);

    const ttsText = buildCalmTtsText(
      params.displayText,
      params.context,
      params.explicitTtsOverride
    );
    const hasOverride =
      ttsText.toLowerCase().replace(/[.!?]+$/, "") !==
      params.displayText.trim().toLowerCase().replace(/[.!?]+$/, "");

    const aliases: string[] = [];
    for (const rawAlias of params.extraAliases ?? []) {
      const norm = normalizeAudioLookupKey(rawAlias, params.context);
      if (norm && norm !== lookupKey && !aliases.includes(norm)) {
        aliases.push(norm);
      }
    }

    const spec: StaticAudioSpec = {
      id,
      category: params.category,
      context: params.context,
      lookupKey,
      aliases,
      displayText: params.displayText.trim(),
      ttsText,
      hasOverride,
      audioPath: `/audio/${id}.mp3`,
      modelOverride: params.modelOverride,
      applyTextNormalization: params.applyTextNormalization,
    };
    byLookupKey.set(lookupKey, spec);
    return spec;
  }

  // 1. All 96 Default AAC Tiles (mapped 1:1 to `aac_tile` DB rows)
  for (const tile of DEFAULT_AAC_TILES) {
    register({
      preferredId: `tile-${tile.boardKey}-${tile.label}`,
      category: "tile",
      context: "aac",
      displayText: tile.spokenText,
      extraAliases:
        tile.label.toLowerCase() !== tile.spokenText.toLowerCase()
          ? []
          : [tile.label],
    });
  }

  // 2. Core stitch & prediction words (ensures composed multi-word TalkBoard sentences stitch seamlessly!)
  const extraWords = new Set<string>([
    ...CORE_STITCH_VOCABULARY,
    ...Object.keys(SMART_PREDICTIONS),
    ...Object.values(SMART_PREDICTIONS).flat(),
  ]);
  for (const word of extraWords) {
    register({
      preferredId: `word-${word}`,
      category: "core_word",
      context: "aac",
      displayText: word,
    });
  }

  // 3. Isolated letters (a-z), digraphs, trigraphs & Phase 4/5 blends (phonics context)
  for (const [sym, phonetic] of Object.entries(PHONICS_SYLLABLE_TTS_OVERRIDES)) {
    register({
      preferredId: `phonics-sym-${sym}`,
      category: "phonics_syllable",
      context: "phonics",
      displayText: sym,
      explicitTtsOverride: phonetic,
    });
  }

  // 4. All 47 UK Phonics Soundboard Cards ("s for sun", "sh as in ship", "dr as in drink", ...)
  for (const item of PHONICS_ITEMS) {
    const cue = PHONICS_INLINE_CUE[item.grapheme.toLowerCase()] ?? item.pureSoundPrompt;
    const isPhase2 = item.phase === 2;
    const exactCardOverride = PHONICS_CARD_EXACT_TTS_OVERRIDES[item.key];
    const cardTts =
      exactCardOverride?.text ??
      (isPhase2
        ? `${cue}, for ${item.exampleWord}.`
        : `${cue}, as in ${item.exampleWord}.`);

    register({
      preferredId: `phonics-card-${item.key}`,
      category: "phonics_card",
      context: "aac",
      displayText: item.spokenPrompt,
      explicitTtsOverride: cardTts,
      extraAliases: [item.mnemonic],
      modelOverride: exactCardOverride?.modelOverride,
      applyTextNormalization: exactCardOverride?.applyTextNormalization,
    });

    // Listen & Match "Find ..." prompt
    register({
      preferredId: `phonics-find-${item.key}`,
      category: "phonics_game",
      context: "aac",
      displayText: `Find ${item.spokenPrompt}`,
      explicitTtsOverride: exactCardOverride
        ? `Find ${exactCardOverride.text}`
        : isPhase2
        ? `Find ${cue}, for ${item.exampleWord}.`
        : `Find ${cue}, as in ${item.exampleWord}.`,
      modelOverride: exactCardOverride?.modelOverride,
      applyTextNormalization: exactCardOverride?.applyTextNormalization,
    });

    // Listen & Match celebration "Well done! That is ..."
    register({
      preferredId: `phonics-match-${item.key}`,
      category: "phonics_game",
      context: "aac",
      displayText: `Well done! That is ${item.grapheme}.`,
      explicitTtsOverride: `Well done! That is ${cue}.`,
    });
  }

  // 5. Phase 1 Environmental listening hints & match celebrations
  for (const sound of PHASE_1_SOUNDS) {
    register({
      preferredId: `phase1-${sound.key}`,
      category: "phase1_hint",
      context: "aac",
      displayText: sound.spokenHint,
    });
    register({
      preferredId: `phase1-match-${sound.key}`,
      category: "phonics_game",
      context: "aac",
      displayText: `Well done! That is ${sound.label}.`,
    });
  }

  // 6. All 26 Elkonin Phonics Words + Blend celebrations + Next-sound guidance
  const seenChunks = new Set<string>();
  for (const w of PHONICS_WORDS) {
    register({
      preferredId: `phonics-word-${w.word}`,
      category: "phonics_word",
      context: "aac",
      displayText: w.word,
    });

    const rawPreparedParts = w.chunks
      .map((c) => prepareSpeechText(c, "phonics"))
      .join(", ");
    const phoneticParts = w.chunks
      .map((c) => PHONICS_INLINE_CUE[c.toLowerCase()] ?? c)
      .join(", ");

    register({
      preferredId: `phonics-blend-${w.word}`,
      category: "phonics_game",
      context: "aac",
      displayText: `${rawPreparedParts}. ${w.word}! Well done!`,
      explicitTtsOverride: `${phoneticParts}. ${w.word}! Well done!`,
    });

    for (const chunk of w.chunks) {
      const lowerChunk = chunk.toLowerCase();
      if (seenChunks.has(lowerChunk)) continue;
      seenChunks.add(lowerChunk);
      const rawExpected = prepareSpeechText(chunk, "phonics");
      const cueExpected = PHONICS_INLINE_CUE[lowerChunk] ?? rawExpected;
      register({
        preferredId: `phonics-next-${lowerChunk}`,
        category: "phonics_game",
        context: "aac",
        displayText: `Listen carefully, the next sound is ${rawExpected}`,
        explicitTtsOverride: `Listen carefully, the next sound is ${cueExpected}.`,
      });
    }
  }

  // 7. SOS Emergency Phrases
  for (const item of SOS_PHRASES) {
    register({
      preferredId: item.id,
      category: "sos",
      context: "aac",
      displayText: item.text,
    });
  }

  // 8. Calm Zones, Breathing & Sensory Comforts
  for (const item of CALM_PHRASES) {
    register({
      preferredId: item.id,
      category: "calm",
      context: "aac",
      displayText: item.text,
    });
  }

  // 9. Body / Pain Map (mild + a lot)
  for (const part of BODY_PAIN_PARTS) {
    const cleanBase = part.text.replace(/\.+$/, "");
    register({
      preferredId: `pain-${part.id}-mild`,
      category: "pain",
      context: "aac",
      displayText: `${cleanBase}.`,
      extraAliases: [`${part.text}.`],
    });
    register({
      preferredId: `pain-${part.id}-lot`,
      category: "pain",
      context: "aac",
      displayText: `${cleanBase}. It hurts a lot.`,
      extraAliases: [`${part.text}. It hurts a lot.`],
    });
  }

  // 10. Visual Schedules, First-Then, Timer Cues & Waiting Ideas
  register({
    preferredId: "routine-timer-10s",
    category: "routine",
    context: "aac",
    displayText: "Ten seconds left",
  });
  register({
    preferredId: "routine-timer-done",
    category: "routine",
    context: "aac",
    displayText: "Waiting is all finished! Well done.",
  });
  register({
    preferredId: "routine-first-then-default",
    category: "routine",
    context: "aac",
    displayText: "First: Phonics & Reading. Then: Tablet Time.",
  });
  for (const sched of DEFAULT_SCHEDULES) {
    for (const step of sched.steps) {
      register({
        preferredId: `routine-step-${step.label}`,
        category: "routine",
        context: "aac",
        displayText: step.label,
      });
      register({
        preferredId: `routine-done-${step.label}`,
        category: "routine",
        context: "aac",
        displayText: `${step.label} is all finished!`,
      });
    }
  }
  for (const idea of WAITING_IDEAS) {
    register({
      preferredId: idea.id,
      category: "routine",
      context: "aac",
      displayText: idea.text,
    });
  }

  // 11. Landing Page Preview & Parent Voice Test
  for (const item of LANDING_AND_UI_EXTRAS) {
    register({
      preferredId: item.id,
      category: "landing",
      context: "aac",
      displayText: item.text,
    });
  }

  // 12. Starter Diary & Feeling Reactions
  for (const item of DIARY_PHRASES) {
    register({
      preferredId: item.id,
      category: "diary",
      context: "aac",
      displayText: item.text,
    });
  }

  return [...byLookupKey.values()];
}

/**
 * Helper used during child seeding (`child-seed.ts`) to stamp the deterministic
 * `/audio/<id>.mp3` path and optional phonetic override onto every seeded `aac_tile`.
 */
const _tileLookupCache = new Map<string, StaticAudioSpec>();

function ensureTileLookupCache(): Map<string, StaticAudioSpec> {
  if (_tileLookupCache.size === 0) {
    for (const spec of buildStaticAudioCatalog()) {
      _tileLookupCache.set(spec.lookupKey, spec);
      for (const alias of spec.aliases) {
        if (!_tileLookupCache.has(alias)) {
          _tileLookupCache.set(alias, spec);
        }
      }
    }
  }
  return _tileLookupCache;
}

export function getDefaultTileAudioSpec(spokenText: string): {
  audioPath: string | null;
  spokenTextOverride: string | null;
} {
  const key = normalizeAudioLookupKey(spokenText, "aac");
  const match = ensureTileLookupCache().get(key);
  if (!match) {
    return { audioPath: null, spokenTextOverride: null };
  }
  return {
    audioPath: match.audioPath,
    spokenTextOverride: match.hasOverride ? match.ttsText : null,
  };
}
