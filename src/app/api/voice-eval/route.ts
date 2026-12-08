import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getAuthenticatedSession, verifyChildOwnership } from "@/lib/api-auth";
import { getDb, voiceEvalRating } from "@/db";

const createVoteSchema = z.object({
  childId: z.string().min(1).optional(),
  promptKey: z.string().min(1).max(80),
  candidateA: z.string().min(1).max(60),
  candidateB: z.string().min(1).max(60),
  winner: z.enum(["A", "B", "tie"]),
  warmthNote: z.string().max(300).optional(),
});

export async function GET() {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getDb();
  const ratings = await db
    .select()
    .from(voiceEvalRating)
    .where(eq(voiceEvalRating.parentUserId, session.user.id))
    .orderBy(desc(voiceEvalRating.createdAt))
    .limit(100);

  // Aggregate blind A/B win counts per candidate persona
  const stats: Record<string, { wins: number; comparisons: number }> = {};
  for (const r of ratings) {
    stats[r.candidateA] = stats[r.candidateA] ?? { wins: 0, comparisons: 0 };
    stats[r.candidateB] = stats[r.candidateB] ?? { wins: 0, comparisons: 0 };
    stats[r.candidateA].comparisons += 1;
    stats[r.candidateB].comparisons += 1;
    if (r.winner === "A") stats[r.candidateA].wins += 1;
    if (r.winner === "B") stats[r.candidateB].wins += 1;
  }

  const leaderboard = Object.entries(stats)
    .map(([candidateId, s]) => ({
      candidateId,
      wins: s.wins,
      comparisons: s.comparisons,
      winRate: s.comparisons > 0 ? Math.round((s.wins / s.comparisons) * 100) : 0,
    }))
    .sort((a, b) => b.winRate - a.winRate || b.wins - a.wins);

  return NextResponse.json({
    totalVotes: ratings.length,
    leaderboard,
    recentRatings: ratings.slice(0, 15),
  });
}

export async function POST(request: NextRequest) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = createVoteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid voice evaluation vote", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  if (parsed.data.childId) {
    const child = await verifyChildOwnership(parsed.data.childId, session.user.id);
    if (!child) {
      return NextResponse.json({ error: "Child not found" }, { status: 404 });
    }
  }

  const db = getDb();
  const [created] = await db
    .insert(voiceEvalRating)
    .values({
      id: crypto.randomUUID(),
      parentUserId: session.user.id,
      childId: parsed.data.childId ?? null,
      promptKey: parsed.data.promptKey,
      candidateA: parsed.data.candidateA,
      candidateB: parsed.data.candidateB,
      winner: parsed.data.winner,
      warmthNote: parsed.data.warmthNote?.trim() ?? "",
    })
    .returning();

  return NextResponse.json({ rating: created }, { status: 201 });
}
