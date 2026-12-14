import {
  STATIC_AUDIO_CLIP_COUNT,
  STATIC_AUDIO_MANIFEST,
  STATIC_AUDIO_VOICE_ID,
  STATIC_AUDIO_VOICE_NAME,
} from "@/data/static-audio-manifest";
import { normalizeAudioLookupKey } from "@/data/static-audio-catalog";
import type { SpeechContext } from "@/lib/voice-config";

export {
  STATIC_AUDIO_CLIP_COUNT,
  STATIC_AUDIO_VOICE_ID,
  STATIC_AUDIO_VOICE_NAME,
};

/**
 * Resolves any spoken phrase, word, abbreviation, letter, or phonics sound
 * to its pre-generated static MP3 path in `/public/audio/<id>.mp3`.
 * Zero runtime API calls — pure synchronous lookup.
 */
export function resolveStaticAudioPath(
  text: string,
  context: SpeechContext = "aac"
): string | null {
  const key = normalizeAudioLookupKey(text, context);
  if (!key) return null;

  const direct = STATIC_AUDIO_MANIFEST[key];
  if (direct) return direct;

  // If phonics isolated lookup missed, try standard AAC lookup
  if (key.startsWith("phonics:")) {
    const aacKey = normalizeAudioLookupKey(text, "aac");
    if (aacKey && STATIC_AUDIO_MANIFEST[aacKey]) {
      return STATIC_AUDIO_MANIFEST[aacKey];
    }
  }

  return null;
}

/**
 * Resolves a composed multi-word sentence (e.g. "I want more water please")
 * into an ordered sequence of pre-generated static MP3 paths for seamless
 * offline Web Audio stitching when no single full-sentence clip exists.
 */
export function resolveSentenceStaticAudioPaths(
  text: string,
  context: SpeechContext = "aac"
): string[] | null {
  const direct = resolveStaticAudioPath(text, context);
  if (direct) return [direct];

  if (context === "phonics") return null;

  const cleaned = text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[.,!?;:"()—–]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return null;

  const words = cleaned.split(" ").filter(Boolean);
  if (words.length < 2 || words.length > 16) return null;

  const paths: string[] = [];
  let idx = 0;
  while (idx < words.length) {
    let matched = false;
    const maxSpan = Math.min(4, words.length - idx);
    for (let span = maxSpan; span >= 1; span--) {
      const spanText = words.slice(idx, idx + span).join(" ");
      const hit = resolveStaticAudioPath(spanText, "aac");
      if (hit) {
        paths.push(hit);
        idx += span;
        matched = true;
        break;
      }
    }
    if (!matched) return null;
  }

  return paths.length >= 2 ? paths : null;
}

/**
 * Checks whether a given audio path is a static local MP3 (`/audio/...`)
 * or a permanently cached custom Eve MP3 (`/api/audio/custom?blob=...`).
 */
export function isStaticAudioPath(
  audioPath: string | null | undefined
): audioPath is string {
  return Boolean(
    audioPath &&
      (audioPath.startsWith("/audio/") ||
        audioPath.startsWith("/api/audio/custom?"))
  );
}
