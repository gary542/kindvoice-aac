import type { ScheduleStep } from "@/db/schema";

export type PartOfSpeech =
  | "pronoun"
  | "verb"
  | "adjective"
  | "noun"
  | "social"
  | "question"
  | "urgent"
  | "folder";

export interface SeedTile {
  boardKey: string;
  label: string;
  spokenText: string;
  partOfSpeech: PartOfSpeech;
  symbolKey: string;
  targetBoard?: string;
  position: number;
  isCorePinned?: boolean;
}

export interface BoardMeta {
  key: string;
  title: string;
  subtitle: string;
  symbolKey: string;
  accent: string;
}

export const BOARD_METADATA: BoardMeta[] = [
  {
    key: "core",
    title: "Core Words",
    subtitle: "Everyday words in consistent spots",
    symbolKey: "home-board",
    accent: "#1F6F78",
  },
  {
    key: "quickfire",
    title: "Quick Phrases",
    subtitle: "One-tap full sentences",
    symbolKey: "bolt",
    accent: "#B83B5E",
  },
  {
    key: "food",
    title: "Food & Drink",
    subtitle: "Snacks, meals & drinks",
    symbolKey: "apple",
    accent: "#D97706",
  },
  {
    key: "feelings",
    title: "Feelings",
    subtitle: "How I feel right now",
    symbolKey: "heart",
    accent: "#2563EB",
  },
  {
    key: "play",
    title: "Play & Fun",
    subtitle: "Toys, games & favourites",
    symbolKey: "puzzle",
    accent: "#7C3AED",
  },
  {
    key: "people",
    title: "People",
    subtitle: "Family, teachers & friends",
    symbolKey: "users",
    accent: "#0D9488",
  },
  {
    key: "places",
    title: "Places",
    subtitle: "Home, school & out",
    symbolKey: "map-pin",
    accent: "#059669",
  },
  {
    key: "school",
    title: "School",
    subtitle: "Classroom & learning",
    symbolKey: "school",
    accent: "#4F46E5",
  },
];

// Fitzgerald Key clinical color-coding — calm low-arousal daylight + high-contrast + dark-calm
export const FITZGERALD_STYLES: Record<
  PartOfSpeech,
  {
    name: string;
    calm: { bg: string; border: string; text: string; badge: string };
    highContrast: { bg: string; border: string; text: string; badge: string };
    darkCalm: { bg: string; border: string; text: string; badge: string };
  }
