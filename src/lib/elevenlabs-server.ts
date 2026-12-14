import crypto from "crypto";
import { eq, sql } from "drizzle-orm";
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
import { get, put } from "@vercel/blob";
import { getDb, staticAudioClip } from "@/db";
import {
  ELEVENLABS_MODEL_ID,
  ELEVENLABS_OUTPUT_FORMAT,
  ELEVENLABS_VOICE_ID,
  ELEVENLABS_VOICE_SETTINGS,
  buildCalmTtsText,
  normalizeAudioLookupKey,
} from "@/data/static-audio-catalog";
import { resolveStaticAudioPath } from "@/lib/static-audio";
import type { SpeechContext } from "@/lib/voice-config";

const BLOB_PREFIX = "tts-eve/v1/";
const L1_MAX_ENTRIES = 128;
const MAX_SYNTH_TEXT_LEN = 350;
const RATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const MAX_NEW_SYNTH_PER_WINDOW = 30;

export interface CustomEveAudioResult {
  ok: true;
  kind: "static" | "blob";
  audioUrl: string;
  blobPathname?: string;
  buffer?: Buffer;
  etag: string;
  cacheStatus: "STATIC-HIT" | "MEM-HIT" | "BLOB-HIT" | "COALESCED-HIT" | "SYNTH-NEW";
}

export interface CustomEveAudioError {
  ok: false;
  status: 400 | 429 | 503;
  reason: "invalid_text" | "rate_limited" | "no_api_key" | "no_blob_token" | "provider_error";
  message: string;
}

export type ResolveCustomEveResult = CustomEveAudioResult | CustomEveAudioError;

// Warm serverless instance L1 LRU cache & in-flight request coalescing
const memoryMp3Cache = new Map<string, { buffer: Buffer; etag: string; blobPathname: string }>();
const inFlightSyntheses = new Map<string, Promise<ResolveCustomEveResult>>();
const userSynthTimestamps = new Map<string, number[]>();

function isValidMp3Buffer(buf: Buffer): boolean {
  if (buf.byteLength < 512) return false;
  const isId3 = buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33;
  const isFrameSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
  return isId3 || isFrameSync;
}

function setMemoryMp3(
  lookupKey: string,
  entry: { buffer: Buffer; etag: string; blobPathname: string }
): void {
  if (memoryMp3Cache.has(lookupKey)) {
    memoryMp3Cache.delete(lookupKey);
  }
  memoryMp3Cache.set(lookupKey, entry);
  while (memoryMp3Cache.size > L1_MAX_ENTRIES) {
    const oldest = memoryMp3Cache.keys().next().value;
    if (!oldest) break;
    memoryMp3Cache.delete(oldest);
  }
}

function checkAndRecordUserSynthRateLimit(userId: string): boolean {
  const now = Date.now();
  const cutoff = now - RATE_WINDOW_MS;
  const timestamps = (userSynthTimestamps.get(userId) ?? []).filter((t) => t > cutoff);
  if (timestamps.length >= MAX_NEW_SYNTH_PER_WINDOW) {
    userSynthTimestamps.set(userId, timestamps);
    return false;
  }
  timestamps.push(now);
  userSynthTimestamps.set(userId, timestamps);
  return true;
}

export function computeCustomClipMeta(
  rawText: string,
  context: SpeechContext = "aac",
  explicitOverride?: string | null
): {
  lookupKey: string;
  ttsText: string;
  hash: string;
  clipId: string;
  blobPathname: string;
  audioUrl: string;
  etag: string;
} {
  const canonicalContext: "aac" | "phonics" = context === "phonics" ? "phonics" : "aac";
  const lookupKey = normalizeAudioLookupKey(rawText, canonicalContext);
  const ttsText = buildCalmTtsText(
    rawText,
    canonicalContext,
    explicitOverride ?? undefined
  );
  const hash = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        v: "eve-v1",
        voiceId: ELEVENLABS_VOICE_ID,
        modelId: ELEVENLABS_MODEL_ID,
        format: ELEVENLABS_OUTPUT_FORMAT,
        ttsText: ttsText.toLowerCase(),
      })
    )
    .digest("hex")
    .slice(0, 28);

  const blobPathname = `${BLOB_PREFIX}${hash}.mp3`;
  const audioUrl = `/api/audio/custom?blob=${encodeURIComponent(blobPathname)}`;
  return {
    lookupKey,
    ttsText,
    hash,
    clipId: `custom-${hash}`,
    blobPathname,
    audioUrl,
    etag: `"eve-${hash}"`,
  };
}

