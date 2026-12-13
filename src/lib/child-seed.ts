import crypto from "crypto";
import { eq } from "drizzle-orm";
import {
  getDb,
  childProfile,
  aacTile,
  visualSchedule,
  diaryEntry,
  type ChildProfileRow,
} from "@/db";
import { DEFAULT_AAC_TILES, DEFAULT_SCHEDULES } from "@/data/aac-defaults";
import { getDefaultTileAudioSpec } from "@/data/static-audio-catalog";

export async function createSeededChildProfile(params: {
  parentUserId: string;
  name: string;
  age?: number;
  avatarColor?: string;
  voiceLocale?: string;
  gridCols?: number;
  phonicsPhase?: number;
}): Promise<ChildProfileRow> {
  const db = getDb();
  const childId = crypto.randomUUID();

  const [created] = await db
    .insert(childProfile)
    .values({
      id: childId,
      parentUserId: params.parentUserId,
      name: params.name.trim() || "My Child",
      age: params.age ?? 8,
      avatarColor: params.avatarColor ?? "#1F6F78",
      voiceLocale: params.voiceLocale ?? "en-GB",
      gridCols: params.gridCols ?? 4,
      phonicsPhase: params.phonicsPhase ?? 2,
      isActive: true,
    })
    .returning();

  // Seed default Fitzgerald Key Core + Fringe + Quick-Fire AAC tiles with static Eve audio paths
  await db.insert(aacTile).values(
    DEFAULT_AAC_TILES.map((t) => {
      const audioSpec = getDefaultTileAudioSpec(t.spokenText);
      return {
        id: crypto.randomUUID(),
        childId,
        boardKey: t.boardKey,
        label: t.label,
        spokenText: t.spokenText,
        spokenTextOverride: audioSpec.spokenTextOverride,
        partOfSpeech: t.partOfSpeech,
        symbolKey: t.symbolKey,
        audioPath: audioSpec.audioPath,
        targetBoard: t.targetBoard ?? null,
        position: t.position,
        isCorePinned: t.isCorePinned ?? false,
        isHidden: false,
      };
    })
  );

  // Seed default First-Then board & visual routines
  await db.insert(visualSchedule).values(
    DEFAULT_SCHEDULES.map((s) => ({
      id: crypto.randomUUID(),
      childId,
      title: s.title,
      kind: s.kind,
      stepsJson: s.steps,
      isActive: s.isActive,
    }))
  );

  // Seed one friendly Weekend News starter card so the diary is welcoming from day one
  const todayIso = new Date().toISOString().slice(0, 10);
  await db.insert(diaryEntry).values({
    id: crypto.randomUUID(),
    childId,
    entryDate: todayIso,
    title: "My Weekend Adventures",
    storyText:
      "At the weekend we spent cosy time together and did my favourite things. Mum and Dad can add our real weekend photos here so I can show my teacher on Monday!",
    symbolKey: "swing",
    feeling: "happy",
    category: "weekend",
    isFavorite: true,
  });

  return created;
}

export async function ensureParentHasChild(
  parentUserId: string,
  parentName?: string | null
): Promise<ChildProfileRow[]> {
  const db = getDb();
  const existing = await db
    .select()
    .from(childProfile)
    .where(eq(childProfile.parentUserId, parentUserId));

  if (existing.length > 0) {
    return existing;
  }

  const firstName = parentName?.split(" ")[0]
    ? `${parentName.split(" ")[0]}'s Child`
    : "My Child";
  const seeded = await createSeededChildProfile({
    parentUserId,
    name: firstName,
    age: 8,
  });
  return [seeded];
}