> = {
  pronoun: {
    name: "Pronouns (People)",
    calm: { bg: "#FEF6D8", border: "#D99B16", text: "#3B2B04", badge: "#F5C451" },
    highContrast: { bg: "#FFF200", border: "#000000", text: "#000000", badge: "#000000" },
    darkCalm: { bg: "#3B3117", border: "#D4A438", text: "#FEF3C7", badge: "#D4A438" },
  },
  verb: {
    name: "Verbs (Actions)",
    calm: { bg: "#DFF7E5", border: "#2A9D58", text: "#0E331D", badge: "#52C47B" },
    highContrast: { bg: "#B7F7C8", border: "#000000", text: "#000000", badge: "#000000" },
    darkCalm: { bg: "#173524", border: "#48B570", text: "#DCFCE7", badge: "#48B570" },
  },
  adjective: {
    name: "Describing & Feelings",
    calm: { bg: "#E0EFFE", border: "#3B82F6", text: "#0F2952", badge: "#60A5FA" },
    highContrast: { bg: "#BAE0FF", border: "#000000", text: "#000000", badge: "#000000" },
    darkCalm: { bg: "#172B47", border: "#60A5FA", text: "#DBEAFE", badge: "#60A5FA" },
  },
  noun: {
    name: "Nouns (Things)",
    calm: { bg: "#FFEDD8", border: "#E07A22", text: "#431D05", badge: "#F59E42" },
    highContrast: { bg: "#FFD29D", border: "#000000", text: "#000000", badge: "#000000" },
    darkCalm: { bg: "#3D2614", border: "#EA8B3B", text: "#FFEDD5", badge: "#EA8B3B" },
  },
  social: {
    name: "Social & Replies",
    calm: { bg: "#FCE4F0", border: "#D64E8B", text: "#4A0F2C", badge: "#EC76A9" },
    highContrast: { bg: "#FFC2E2", border: "#000000", text: "#000000", badge: "#000000" },
    darkCalm: { bg: "#3F1B2F", border: "#E0699E", text: "#FCE7F3", badge: "#E0699E" },
  },
  question: {
    name: "Questions & Little Words",
    calm: { bg: "#EDE6FE", border: "#7C52D9", text: "#261254", badge: "#A280F0" },
    highContrast: { bg: "#DFCEFF", border: "#000000", text: "#000000", badge: "#000000" },
    darkCalm: { bg: "#2B1E47", border: "#A280F0", text: "#EDE9FE", badge: "#A280F0" },
  },
  urgent: {
    name: "Urgent / SOS",
    calm: { bg: "#FDE2DF", border: "#C84630", text: "#4E1108", badge: "#E05B45" },
    highContrast: { bg: "#FFB8B0", border: "#000000", text: "#000000", badge: "#000000" },
    darkCalm: { bg: "#491914", border: "#E86651", text: "#FEE2E2", badge: "#E86651" },
  },
  folder: {
    name: "Topic Folders",
    calm: { bg: "#E6F3F2", border: "#1F6F78", text: "#10353B", badge: "#2F8F9D" },
    highContrast: { bg: "#D4F5F2", border: "#000000", text: "#000000", badge: "#000000" },
    darkCalm: { bg: "#14353A", border: "#3CA6B5", text: "#CCFBF1", badge: "#3CA6B5" },
  },
};

// WordPower-inspired smart next-word predictions (reduces effort & teaches natural grammar)
export const SMART_PREDICTIONS: Record<string, string[]> = {
  i: ["want", "need", "like", "feel", "don't want", "am"],
  want: ["more", "water", "snack", "play", "tablet", "break", "outside", "hug"],
  need: ["help", "toilet", "break", "water", "ear defenders", "quiet"],
  like: ["this", "music", "play", "park", "you", "snack"],
  "don't want": ["this", "food", "loud", "go", "stop"],
  feel: ["happy", "sad", "angry", "scared", "tired", "hurt", "calm"],
  go: ["toilet", "home", "outside", "park", "school", "bed"],
  more: ["please", "water", "snack", "music", "play"],
  help: ["please", "me", "open", "toilet"],
  stop: ["please", "now", "too loud"],
  my: ["tummy", "head", "ears", "tablet", "turn"],
  can: ["I", "we", "you"],
  where: ["is", "mum", "dad", "tablet", "toilet"],
};

