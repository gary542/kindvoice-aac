import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getAuthenticatedSession, verifyChildOwnership } from "@/lib/api-auth";
import { getDb, diaryEntry } from "@/db";

const feelingEnum = z.enum([
  "happy",
  "excited",
  "calm",
  "proud",
  "tired",
  "tricky",
]);

const categoryEnum = z.enum([
  "weekend",
  "outing",
  "home",
  "school",
  "milestone",
]);

const createDiarySchema = z.object({
  childId: z.string().min(1),
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date"),
  title: z.string().min(1).max(100),
  storyText: z.string().min(1).max(1200),
  photoPathname: z.string().max(400).nullable().optional(),
  audioPathname: z.string().max(400).nullable().optional(),
  symbolKey: z.string().min(1).max(50).default("sparkles"),
  feeling: feelingEnum.default("happy"),
  category: categoryEnum.default("weekend"),
  isFavorite: z.boolean().optional(),
});

const updateDiarySchema = z.object({
  id: z.string().min(1),
  childId: z.string().min(1),
  entryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  title: z.string().min(1).max(100).optional(),
  storyText: z.string().min(1).max(1200).optional(),
  photoPathname: z.string().max(400).nullable().optional(),
  audioPathname: z.string().max(400).nullable().optional(),
  symbolKey: z.string().min(1).max(50).optional(),
  feeling: feelingEnum.optional(),
  category: categoryEnum.optional(),
  isFavorite: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const childId = request.nextUrl.searchParams.get("childId");
  if (!childId) {
    return NextResponse.json({ error: "Missing childId" }, { status: 400 });
  }

  const child = await verifyChildOwnership(childId, session.user.id);
  if (!child) {
    return NextResponse.json({ error: "Child not found" }, { status: 404 });
  }

  const db = getDb();
  const entries = await db
    .select()
    .from(diaryEntry)
    .where(eq(diaryEntry.childId, childId))
    .orderBy(desc(diaryEntry.entryDate), desc(diaryEntry.createdAt));

  return NextResponse.json({ entries });
}

export async function POST(request: NextRequest) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = createDiarySchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid diary entry", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const child = await verifyChildOwnership(parsed.data.childId, session.user.id);
  if (!child) {
    return NextResponse.json({ error: "Child not found" }, { status: 404 });
  }

  const db = getDb();
  const [entry] = await db
    .insert(diaryEntry)
    .values({
      id: crypto.randomUUID(),
      childId: parsed.data.childId,
      entryDate: parsed.data.entryDate,
      title: parsed.data.title.trim(),
      storyText: parsed.data.storyText.trim(),
      photoPathname: parsed.data.photoPathname ?? null,
      audioPathname: parsed.data.audioPathname ?? null,
      symbolKey: parsed.data.symbolKey,
      feeling: parsed.data.feeling,
      category: parsed.data.category,
      isFavorite: parsed.data.isFavorite ?? false,
    })
    .returning();

  return NextResponse.json({ entry }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = updateDiarySchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid diary update", details: parsed.error.flatten() },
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
    .update(diaryEntry)
    .set(fields)
    .where(and(eq(diaryEntry.id, id), eq(diaryEntry.childId, childId)))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Diary entry not found" }, { status: 404 });
  }

  return NextResponse.json({ entry: updated });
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
    .delete(diaryEntry)
    .where(and(eq(diaryEntry.id, id), eq(diaryEntry.childId, childId)));

  return NextResponse.json({ ok: true });
}