export function isValidCustomEveBlobPathname(pathname: string): boolean {
  return /^tts-eve\/v1\/[a-f0-9]{20,40}\.mp3$/.test(pathname);
}

export async function readCustomEveBlob(pathname: string): Promise<Buffer | null> {
  if (!isValidCustomEveBlobPathname(pathname)) return null;
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  try {
    const res = await get(pathname, { access: "private" });
    if (!res || res.statusCode !== 200 || !res.stream) return null;
    const buf = Buffer.from(await new Response(res.stream).arrayBuffer());
    return isValidMp3Buffer(buf) ? buf : null;
  } catch {
    return null;
  }
}

async function streamToBuffer(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/**
 * Resolves any custom/edited AAC word or phrase to a permanently cached
 * ElevenLabs Eve MP3 ("pay once, cached forever"):
 *  1. Static `/public/audio/*.mp3` match -> 0 cost
 *  2. Warm L1 memory cache -> 0 cost
 *  3. Neon Postgres `static_audio_clip` + private Vercel Blob -> 0 cost
 *  4. Brand-new text -> synthesize ONCE via ElevenLabs Eve, save to Vercel Blob + Postgres
 */
export async function resolveOrSynthesizeCustomEveAudio(params: {
  text: string;
  context?: SpeechContext;
  explicitOverride?: string | null;
  userId: string;
}): Promise<ResolveCustomEveResult> {
  if (typeof window !== "undefined") {
    throw new Error("resolveOrSynthesizeCustomEveAudio is server-only.");
  }

  const trimmed = params.text.trim().replace(/\s+/g, " ");
  if (!trimmed || trimmed.length > MAX_SYNTH_TEXT_LEN) {
    return {
      ok: false,
      status: 400,
      reason: "invalid_text",
      message: `Text must be between 1 and ${MAX_SYNTH_TEXT_LEN} characters.`,
    };
  }

  const context = params.context ?? "aac";

  // 1. Built-in static `/public/audio/*.mp3` fast path (zero API cost!)
  if (!params.explicitOverride) {
    const staticPath = resolveStaticAudioPath(trimmed, context);
    if (staticPath) {
      return {
        ok: true,
        kind: "static",
        audioUrl: staticPath,
        etag: `"static-${crypto.createHash("sha1").update(staticPath).digest("hex").slice(0, 16)}"`,
        cacheStatus: "STATIC-HIT",
      };
    }
  }

  const meta = computeCustomClipMeta(trimmed, context, params.explicitOverride);
  if (!meta.lookupKey || !meta.ttsText) {
    return {
      ok: false,
      status: 400,
      reason: "invalid_text",
      message: "Text cannot be empty after normalization.",
    };
  }

  // 2. Warm instance L1 memory hit
  const memHit = memoryMp3Cache.get(meta.lookupKey);
  if (memHit) {
    return {
      ok: true,
      kind: "blob",
      audioUrl: `/api/audio/custom?blob=${encodeURIComponent(memHit.blobPathname)}`,
      blobPathname: memHit.blobPathname,
      buffer: memHit.buffer,
      etag: memHit.etag,
      cacheStatus: "MEM-HIT",
    };
  }

  // 3. Coalesce concurrent requests for the exact same custom phrase
  const existingFlight = inFlightSyntheses.get(meta.lookupKey);
  if (existingFlight) {
    const res = await existingFlight;
    if (res.ok) {
      return { ...res, cacheStatus: "COALESCED-HIT" };
    }
    return res;
  }

  const work = (async (): Promise<ResolveCustomEveResult> => {
    const db = getDb();

    // 3a. Check Neon Postgres `static_audio_clip` (pay once across all families/devices!)
    try {
      const [existingRow] = await db
        .select({
          audioPath: staticAudioClip.audioPath,
        })
        .from(staticAudioClip)
        .where(eq(staticAudioClip.lookupKey, meta.lookupKey))
        .limit(1);

      if (existingRow?.audioPath) {
        if (existingRow.audioPath.startsWith("/audio/")) {
          return {
            ok: true,
            kind: "static",
            audioUrl: existingRow.audioPath,
            etag: meta.etag,
            cacheStatus: "STATIC-HIT",
          };
        }
        if (isValidCustomEveBlobPathname(existingRow.audioPath)) {
          const blobBuf = await readCustomEveBlob(existingRow.audioPath);
          if (blobBuf) {
            setMemoryMp3(meta.lookupKey, {
              buffer: blobBuf,
              etag: meta.etag,
              blobPathname: existingRow.audioPath,
            });
            return {
              ok: true,
              kind: "blob",
              audioUrl: `/api/audio/custom?blob=${encodeURIComponent(existingRow.audioPath)}`,
              blobPathname: existingRow.audioPath,
              buffer: blobBuf,
              etag: meta.etag,
              cacheStatus: "BLOB-HIT",
            };
          }
        }
      }
    } catch {
      // Continue to direct Blob check / synthesis
    }

    // 3b. Direct deterministic Blob path hit (handles case where Blob succeeded even if DB didn't)
    const directBlob = await readCustomEveBlob(meta.blobPathname);
    if (directBlob) {
      setMemoryMp3(meta.lookupKey, {
        buffer: directBlob,
        etag: meta.etag,
        blobPathname: meta.blobPathname,
      });
      await persistCustomClipRow(meta, trimmed).catch(() => {});
      return {
        ok: true,
        kind: "blob",
        audioUrl: meta.audioUrl,
        blobPathname: meta.blobPathname,
        buffer: directBlob,
        etag: meta.etag,
        cacheStatus: "BLOB-HIT",
      };
    }

    // 4. Brand-new custom phrase -> verify API key & per-user rate limit before spending credits
    const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
    if (!apiKey) {
      return {
        ok: false,
        status: 503,
        reason: "no_api_key",
        message: "ELEVENLABS_API_KEY is not configured on the server.",
      };
    }

    if (!checkAndRecordUserSynthRateLimit(params.userId)) {
      return {
        ok: false,
        status: 429,
        reason: "rate_limited",
        message: "Too many new custom words generated recently. Please try again shortly.",
      };
    }

    try {
      const client = new ElevenLabsClient({ apiKey });
      const stream = await client.textToSpeech.convert(ELEVENLABS_VOICE_ID, {
        text: meta.ttsText,
        modelId: ELEVENLABS_MODEL_ID,
        outputFormat: ELEVENLABS_OUTPUT_FORMAT,
        voiceSettings: {
          stability: ELEVENLABS_VOICE_SETTINGS.stability,
          similarityBoost: ELEVENLABS_VOICE_SETTINGS.similarityBoost,
          style: ELEVENLABS_VOICE_SETTINGS.style,
          useSpeakerBoost: ELEVENLABS_VOICE_SETTINGS.useSpeakerBoost,
        },
      });
      const mp3Buffer = await streamToBuffer(
        stream as unknown as ReadableStream<Uint8Array>
      );
      if (!isValidMp3Buffer(mp3Buffer)) {
        return {
          ok: false,
          status: 503,
          reason: "provider_error",
          message: "Received invalid MP3 payload from ElevenLabs.",
        };
      }

      // Persist permanently to private Vercel Blob + Neon Postgres so we NEVER pay twice
      if (process.env.BLOB_READ_WRITE_TOKEN) {
        await put(meta.blobPathname, mp3Buffer, {
          access: "private",
          contentType: "audio/mpeg",
          addRandomSuffix: false,
          allowOverwrite: true,
        });
        await persistCustomClipRow(meta, trimmed);
      }

      setMemoryMp3(meta.lookupKey, {
        buffer: mp3Buffer,
        etag: meta.etag,
        blobPathname: meta.blobPathname,
      });

      return {
        ok: true,
        kind: "blob",
        audioUrl: meta.audioUrl,
        blobPathname: meta.blobPathname,
        buffer: mp3Buffer,
        etag: meta.etag,
        cacheStatus: "SYNTH-NEW",
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        status: 503,
        reason: "provider_error",
        message: `ElevenLabs synthesis failed: ${msg}`,
      };
    }
  })();

  inFlightSyntheses.set(meta.lookupKey, work);
  try {
    return await work;
  } finally {
    inFlightSyntheses.delete(meta.lookupKey);
  }
}

async function persistCustomClipRow(
  meta: ReturnType<typeof computeCustomClipMeta>,
  displayText: string
): Promise<void> {
  const db = getDb();
  await db
    .insert(staticAudioClip)
    .values({
      id: meta.clipId,
      category: "custom",
      lookupKey: meta.lookupKey,
      displayText,
      spokenText: meta.ttsText,
      audioPath: meta.blobPathname,
      voiceId: ELEVENLABS_VOICE_ID,
      modelId: ELEVENLABS_MODEL_ID,
      charCount: meta.ttsText.length,
    })
    .onConflictDoUpdate({
      target: staticAudioClip.lookupKey,
      set: {
        spokenText: sql`excluded.spoken_text`,
        audioPath: sql`excluded.audio_path`,
        charCount: sql`excluded.char_count`,
        updatedAt: new Date(),
      },
    });
}
