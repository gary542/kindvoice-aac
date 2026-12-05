import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedSession } from "@/lib/api-auth";
import { createSeededChildProfile } from "@/lib/child-seed";

const createChildSchema = z.object({
  name: z.string().min(1).max(60),
  age: z.number().int().min(1).max(25).optional(),
  avatarColor: z.string().max(20).optional(),
  voiceLocale: z.enum(["en-GB", "en-US"]).optional(),
  gridCols: z.number().int().min(2).max(6).optional(),
  phonicsPhase: z.number().int().min(1).max(5).optional(),
});

export async function POST(request: NextRequest) {
  const session = await getAuthenticatedSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = createChildSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid child profile details", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const child = await createSeededChildProfile({
    parentUserId: session.user.id,
    ...parsed.data,
  });

  return NextResponse.json({ child }, { status: 201 });
}
