import { NextRequest, NextResponse } from "next/server";
import { asc, desc, eq } from "drizzle-orm";
import { getAuthenticatedSession } from "@/lib/api-auth";
import { ensureParentHasChild } from "@/lib/child-seed";
import {
  getDb,
  aacTile,
  visualSchedule,
  phonicsProgress,
  communicationLog,
  diaryEntry,
} from "@/db";

export async function GET(request: NextRequest) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const children = await ensureParentHasChild(
    session.user.id,
    session.user.name
  );
  const requestedChildId = request.nextUrl.searchParams.get("childId");
  const activeChild =
    children.find((c) => c.id === requestedChildId) ??
    children.find((c) => c.isActive) ??
    children[0];

  const db = getDb();
  const [tiles, schedules, phonics, logs, diaryEntries] = await Promise.all([
    db
      .select()
      .from(aacTile)
      .where(eq(aacTile.childId, activeChild.id))
      .orderBy(asc(aacTile.boardKey), asc(aacTile.position)),
    db
      .select()
      .from(visualSchedule)
      .where(eq(visualSchedule.childId, activeChild.id))
      .orderBy(asc(visualSchedule.createdAt)),
    db
      .select()
      .from(phonicsProgress)
      .where(eq(phonicsProgress.childId, activeChild.id)),
    db
      .select()
      .from(communicationLog)
      .where(eq(communicationLog.childId, activeChild.id))
      .orderBy(desc(communicationLog.createdAt))
      .limit(40),
    db
      .select()
      .from(diaryEntry)
      .where(eq(diaryEntry.childId, activeChild.id))
      .orderBy(desc(diaryEntry.entryDate), desc(diaryEntry.createdAt)),
  ]);

  return NextResponse.json({
    parent: {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
    },
    children,
    activeChild,
    tiles,
    schedules,
    phonicsProgress: phonics,
    logs,
    diaryEntries,
  });
}
