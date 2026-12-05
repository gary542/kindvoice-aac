import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getAuthenticatedSession, verifyChildOwnership } from "@/lib/api-auth";
import { getDb, phonicsProgress, communicationLog } from "@/db";

const phonicsSchema = z.object({
  childId: z.string().min(1),
  phase: z.number().int().min(1).max(5),
  itemKey: z.string().min(1).max(60),
  success: z.boolean(),
  label: z.string().max(80).optional(),
});

export async function POST(request: NextRequest) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = phonicsSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid phonics payload" }, { status: 400 });
  }

  const child = await verifyChildOwnership(parsed.data.childId, session.user.id);
  if (!child) {
    return NextResponse.json({ error: "Child not found" }, { status: 404 });
  }

  const db = getDb();
  const [existing] = await db
    .select()
    .from(phonicsProgress)
    .where(
      and(
        eq(phonicsProgress.childId, parsed.data.childId),
        eq(phonicsProgress.itemKey, parsed.data.itemKey)
      )
    )
    .limit(1);

  let saved;
  if (existing) {
    const nextAttempts = existing.attempts + 1;
    const nextSuccesses = existing.successes + (parsed.data.success ? 1 : 0);
    const mastered = nextSuccesses >= 3;
    const [updated] = await db
      .update(phonicsProgress)
      .set({
        attempts: nextAttempts,
        successes: nextSuccesses,
        mastered,
        lastPracticedAt: new Date(),
      })
      .where(eq(phonicsProgress.id, existing.id))
      .returning();
    saved = updated;
  } else {
    const [created] = await db
      .insert(phonicsProgress)
      .values({
        id: crypto.randomUUID(),
        childId: parsed.data.childId,
        phase: parsed.data.phase,
        itemKey: parsed.data.itemKey,
        attempts: 1,
        successes: parsed.data.success ? 1 : 0,
        mastered: false,
        lastPracticedAt: new Date(),
      })
      .returning();
    saved = created;
  }

  if (parsed.data.success && parsed.data.label) {
    await db.insert(communicationLog).values({
      id: crypto.randomUUID(),
      childId: parsed.data.childId,
      eventType: "phonics",
      summary: `Phase ${parsed.data.phase}: ${parsed.data.label}`,
      metadataJson: { itemKey: parsed.data.itemKey, phase: parsed.data.phase },
    });
  }

  return NextResponse.json({ progress: saved });
}