// Default curated tiles seeded for every new child profile (Core + Fringe + Quick-Fire)
export const DEFAULT_AAC_TILES: SeedTile[] = [
  // ── CORE BOARD (LAMP Motor-Planning Friendly Fixed Positions) ──
  { boardKey: "core", label: "I", spokenText: "I", partOfSpeech: "pronoun", symbolKey: "me", position: 0, isCorePinned: true },
  { boardKey: "core", label: "want", spokenText: "want", partOfSpeech: "verb", symbolKey: "hand-reach", position: 1, isCorePinned: true },
  { boardKey: "core", label: "more", spokenText: "more", partOfSpeech: "adjective", symbolKey: "plus-circle", position: 2, isCorePinned: true },
  { boardKey: "core", label: "help", spokenText: "help please", partOfSpeech: "urgent", symbolKey: "life-buoy", position: 3, isCorePinned: true },

  { boardKey: "core", label: "you", spokenText: "you", partOfSpeech: "pronoun", symbolKey: "point-you", position: 4, isCorePinned: true },
  { boardKey: "core", label: "need", spokenText: "need", partOfSpeech: "verb", symbolKey: "star-hand", position: 5, isCorePinned: true },
  { boardKey: "core", label: "stop", spokenText: "stop please", partOfSpeech: "urgent", symbolKey: "stop-hand", position: 6, isCorePinned: true },
  { boardKey: "core", label: "yes", spokenText: "yes", partOfSpeech: "social", symbolKey: "check-yes", position: 7, isCorePinned: true },

  { boardKey: "core", label: "don't want", spokenText: "don't want", partOfSpeech: "verb", symbolKey: "no-want", position: 8, isCorePinned: true },
  { boardKey: "core", label: "go", spokenText: "go", partOfSpeech: "verb", symbolKey: "arrow-go", position: 9, isCorePinned: true },
  { boardKey: "core", label: "finished", spokenText: "all finished", partOfSpeech: "social", symbolKey: "flag-done", position: 10, isCorePinned: true },
  { boardKey: "core", label: "no", spokenText: "no", partOfSpeech: "social", symbolKey: "cross-no", position: 11, isCorePinned: true },

  { boardKey: "core", label: "like", spokenText: "like", partOfSpeech: "verb", symbolKey: "thumbs-up", position: 12, isCorePinned: true },
  { boardKey: "core", label: "feel", spokenText: "feel", partOfSpeech: "verb", symbolKey: "heart", position: 13, isCorePinned: true },
  { boardKey: "core", label: "toilet", spokenText: "I need the toilet", partOfSpeech: "noun", symbolKey: "toilet", position: 14, isCorePinned: true },
  { boardKey: "core", label: "please", spokenText: "please", partOfSpeech: "social", symbolKey: "hands-please", position: 15, isCorePinned: true },

  { boardKey: "core", label: "break", spokenText: "I need a break", partOfSpeech: "urgent", symbolKey: "pause-break", position: 16, isCorePinned: true },
  { boardKey: "core", label: "wait", spokenText: "wait", partOfSpeech: "verb", symbolKey: "clock-wait", position: 17, isCorePinned: true },
  { boardKey: "core", label: "thank you", spokenText: "thank you", partOfSpeech: "social", symbolKey: "smile-thanks", position: 18, isCorePinned: true },
  { boardKey: "core", label: "different", spokenText: "something different", partOfSpeech: "adjective", symbolKey: "shuffle", position: 19, isCorePinned: true },

  // Topic folders at bottom of Core board
  { boardKey: "core", label: "Food & Drink", spokenText: "Food and drink", partOfSpeech: "folder", symbolKey: "apple", targetBoard: "food", position: 20 },
  { boardKey: "core", label: "Feelings", spokenText: "Feelings", partOfSpeech: "folder", symbolKey: "heart", targetBoard: "feelings", position: 21 },
  { boardKey: "core", label: "Play & Fun", spokenText: "Play and fun", partOfSpeech: "folder", symbolKey: "puzzle", targetBoard: "play", position: 22 },
  { boardKey: "core", label: "Quick Phrases", spokenText: "Quick phrases", partOfSpeech: "folder", symbolKey: "bolt", targetBoard: "quickfire", position: 23 },

  // ── QUICK-FIRE FULL PHRASES (TD Snap inspired) ──
  { boardKey: "quickfire", label: "I need help", spokenText: "I need help please", partOfSpeech: "urgent", symbolKey: "life-buoy", position: 0 },
  { boardKey: "quickfire", label: "It's too loud", spokenText: "It is too loud. I need ear defenders.", partOfSpeech: "urgent", symbolKey: "ear-loud", position: 1 },
  { boardKey: "quickfire", label: "I need a break", spokenText: "I need a quiet break please", partOfSpeech: "urgent", symbolKey: "pause-break", position: 2 },
  { boardKey: "quickfire", label: "Toilet please", spokenText: "I need to go to the toilet please", partOfSpeech: "urgent", symbolKey: "toilet", position: 3 },
  { boardKey: "quickfire", label: "Something hurts", spokenText: "Something hurts on my body", partOfSpeech: "urgent", symbolKey: "bandage", position: 4 },
  { boardKey: "quickfire", label: "I want a hug", spokenText: "I would like a hug please", partOfSpeech: "social", symbolKey: "hug", position: 5 },
  { boardKey: "quickfire", label: "Leave me space", spokenText: "Please give me some space", partOfSpeech: "social", symbolKey: "space", position: 6 },
  { boardKey: "quickfire", label: "My turn next", spokenText: "It is my turn next please", partOfSpeech: "social", symbolKey: "hand-reach", position: 7 },
  { boardKey: "quickfire", label: "I'm hungry", spokenText: "I am hungry. Can I have a snack?", partOfSpeech: "noun", symbolKey: "apple", position: 8 },
  { boardKey: "quickfire", label: "I'm thirsty", spokenText: "I am thirsty. Can I have a drink of water?", partOfSpeech: "noun", symbolKey: "water", position: 9 },
  { boardKey: "quickfire", label: "I want to go home", spokenText: "I want to go home please", partOfSpeech: "noun", symbolKey: "home-board", position: 10 },
  { boardKey: "quickfire", label: "Hello!", spokenText: "Hello! Nice to see you.", partOfSpeech: "social", symbolKey: "wave", position: 11 },

  // ── FOOD & DRINK ──
  { boardKey: "food", label: "water", spokenText: "water", partOfSpeech: "noun", symbolKey: "water", position: 0 },
  { boardKey: "food", label: "juice", spokenText: "juice", partOfSpeech: "noun", symbolKey: "juice", position: 1 },
  { boardKey: "food", label: "milk", spokenText: "milk", partOfSpeech: "noun", symbolKey: "milk", position: 2 },
  { boardKey: "food", label: "snack", spokenText: "snack", partOfSpeech: "noun", symbolKey: "cookie", position: 3 },
  { boardKey: "food", label: "apple", spokenText: "apple", partOfSpeech: "noun", symbolKey: "apple", position: 4 },
  { boardKey: "food", label: "banana", spokenText: "banana", partOfSpeech: "noun", symbolKey: "banana", position: 5 },
  { boardKey: "food", label: "toast", spokenText: "toast", partOfSpeech: "noun", symbolKey: "bread", position: 6 },
  { boardKey: "food", label: "pasta", spokenText: "pasta", partOfSpeech: "noun", symbolKey: "bowl", position: 7 },
  { boardKey: "food", label: "crisps", spokenText: "crisps", partOfSpeech: "noun", symbolKey: "snack-bag", position: 8 },
  { boardKey: "food", label: "biscuit", spokenText: "biscuit", partOfSpeech: "noun", symbolKey: "cookie", position: 9 },
  { boardKey: "food", label: "yummy", spokenText: "yummy", partOfSpeech: "adjective", symbolKey: "smile-thanks", position: 10 },
  { boardKey: "food", label: "all done", spokenText: "I am full and all done", partOfSpeech: "social", symbolKey: "flag-done", position: 11 },

  // ── FEELINGS ──
  { boardKey: "feelings", label: "happy", spokenText: "I feel happy", partOfSpeech: "adjective", symbolKey: "face-happy", position: 0 },
  { boardKey: "feelings", label: "calm", spokenText: "I feel calm and ready", partOfSpeech: "adjective", symbolKey: "leaf-calm", position: 1 },
  { boardKey: "feelings", label: "sad", spokenText: "I feel sad", partOfSpeech: "adjective", symbolKey: "face-sad", position: 2 },
  { boardKey: "feelings", label: "angry", spokenText: "I feel angry", partOfSpeech: "adjective", symbolKey: "face-angry", position: 3 },
  { boardKey: "feelings", label: "scared", spokenText: "I feel scared", partOfSpeech: "adjective", symbolKey: "face-scared", position: 4 },
  { boardKey: "feelings", label: "overwhelmed", spokenText: "I feel overwhelmed. Too much is happening.", partOfSpeech: "urgent", symbolKey: "ear-loud", position: 5 },
  { boardKey: "feelings", label: "tired", spokenText: "I feel tired", partOfSpeech: "adjective", symbolKey: "moon-sleep", position: 6 },
  { boardKey: "feelings", label: "excited", spokenText: "I feel excited", partOfSpeech: "adjective", symbolKey: "sparkles", position: 7 },
  { boardKey: "feelings", label: "hurt", spokenText: "I am hurt", partOfSpeech: "urgent", symbolKey: "bandage", position: 8 },
  { boardKey: "feelings", label: "too hot", spokenText: "I am too hot", partOfSpeech: "adjective", symbolKey: "sun", position: 9 },
  { boardKey: "feelings", label: "too cold", spokenText: "I am too cold", partOfSpeech: "adjective", symbolKey: "snowflake", position: 10 },
  { boardKey: "feelings", label: "love you", spokenText: "I love you", partOfSpeech: "social", symbolKey: "heart", position: 11 },

  // ── PLAY & FUN ──
  { boardKey: "play", label: "tablet", spokenText: "tablet", partOfSpeech: "noun", symbolKey: "tablet", position: 0 },
  { boardKey: "play", label: "music", spokenText: "music", partOfSpeech: "noun", symbolKey: "music", position: 1 },
  { boardKey: "play", label: "book", spokenText: "book", partOfSpeech: "noun", symbolKey: "book", position: 2 },
  { boardKey: "play", label: "bubbles", spokenText: "bubbles", partOfSpeech: "noun", symbolKey: "sparkles", position: 3 },
  { boardKey: "play", label: "blocks", spokenText: "building blocks", partOfSpeech: "noun", symbolKey: "blocks", position: 4 },
  { boardKey: "play", label: "swing", spokenText: "swing", partOfSpeech: "noun", symbolKey: "swing", position: 5 },
  { boardKey: "play", label: "trampoline", spokenText: "trampoline", partOfSpeech: "noun", symbolKey: "bounce", position: 6 },
  { boardKey: "play", label: "draw", spokenText: "draw and colour", partOfSpeech: "verb", symbolKey: "pencil", position: 7 },
  { boardKey: "play", label: "ball", spokenText: "ball", partOfSpeech: "noun", symbolKey: "ball", position: 8 },
  { boardKey: "play", label: "puzzle", spokenText: "puzzle", partOfSpeech: "noun", symbolKey: "puzzle", position: 9 },
  { boardKey: "play", label: "TV", spokenText: "watch TV", partOfSpeech: "noun", symbolKey: "tv", position: 10 },
  { boardKey: "play", label: "outside", spokenText: "play outside", partOfSpeech: "noun", symbolKey: "tree", position: 11 },

  // ── PEOPLE ──
  { boardKey: "people", label: "Mum", spokenText: "Mum", partOfSpeech: "pronoun", symbolKey: "person-mum", position: 0 },
  { boardKey: "people", label: "Dad", spokenText: "Dad", partOfSpeech: "pronoun", symbolKey: "person-dad", position: 1 },
  { boardKey: "people", label: "Teacher", spokenText: "Teacher", partOfSpeech: "pronoun", symbolKey: "school", position: 2 },
  { boardKey: "people", label: "Friend", spokenText: "my friend", partOfSpeech: "pronoun", symbolKey: "users", position: 3 },
  { boardKey: "people", label: "Brother", spokenText: "brother", partOfSpeech: "pronoun", symbolKey: "me", position: 4 },
  { boardKey: "people", label: "Sister", spokenText: "sister", partOfSpeech: "pronoun", symbolKey: "me", position: 5 },
  { boardKey: "people", label: "Grandma", spokenText: "Grandma", partOfSpeech: "pronoun", symbolKey: "heart", position: 6 },
  { boardKey: "people", label: "Grandad", spokenText: "Grandad", partOfSpeech: "pronoun", symbolKey: "heart", position: 7 },

  // ── PLACES ──
  { boardKey: "places", label: "Home", spokenText: "home", partOfSpeech: "noun", symbolKey: "home-board", position: 0 },
  { boardKey: "places", label: "School", spokenText: "school", partOfSpeech: "noun", symbolKey: "school", position: 1 },
  { boardKey: "places", label: "Park", spokenText: "the park", partOfSpeech: "noun", symbolKey: "tree", position: 2 },
  { boardKey: "places", label: "Bedroom", spokenText: "my bedroom", partOfSpeech: "noun", symbolKey: "bed", position: 3 },
  { boardKey: "places", label: "Car", spokenText: "the car", partOfSpeech: "noun", symbolKey: "car", position: 4 },
  { boardKey: "places", label: "Shop", spokenText: "the shop", partOfSpeech: "noun", symbolKey: "bag", position: 5 },
  { boardKey: "places", label: "Bath", spokenText: "bath time", partOfSpeech: "noun", symbolKey: "water", position: 6 },
  { boardKey: "places", label: "Quiet Corner", spokenText: "the quiet corner", partOfSpeech: "noun", symbolKey: "leaf-calm", position: 7 },

  // ── SCHOOL ──
  { boardKey: "school", label: "Listen", spokenText: "listen", partOfSpeech: "verb", symbolKey: "ear-listen", position: 0 },
  { boardKey: "school", label: "Read", spokenText: "read", partOfSpeech: "verb", symbolKey: "book", position: 1 },
  { boardKey: "school", label: "Write", spokenText: "write", partOfSpeech: "verb", symbolKey: "pencil", position: 2 },
  { boardKey: "school", label: "Lunch", spokenText: "lunch time", partOfSpeech: "noun", symbolKey: "apple", position: 3 },
  { boardKey: "school", label: "Playtime", spokenText: "playtime", partOfSpeech: "noun", symbolKey: "swing", position: 4 },
  { boardKey: "school", label: "Home time", spokenText: "is it home time?", partOfSpeech: "question", symbolKey: "home-board", position: 5 },
  { boardKey: "school", label: "Ear defenders", spokenText: "I need my ear defenders", partOfSpeech: "urgent", symbolKey: "headphones", position: 6 },
  { boardKey: "school", label: "Don't understand", spokenText: "I don't understand. Please show me.", partOfSpeech: "question", symbolKey: "help-circle", position: 7 },
];

