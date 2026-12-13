import {
  pgTable,
  text,
  integer,
  boolean,
  real,
  timestamp,
  jsonb,
  index,
} from "drizzle-orm/pg-core";

// ── Better Auth Tables ──────────────────────────────────────────────────────

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").default(false).notNull(),
  image: text("image"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_id_idx").on(t.userId)]
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [index("account_user_id_idx").on(t.userId)]
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)]
);

// ── KindVoice AAC & Phonics Application Tables ──────────────────────────────

export interface ScheduleStep {
  id: string;
  label: string;
  symbolKey: string;
  imagePathname?: string | null;
  completed: boolean;
  durationSec?: number;
}

export interface CustomCalmItem {
  id: string;
  label: string;
  spoken: string;
  symbolKey?: string;
}

export interface CustomPhonicsWord {
  id: string;
  word: string;
  phase: 2 | 3 | 4 | 5;
  chunks: string[];
  symbolKey: string;
  hint: string;
}

export interface CustomPhonicsCard {
  key: string;
  phase: 2 | 3 | 4 | 5;
  grapheme: string;
  exampleWord: string;
  spokenPrompt: string;
  symbolKey: string;
  color: string;
  isDigraph?: boolean;
}

export interface ChildCustomConfig {
  sosCards?: Array<{ id: string; label: string; spoken: string }>;
  zoneStrategies?: Record<string, CustomCalmItem[]>;
  sensoryComforts?: CustomCalmItem[];
  waitingIdeas?: string[];
  customPhonicsWords?: CustomPhonicsWord[];
  hiddenPhonicsWords?: string[];
  customPhonicsCards?: CustomPhonicsCard[];
  hiddenPhonicsCards?: string[];
}

