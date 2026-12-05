import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedSession, verifyChildOwnership } from "@/lib/api-auth";
import { getDb, communicationLog } from "@/db";

const logSchema = z.object({
  childId: z.string().min(1),
  eventType: z.enum([
    "sentence",
    "quickfire",
    "sos",
    "zone",
    "pain",
    "phonics",
    "routine",
    "diary",
  ]),
  summary: z.string().min(1).max(300),
  metadataJson: z.record(z.string(), z.unknown()).nullable().optional(),
});

export async function POST(request: NextRequest) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = logSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid log payload" }, { status: 400 });
  }

  const child = await verifyChildOwnership(parsed.data.childId, session.user.id);
  if (!child) {
    return NextResponse.json({ error: "Child not found" }, { status: 404 });
  }

  const db = getDb();
  const [entry] = await db
    .insert(communicationLog)
    .values({
      id: crypto.randomUUID(),
      childId: parsed.data.childId,
      eventType: parsed.data.eventType,
      summary: parsed.data.summary,
      metadataJson: parsed.data.metadataJson ?? null,
    })
    .returning();

  return NextResponse.json({ log: entry }, { status: 201 });
}
