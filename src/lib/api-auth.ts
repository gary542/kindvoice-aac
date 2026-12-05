import { headers } from "next/headers";
import { and, eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { getDb, childProfile, type ChildProfileRow } from "@/db";

export async function getAuthenticatedSession() {
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  return session;
}

export async function verifyChildOwnership(
  childId: string,
  userId: string
): Promise<ChildProfileRow | null> {
  const db = getDb();
  const [child] = await db
    .select()
    .from(childProfile)
    .where(
      and(eq(childProfile.id, childId), eq(childProfile.parentUserId, userId))
    )
    .limit(1);
  return child ?? null;
}