export const childProfile = pgTable(
  "child_profile",
  {
    id: text("id").primaryKey(),
    parentUserId: text("parent_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    age: integer("age").default(8).notNull(),
    avatarColor: text("avatar_color").default("#1F6F78").notNull(),
    avatarIcon: text("avatar_icon").default("star").notNull(),
    parentPin: text("parent_pin").default("1234").notNull(),
    voiceLocale: text("voice_locale").default("en-US").notNull(),
    voiceName: text("voice_name"),
    voiceEngine: text("voice_engine").default("device").notNull(),
    voicePersona: text("voice_persona").default("warm-us-gentle").notNull(),
    voiceRate: real("voice_rate").default(0.92).notNull(),
    voicePitch: real("voice_pitch").default(1.04).notNull(),
    gridCols: integer("grid_cols").default(4).notNull(),
    sensoryTheme: text("sensory_theme").default("calm").notNull(),
    fitzgeraldKey: boolean("fitzgerald_key").default(true).notNull(),
    motorPlanningLock: boolean("motor_planning_lock").default(true).notNull(),
    reducedMotion: boolean("reduced_motion").default(false).notNull(),
    tapDelayMs: integer("tap_delay_ms").default(250).notNull(),
    scanningEnabled: boolean("scanning_enabled").default(false).notNull(),
    scanningSpeedMs: integer("scanning_speed_ms").default(1800).notNull(),
    phonicsPhase: integer("phonics_phase").default(2).notNull(),
    passportAbout: text("passport_about")
      .default(
        "I communicate using pictures, symbols, and my KindVoice board. Please give me extra time to tap my answer."
      )
      .notNull(),
    passportTriggers: text("passport_triggers")
      .default("Sudden loud noises, unexpected changes to routine, crowded spaces.")
      .notNull(),
    passportCalmers: text("passport_calmers")
      .default("Ear defenders, quiet corner, First-Then visual board, deep breathing.")
      .notNull(),
    passportEmergency: text("passport_emergency").default("").notNull(),
    customConfigJson: jsonb("custom_config_json").$type<ChildCustomConfig | null>(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [index("child_profile_parent_idx").on(t.parentUserId)]
);

export const aacTile = pgTable(
  "aac_tile",
  {
    id: text("id").primaryKey(),
    childId: text("child_id")
      .notNull()
      .references(() => childProfile.id, { onDelete: "cascade" }),
    boardKey: text("board_key").default("core").notNull(),
    label: text("label").notNull(),
    spokenText: text("spoken_text").notNull(),
    spokenTextOverride: text("spoken_text_override"),
    partOfSpeech: text("part_of_speech").default("noun").notNull(),
    symbolKey: text("symbol_key").default("sparkles").notNull(),
    imagePathname: text("image_pathname"),
    audioPathname: text("audio_pathname"),
    audioPath: text("audio_path"),
    targetBoard: text("target_board"),
    position: integer("position").default(0).notNull(),
    isCorePinned: boolean("is_core_pinned").default(false).notNull(),
    isHidden: boolean("is_hidden").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("aac_tile_child_board_idx").on(t.childId, t.boardKey)]
);

export const visualSchedule = pgTable(
  "visual_schedule",
  {
    id: text("id").primaryKey(),
    childId: text("child_id")
      .notNull()
      .references(() => childProfile.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    kind: text("kind").default("schedule").notNull(),
    stepsJson: jsonb("steps_json").$type<ScheduleStep[]>().notNull(),
    isActive: boolean("is_active").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [index("visual_schedule_child_idx").on(t.childId)]
);

export const phonicsProgress = pgTable(
  "phonics_progress",
  {
    id: text("id").primaryKey(),
    childId: text("child_id")
      .notNull()
      .references(() => childProfile.id, { onDelete: "cascade" }),
    phase: integer("phase").notNull(),
    itemKey: text("item_key").notNull(),
    attempts: integer("attempts").default(0).notNull(),
    successes: integer("successes").default(0).notNull(),
    mastered: boolean("mastered").default(false).notNull(),
    lastPracticedAt: timestamp("last_practiced_at").defaultNow().notNull(),
  },
  (t) => [index("phonics_progress_child_idx").on(t.childId)]
);

export const communicationLog = pgTable(
  "communication_log",
  {
    id: text("id").primaryKey(),
    childId: text("child_id")
      .notNull()
      .references(() => childProfile.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(),
    summary: text("summary").notNull(),
    metadataJson: jsonb("metadata_json").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("communication_log_child_idx").on(t.childId)]
);

export const diaryEntry = pgTable(
  "diary_entry",
  {
    id: text("id").primaryKey(),
    childId: text("child_id")
      .notNull()
      .references(() => childProfile.id, { onDelete: "cascade" }),
    entryDate: text("entry_date").notNull(),
    title: text("title").notNull(),
    storyText: text("story_text").notNull(),
    photoPathname: text("photo_pathname"),
    audioPathname: text("audio_pathname"),
    symbolKey: text("symbol_key").default("sparkles").notNull(),
    feeling: text("feeling").default("happy").notNull(),
    category: text("category").default("weekend").notNull(),
    isFavorite: boolean("is_favorite").default(false).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [index("diary_entry_child_date_idx").on(t.childId, t.entryDate)]
);

export const voiceEvalRating = pgTable(
  "voice_eval_rating",
  {
    id: text("id").primaryKey(),
    parentUserId: text("parent_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    childId: text("child_id").references(() => childProfile.id, {
      onDelete: "set null",
    }),
    promptKey: text("prompt_key").notNull(),
    candidateA: text("candidate_a").notNull(),
    candidateB: text("candidate_b").notNull(),
    winner: text("winner").notNull(),
    warmthNote: text("warmth_note").default("").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("voice_eval_rating_parent_idx").on(t.parentUserId)]
);

export const staticAudioClip = pgTable(
  "static_audio_clip",
  {
    id: text("id").primaryKey(),
    category: text("category").notNull(),
    lookupKey: text("lookup_key").notNull().unique(),
    displayText: text("display_text").notNull(),
    spokenText: text("spoken_text"),
    audioPath: text("audio_path"),
    voiceId: text("voice_id").notNull(),
    modelId: text("model_id").notNull(),
    charCount: integer("char_count").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [
    index("static_audio_clip_category_idx").on(t.category),
    index("static_audio_clip_lookup_idx").on(t.lookupKey),
  ]
);

export type ChildProfileRow = typeof childProfile.$inferSelect;
export type AacTileRow = typeof aacTile.$inferSelect;
export type VisualScheduleRow = typeof visualSchedule.$inferSelect;
export type PhonicsProgressRow = typeof phonicsProgress.$inferSelect;
export type CommunicationLogRow = typeof communicationLog.$inferSelect;
export type DiaryEntryRow = typeof diaryEntry.$inferSelect;
export type VoiceEvalRatingRow = typeof voiceEvalRating.$inferSelect;
export type StaticAudioClipRow = typeof staticAudioClip.$inferSelect;
