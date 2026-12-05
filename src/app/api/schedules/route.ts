import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getAuthenticatedSession, verifyChildOwnership } from "@/lib/api-auth";
import { getDb, visualSchedule } from "@/db";

const stepSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1).max(80),
  symbolKey: z.string().min(1).max(50),
  imagePathname: z.string().max(400).nullable().optional(),
  completed: z.boolean(),
  durationSec: z.number().int().min(10).max(7200).optional(),
});

const createScheduleSchema = z.object({
  childId: z.string().min(1),
  title: z.string().min(1).max(80),
  kind: z.enum(["first-then", "schedule"]).default("schedule"),
  stepsJson: z.array(stepSchema).min(1).max(20),
  isActive: z.boolean().optional(),
});

const updateScheduleSchema = z.object({
  id: z.string().min(1),
  childId: z.string().min(1),
  title: z.string().min(1).max(80).optional(),
  stepsJson: z.array(stepSchema).min(1).max(20).optional(),
  isActive: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = createScheduleSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid schedule payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const child = await verifyChildOwnership(parsed.data.childId, session.user.id);
  if (!child) {
    return NextResponse.json({ error: "Child not found" }, { status: 404 });
  }

  const db = getDb();
  const [created] = await db
    .insert(visualSchedule)
    .values({
      id: crypto.randomUUID(),
      childId: parsed.data.childId,
      title: parsed.data.title,
      kind: parsed.data.kind,
      stepsJson: parsed.data.stepsJson,
      isActive: parsed.data.isActive ?? false,
    })
    .returning();

  return NextResponse.json({ schedule: created }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = updateScheduleSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid schedule update", details: parsed.error.flatten() },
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
    .update(visualSchedule)
    .set(fields)
    .where(and(eq(visualSchedule.id, id), eq(visualSchedule.childId, childId)))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Schedule not found" }, { status: 404 });
  }

  return NextResponse.json({ schedule: updated });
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
    .delete(visualSchedule)
    .where(and(eq(visualSchedule.id, id), eq(visualSchedule.childId, childId)));

  return NextResponse.json({ ok: true });
}
