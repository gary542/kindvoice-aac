import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getAuthenticatedSession, verifyChildOwnership } from "@/lib/api-auth";
import { getDb, childProfile } from "@/db";

const customCalmItemSchema = z.object({
  id: z.string().min(1).max(80),
  label: z.string().min(1).max(80),
  spoken: z.string().min(1).max(240),
  symbolKey: z.string().max(50).optional(),
});

const customPhonicsWordSchema = z.object({
  id: z.string().min(1).max(80),
  word: z.string().min(1).max(40),
  phase: z.union([z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  chunks: z.array(z.string().min(1).max(8)).min(1).max(16),
  symbolKey: z.string().min(1).max(50),
  hint: z.string().max(160),
});

const customPhonicsCardSchema = z.object({
  key: z.string().min(1).max(80),
  phase: z.union([z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  grapheme: z.string().min(1).max(12),
  exampleWord: z.string().min(1).max(40),
  spokenPrompt: z.string().min(1).max(120),
  symbolKey: z.string().min(1).max(50),
  color: z.string().min(1).max(20),
  isDigraph: z.boolean().optional(),
});

const customConfigSchema = z
  .object({
    sosCards: z
      .array(
        z.object({
          id: z.string().min(1).max(80),
          label: z.string().min(1).max(80),
          spoken: z.string().min(1).max(240),
        })
      )
      .max(20)
      .optional(),
    zoneStrategies: z.record(z.string(), z.array(customCalmItemSchema).max(12)).optional(),
    sensoryComforts: z.array(customCalmItemSchema).max(20).optional(),
    waitingIdeas: z.array(z.string().min(1).max(100)).max(16).optional(),
    customPhonicsWords: z.array(customPhonicsWordSchema).max(80).optional(),
    hiddenPhonicsWords: z.array(z.string().min(1).max(40)).max(100).optional(),
    customPhonicsCards: z.array(customPhonicsCardSchema).max(80).optional(),
    hiddenPhonicsCards: z.array(z.string().min(1).max(80)).max(100).optional(),
  })
  .nullable()
  .optional();

const updateChildSchema = z.object({
  name: z.string().min(1).max(60).optional(),
  age: z.number().int().min(1).max(25).optional(),
  avatarColor: z.string().max(20).optional(),
  avatarIcon: z.string().max(40).optional(),
  parentPin: z.string().regex(/^\d{4}$/, "PIN must be 4 digits").optional(),
  voiceLocale: z.enum(["en-GB", "en-US"]).optional(),
  voiceName: z.string().max(120).nullable().optional(),
  voiceEngine: z.enum(["auto", "neural", "device"]).optional(),
  voicePersona: z.string().max(60).optional(),
  voiceRate: z.number().min(0.5).max(1.5).optional(),
  voicePitch: z.number().min(0.6).max(1.5).optional(),
  gridCols: z.number().int().min(2).max(6).optional(),
  sensoryTheme: z.enum(["calm", "high-contrast", "dark-calm"]).optional(),
  fitzgeraldKey: z.boolean().optional(),
  motorPlanningLock: z.boolean().optional(),
  reducedMotion: z.boolean().optional(),
  tapDelayMs: z.number().int().min(0).max(1200).optional(),
  scanningEnabled: z.boolean().optional(),
  scanningSpeedMs: z.number().int().min(800).max(4000).optional(),
  phonicsPhase: z.number().int().min(1).max(5).optional(),
  passportAbout: z.string().max(2000).optional(),
  passportTriggers: z.string().max(2000).optional(),
  passportCalmers: z.string().max(2000).optional(),
  passportEmergency: z.string().max(2000).optional(),
  customConfigJson: customConfigSchema,
  isActive: z.boolean().optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const existing = await verifyChildOwnership(id, session.user.id);
  if (!existing) {
    return NextResponse.json({ error: "Child profile not found" }, { status: 404 });
  }

  const parsed = updateChildSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid update values", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const db = getDb();
  const [updated] = await db
    .update(childProfile)
    .set(parsed.data)
    .where(
      and(eq(childProfile.id, id), eq(childProfile.parentUserId, session.user.id))
    )
    .returning();

  return NextResponse.json({ child: updated });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const existing = await verifyChildOwnership(id, session.user.id);
  if (!existing) {
    return NextResponse.json({ error: "Child profile not found" }, { status: 404 });
  }

  const db = getDb();
  await db
    .delete(childProfile)
    .where(
      and(eq(childProfile.id, id), eq(childProfile.parentUserId, session.user.id))
    );

  return NextResponse.json({ ok: true });
}
