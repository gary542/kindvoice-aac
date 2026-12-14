import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedSession } from "@/lib/api-auth";
import {
  isValidCustomEveBlobPathname,
  readCustomEveBlob,
  resolveOrSynthesizeCustomEveAudio,
} from "@/lib/elevenlabs-server";

const customAudioSchema = z.object({
  text: z.string().trim().min(1).max(350),
  context: z.enum(["aac", "sos", "calm", "phonics", "diary"]).default("aac"),
});

/**
 * GET /api/audio/custom?blob=tts-eve/v1/<hash>.mp3
 * Streams an already-generated Eve MP3 from private Vercel Blob (authenticated).
 */
export async function GET(request: NextRequest) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const blobPathname = request.nextUrl.searchParams.get("blob");
  if (!blobPathname || !isValidCustomEveBlobPathname(blobPathname)) {
    return NextResponse.json({ error: "Invalid audio path" }, { status: 400 });
  }

  const buf = await readCustomEveBlob(blobPathname);
  if (!buf) {
    return NextResponse.json({ error: "Audio clip not found" }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type": "audio/mpeg",
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Audio-Engine": "elevenlabs-eve-custom",
      "X-Audio-Cache": "BLOB-HIT",
    },
  });
}

/**
 * POST /api/audio/custom
 * Resolves or synthesizes (pay once, cached forever in Vercel Blob + Neon Postgres)
 * an ElevenLabs Eve MP3 for any custom/edited AAC word, sentence, diary, or routine text.
 */
export async function POST(request: NextRequest) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = customAudioSchema.safeParse(
    await request.json().catch(() => null)
  );
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid audio request", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const result = await resolveOrSynthesizeCustomEveAudio({
    text: parsed.data.text,
    context: parsed.data.context,
    userId: session.user.id,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        fallback: true,
        reason: result.reason,
        message: result.message,
      },
      {
        status: result.status,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }

  // If the text actually matched a built-in `/public/audio/*.mp3`, tell the client directly
  if (result.kind === "static") {
    return NextResponse.json(
      { staticAudioPath: result.audioUrl },
      {
        status: 200,
        headers: {
          "Cache-Control": "private, max-age=31536000, immutable",
          "X-Audio-Engine": "elevenlabs-eve-static",
          "X-Audio-Cache": result.cacheStatus,
        },
      }
    );
  }

  return new NextResponse(new Uint8Array(result.buffer!), {
    status: 200,
    headers: {
      "Content-Type": "audio/mpeg",
      ETag: result.etag,
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Audio-Engine": "elevenlabs-eve-custom",
      "X-Audio-Cache": result.cacheStatus,
      "X-Audio-Url": result.audioUrl,
    },
  });
}