export const DEFAULT_SCHEDULES: Array<{
  title: string;
  kind: "first-then" | "schedule";
  isActive: boolean;
  steps: ScheduleStep[];
}> = [
  {
    title: "First – Then Board",
    kind: "first-then",
    isActive: true,
    steps: [
      { id: "ft-first", label: "Phonics & Reading", symbolKey: "book", completed: false, durationSec: 300 },
      { id: "ft-then", label: "Tablet Time", symbolKey: "tablet", completed: false, durationSec: 600 },
    ],
  },
  {
    title: "Morning Routine",
    kind: "schedule",
    isActive: true,
    steps: [
      { id: "m1", label: "Wake up & stretch", symbolKey: "sun", completed: false, durationSec: 120 },
      { id: "m2", label: "Toilet", symbolKey: "toilet", completed: false, durationSec: 180 },
      { id: "m3", label: "Breakfast", symbolKey: "bread", completed: false, durationSec: 600 },
      { id: "m4", label: "Brush teeth", symbolKey: "sparkles", completed: false, durationSec: 120 },
      { id: "m5", label: "Get dressed", symbolKey: "me", completed: false, durationSec: 300 },
      { id: "m6", label: "Shoes & coat for school", symbolKey: "school", completed: false, durationSec: 180 },
    ],
  },
  {
    title: "Bedtime Wind-Down",
    kind: "schedule",
    isActive: false,
    steps: [
      { id: "b1", label: "Bath or wash", symbolKey: "water", completed: false, durationSec: 600 },
      { id: "b2", label: "Pyjamas on", symbolKey: "moon-sleep", completed: false, durationSec: 180 },
      { id: "b3", label: "Brush teeth", symbolKey: "sparkles", completed: false, durationSec: 120 },
      { id: "b4", label: "Calm story book", symbolKey: "book", completed: false, durationSec: 600 },
      { id: "b5", label: "Lights dim & sleep", symbolKey: "bed", completed: false },
    ],
  },
];
