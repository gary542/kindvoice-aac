import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { put, get } from "@vercel/blob";
import { getAuthenticatedSession } from "@/lib/api-auth";

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);
const ALLOWED_AUDIO_TYPES = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/mpeg",
  "audio/ogg",
  "audio/wav",
]);

/**
 * Private Vercel Blob media upload — scoped strictly under `users/<parentUserId>/`
 * so family photos and custom voice clips stay private and protected.
 */
export async function POST(request: NextRequest) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const formData = await request.formData();
  const file = formData.get("file");
  const kind = String(formData.get("kind") || "image");

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file provided" }, { status: 400 });
  }

  if (file.size > 4 * 1024 * 1024) {
    return NextResponse.json(
      { error: "File must be under 4 MB" },
      { status: 400 }
    );
  }

  const contentType = file.type || "application/octet-stream";
  const isImage = kind === "image" && ALLOWED_IMAGE_TYPES.has(contentType);
  const isAudio =
    kind === "audio" &&
    (ALLOWED_AUDIO_TYPES.has(contentType) || contentType.startsWith("audio/"));

  if (!isImage && !isAudio) {
    return NextResponse.json(
      { error: `Unsupported file type: ${contentType}` },
      { status: 400 }
    );
  }

  const ext = contentType.split("/")[1]?.split(";")[0] || "bin";
  const pathname = `users/${session.user.id}/${kind}/${crypto.randomUUID()}.${ext}`;

  const blob = await put(pathname, file, {
    access: "private",
    contentType,
  });

  return NextResponse.json(
    {
      pathname: blob.pathname,
      contentType: blob.contentType,
    },
    { status: 201 }
  );
}

/**
 * Authenticated streaming reader for private Vercel Blob assets.
 * Verifies the requesting parent owns the `users/<parentUserId>/` prefix.
 */
export async function GET(request: NextRequest) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const pathname = request.nextUrl.searchParams.get("pathname");
  const expectedPrefix = `users/${session.user.id}/`;
  if (!pathname || !pathname.startsWith(expectedPrefix) || pathname.includes("..")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const result = await get(pathname, { access: "private" });
  if (!result || result.statusCode !== 200 || !result.stream) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return new NextResponse(result.stream, {
    status: 200,
    headers: {
      "Content-Type": result.blob.contentType || "application/octet-stream",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
