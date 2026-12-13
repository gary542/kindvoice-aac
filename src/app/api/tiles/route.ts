import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getAuthenticatedSession, verifyChildOwnership } from "@/lib/api-auth";
import { getDb, aacTile } from "@/db";
import { getDefaultTileAudioSpec } from "@/data/static-audio-catalog";

const createTileSchema = z.object({
  childId: z.string().min(1),
  boardKey: z.string().min(1).max(40),
  label: z.string().min(1).max(50),
  spokenText: z.string().min(1).max(200),
  partOfSpeech: z.enum([
    "pronoun",
    "verb",
    "adjective",
    "noun",
    "social",
    "question",
    "urgent",
    "folder",
  ]),
  symbolKey: z.string().min(1).max(50).default("sparkles"),
  imagePathname: z.string().max(400).nullable().optional(),
  audioPathname: z.string().max(400).nullable().optional(),
  audioPath: z.string().max(400).nullable().optional(),
  spokenTextOverride: z.string().max(240).nullable().optional(),
  targetBoard: z.string().max(40).nullable().optional(),
  position: z.number().int().min(0).max(500).optional(),
  isCorePinned: z.boolean().optional(),
});

const updateTileSchema = z.object({
  id: z.string().min(1),
  childId: z.string().min(1),
  label: z.string().min(1).max(50).optional(),
  spokenText: z.string().min(1).max(200).optional(),
  partOfSpeech: z
    .enum([
      "pronoun",
      "verb",
      "adjective",
      "noun",
      "social",
      "question",
      "urgent",
      "folder",
    ])
    .optional(),
  symbolKey: z.string().min(1).max(50).optional(),
  imagePathname: z.string().max(400).nullable().optional(),
  audioPathname: z.string().max(400).nullable().optional(),
  audioPath: z.string().max(400).nullable().optional(),
  spokenTextOverride: z.string().max(240).nullable().optional(),
  position: z.number().int().min(0).max(500).optional(),
  isCorePinned: z.boolean().optional(),
  isHidden: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = createTileSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid tile payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const child = await verifyChildOwnership(parsed.data.childId, session.user.id);
  if (!child) {
    return NextResponse.json({ error: "Child not found" }, { status: 404 });
  }

  const db = getDb();
  const existingOnBoard = await db
    .select()
    .from(aacTile)
    .where(
      and(
        eq(aacTile.childId, parsed.data.childId),
        eq(aacTile.boardKey, parsed.data.boardKey)
      )
    );

  const resolvedAudio = getDefaultTileAudioSpec(parsed.data.spokenText);
  const [created] = await db
    .insert(aacTile)
    .values({
      id: crypto.randomUUID(),
      childId: parsed.data.childId,
      boardKey: parsed.data.boardKey,
      label: parsed.data.label,
      spokenText: parsed.data.spokenText,
      spokenTextOverride:
        parsed.data.spokenTextOverride ?? resolvedAudio.spokenTextOverride,
      partOfSpeech: parsed.data.partOfSpeech,
      symbolKey: parsed.data.symbolKey,
      imagePathname: parsed.data.imagePathname ?? null,
      audioPathname: parsed.data.audioPathname ?? null,
      audioPath: parsed.data.audioPath ?? resolvedAudio.audioPath,
      targetBoard: parsed.data.targetBoard ?? null,
      position: parsed.data.position ?? existingOnBoard.length,
      isCorePinned: parsed.data.isCorePinned ?? false,
      isHidden: false,
    })
    .returning();

  return NextResponse.json({ tile: created }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = updateTileSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid tile update", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const child = await verifyChildOwnership(parsed.data.childId, session.user.id);
  if (!child) {
    return NextResponse.json({ error: "Child not found" }, { status: 404 });
  }

  const { id, childId, ...fields } = parsed.data;
  const db = getDb();
  const [updated] = await db
    .update(aacTile)
    .set(fields)
    .where(and(eq(aacTile.id, id), eq(aacTile.childId, childId)))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Tile not found" }, { status: 404 });
  }

  return NextResponse.json({ tile: updated });
}

export async function DELETE(request: NextRequest) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const id = request.nextUrl.searchParams.get("id");
  const childId = request.nextUrl.searchParams.get("childId");
  if (!id || !childId) {
    return NextResponse.json({ error: "Missing id or childId" }, { status: 400 });
  }

  const child = await verifyChildOwnership(childId, session.user.id);
  if (!child) {
    return NextResponse.json({ error: "Child not found" }, { status: 404 });
  }

  const db = getDb();
  await db
    .delete(aacTile)
    .where(and(eq(aacTile.id, id), eq(aacTile.childId, childId)));

  return NextResponse.json({ ok: true });
}
