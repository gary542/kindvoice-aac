export interface PhonicsItem {
  key: string;
  phase: 1 | 2 | 3 | 4 | 5;
  grapheme: string;
  /** Single clean sound cue (no repeated triple-letters that TTS spells out as a stutter) */
  pureSoundPrompt: string;
  exampleWord: string;
  mnemonic: string;
  /** Single natural card audio spoken once on tap (e.g. "m for milk", "p for park") */
  spokenPrompt: string;
  symbolKey: string;
  color: string;
  isDigraph?: boolean;
}

export interface PhonicsWord {
  word: string;
  phase: 2 | 3 | 4 | 5;
  /** Phoneme chunks for Elkonin sound boxes (e.g. ["sh", "i", "p"]) */
  chunks: string[];
  symbolKey: string;
  hint: string;
}

export interface EnvironmentalSound {
  key: string;
  label: string;
  spokenHint: string;
  soundCue: string;
  symbolKey: string;
  /** Web Audio synth preset so environmental sounds work offline with zero external MP3 dependencies */
  synthType: "rain" | "bird" | "bell" | "drum" | "cat" | "train" | "waves" | "clock";
}

export const PHONICS_PHASES_META = [
  {
    phase: 1 as const,
    title: "Phase 1: Listening & Sounds",
    shortTitle: "Phase 1",
    subtitle: "Environmental sounds, rhythm & tuning ears without speaking",
    accent: "#0D9488",
  },
  {
    phase: 2 as const,
    title: "Phase 2: First Letter Sounds",
    shortTitle: "Phase 2",
    subtitle: "Single-letter pure sounds (s, a, t, p, i, n...) & CVC words",
    accent: "#2563EB",
  },
  {
    phase: 3 as const,
    title: "Phase 3: Digraphs & Trigraphs",
    shortTitle: "Phase 3",
    subtitle: "Two or three letters fused into one colour-coded sound (sh, ch, ee, igh)",
    accent: "#7C3AED",
  },
  {
    phase: 4 as const,
    title: "Phase 4: Blends & Sound Boxes",
    shortTitle: "Phase 4",
    subtitle: "Adjacent consonants in Elkonin sound boxes (f-r-o-g, s-t-o-p, p-l-a-y)",
    accent: "#D97706",
  },
  {
    phase: 5 as const,
    title: "Phase 5: Alternative Spellings",
    shortTitle: "Phase 5",
    subtitle: "Same sound, different spellings (ai / ay / a-e, ee / ea, oa / ow)",
    accent: "#DB2777",
  },
];

export const PHASE_1_SOUNDS: EnvironmentalSound[] = [
  {
    key: "env:rain",
    label: "Gentle Rain",
    spokenHint: "Listen... pitter patter rain falling outside",
    soundCue: "shhh... pitter patter",
    symbolKey: "water",
    synthType: "rain",
  },
  {
    key: "env:bird",
    label: "Morning Bird",
    spokenHint: "Listen... a little bird singing tweet tweet",
    soundCue: "tweet tweet",
    symbolKey: "bird",
    synthType: "bird",
  },
  {
    key: "env:bell",
    label: "Soft Chime",
    spokenHint: "Listen... a calm chime ringing ding dong",
    soundCue: "ding... dong...",
    symbolKey: "bell",
    synthType: "bell",
  },
  {
    key: "env:drum",
    label: "Steady Drum",
    spokenHint: "Listen... a steady drum beat boom boom",
    soundCue: "boom, boom, boom",
    symbolKey: "music",
    synthType: "drum",
  },
  {
    key: "env:clock",
    label: "Ticking Clock",
    spokenHint: "Listen... a clock going tick tock",
    soundCue: "tick, tock, tick, tock",
    symbolKey: "clock-wait",
    synthType: "clock",
  },
  {
    key: "env:waves",
    label: "Calm Sea Waves",
    spokenHint: "Listen... soft sea waves whooshing on the beach",
    soundCue: "whoosh... splash...",
    symbolKey: "leaf-calm",
    synthType: "waves",
  },
];

export const PHONICS_ITEMS: PhonicsItem[] = [
  // ── PHASE 2: UK Letters & Sounds (Sets 1–5) ──
  { key: "p2:s", phase: 2, grapheme: "s", pureSoundPrompt: "s", exampleWord: "sun", mnemonic: "s for sun", spokenPrompt: "s for sun", symbolKey: "sun", color: "#2563EB" },
  { key: "p2:a", phase: 2, grapheme: "a", pureSoundPrompt: "a", exampleWord: "apple", mnemonic: "a for apple", spokenPrompt: "a for apple", symbolKey: "apple", color: "#DC2626" },
  { key: "p2:t", phase: 2, grapheme: "t", pureSoundPrompt: "t", exampleWord: "tree", mnemonic: "t for tree", spokenPrompt: "t for tree", symbolKey: "tree", color: "#059669" },
  { key: "p2:p", phase: 2, grapheme: "p", pureSoundPrompt: "p", exampleWord: "park", mnemonic: "p for park", spokenPrompt: "p for park", symbolKey: "park", color: "#D97706" },
  { key: "p2:i", phase: 2, grapheme: "i", pureSoundPrompt: "i", exampleWord: "in", mnemonic: "i for in", spokenPrompt: "i for in", symbolKey: "sparkles", color: "#DC2626" },
  { key: "p2:n", phase: 2, grapheme: "n", pureSoundPrompt: "n", exampleWord: "night", mnemonic: "n for night", spokenPrompt: "n for night", symbolKey: "moon-sleep", color: "#4F46E5" },
  { key: "p2:m", phase: 2, grapheme: "m", pureSoundPrompt: "m", exampleWord: "milk", mnemonic: "m for milk", spokenPrompt: "m for milk", symbolKey: "milk", color: "#0D9488" },
  { key: "p2:d", phase: 2, grapheme: "d", pureSoundPrompt: "d", exampleWord: "dog", mnemonic: "d for dog", spokenPrompt: "d for dog", symbolKey: "dog", color: "#9333EA" },
  { key: "p2:g", phase: 2, grapheme: "g", pureSoundPrompt: "g", exampleWord: "go", mnemonic: "g for go", spokenPrompt: "g for go", symbolKey: "arrow-go", color: "#059669" },
  { key: "p2:o", phase: 2, grapheme: "o", pureSoundPrompt: "o", exampleWord: "orange", mnemonic: "o for orange", spokenPrompt: "o for orange", symbolKey: "sun", color: "#DC2626" },
  { key: "p2:c", phase: 2, grapheme: "c", pureSoundPrompt: "c", exampleWord: "cat", mnemonic: "c for cat", spokenPrompt: "c for cat", symbolKey: "cat", color: "#EA580C" },
  { key: "p2:k", phase: 2, grapheme: "k", pureSoundPrompt: "k", exampleWord: "key", mnemonic: "k for key", spokenPrompt: "k for key", symbolKey: "star-hand", color: "#2563EB" },
  { key: "p2:e", phase: 2, grapheme: "e", pureSoundPrompt: "e", exampleWord: "egg", mnemonic: "e for egg", spokenPrompt: "e for egg", symbolKey: "bowl", color: "#DC2626" },
  { key: "p2:u", phase: 2, grapheme: "u", pureSoundPrompt: "u", exampleWord: "up", mnemonic: "u for up", spokenPrompt: "u for up", symbolKey: "arrow-go", color: "#DC2626" },
  { key: "p2:r", phase: 2, grapheme: "r", pureSoundPrompt: "r", exampleWord: "rain", mnemonic: "r for rain", spokenPrompt: "r for rain", symbolKey: "water", color: "#0284C7" },
  { key: "p2:h", phase: 2, grapheme: "h", pureSoundPrompt: "h", exampleWord: "hat", mnemonic: "h for hat", spokenPrompt: "h for hat", symbolKey: "home-board", color: "#7C3AED" },
  { key: "p2:b", phase: 2, grapheme: "b", pureSoundPrompt: "b", exampleWord: "ball", mnemonic: "b for ball", spokenPrompt: "b for ball", symbolKey: "ball", color: "#0D9488" },
  { key: "p2:f", phase: 2, grapheme: "f", pureSoundPrompt: "f", exampleWord: "fish", mnemonic: "f for fish", spokenPrompt: "f for fish", symbolKey: "fish", color: "#2563EB" },
  { key: "p2:l", phase: 2, grapheme: "l", pureSoundPrompt: "l", exampleWord: "leaf", mnemonic: "l for leaf", spokenPrompt: "l for leaf", symbolKey: "leaf-calm", color: "#16A34A" },

  // ── PHASE 3: UK Digraphs & Trigraphs (Fused Units) ──
  { key: "p3:ch", phase: 3, grapheme: "ch", pureSoundPrompt: "ch", exampleWord: "chair", mnemonic: "ch as in chair", spokenPrompt: "ch as in chair", symbolKey: "home-board", color: "#7C3AED", isDigraph: true },
  { key: "p3:sh", phase: 3, grapheme: "sh", pureSoundPrompt: "shhh", exampleWord: "ship", mnemonic: "sh as in ship", spokenPrompt: "shhh as in ship", symbolKey: "water", color: "#7C3AED", isDigraph: true },
  { key: "p3:th", phase: 3, grapheme: "th", pureSoundPrompt: "th", exampleWord: "thumb", mnemonic: "th as in thumb", spokenPrompt: "th as in thumb", symbolKey: "thumbs-up", color: "#7C3AED", isDigraph: true },
  { key: "p3:ng", phase: 3, grapheme: "ng", pureSoundPrompt: "ng", exampleWord: "ring", mnemonic: "ng as in swing", spokenPrompt: "ng as in swing", symbolKey: "swing", color: "#7C3AED", isDigraph: true },
  { key: "p3:ai", phase: 3, grapheme: "ai", pureSoundPrompt: "ay", exampleWord: "rain", mnemonic: "ai as in rain", spokenPrompt: "ay as in rain", symbolKey: "water", color: "#DB2777", isDigraph: true },
  { key: "p3:ee", phase: 3, grapheme: "ee", pureSoundPrompt: "ee", exampleWord: "tree", mnemonic: "ee as in tree", spokenPrompt: "ee as in tree", symbolKey: "tree", color: "#DB2777", isDigraph: true },
  { key: "p3:igh", phase: 3, grapheme: "igh", pureSoundPrompt: "eye", exampleWord: "night", mnemonic: "igh as in night", spokenPrompt: "eye as in night", symbolKey: "moon-sleep", color: "#DB2777", isDigraph: true },
  { key: "p3:oa", phase: 3, grapheme: "oa", pureSoundPrompt: "oh", exampleWord: "boat", mnemonic: "oa as in boat", spokenPrompt: "oh as in boat", symbolKey: "water", color: "#DB2777", isDigraph: true },
  { key: "p3:oo", phase: 3, grapheme: "oo", pureSoundPrompt: "oo", exampleWord: "book", mnemonic: "oo as in book", spokenPrompt: "oo as in book", symbolKey: "book", color: "#DB2777", isDigraph: true },
  { key: "p3:ar", phase: 3, grapheme: "ar", pureSoundPrompt: "ar", exampleWord: "car", mnemonic: "ar as in car", spokenPrompt: "ar as in car", symbolKey: "car", color: "#0284C7", isDigraph: true },
  { key: "p3:or", phase: 3, grapheme: "or", pureSoundPrompt: "or", exampleWord: "fork", mnemonic: "or as in fork", spokenPrompt: "or as in fork", symbolKey: "bowl", color: "#0284C7", isDigraph: true },
  { key: "p3:ow", phase: 3, grapheme: "ow", pureSoundPrompt: "ow", exampleWord: "cow", mnemonic: "ow as in cow", spokenPrompt: "ow as in cow", symbolKey: "dog", color: "#0284C7", isDigraph: true },

  // ── PHASE 4: Adjacent Consonant Blends ──
  { key: "p4:st", phase: 4, grapheme: "st", pureSoundPrompt: "st", exampleWord: "stop", mnemonic: "st as in stop", spokenPrompt: "st as in stop", symbolKey: "stop-hand", color: "#D97706", isDigraph: true },
  { key: "p4:pl", phase: 4, grapheme: "pl", pureSoundPrompt: "pl", exampleWord: "play", mnemonic: "pl as in play", spokenPrompt: "pl as in play", symbolKey: "puzzle", color: "#D97706", isDigraph: true },
  { key: "p4:fr", phase: 4, grapheme: "fr", pureSoundPrompt: "fr", exampleWord: "frog", mnemonic: "fr as in frog", spokenPrompt: "fr as in frog", symbolKey: "leaf-calm", color: "#D97706", isDigraph: true },
  { key: "p4:tr", phase: 4, grapheme: "tr", pureSoundPrompt: "tr", exampleWord: "tree", mnemonic: "tr as in tree", spokenPrompt: "tr as in tree", symbolKey: "tree", color: "#D97706", isDigraph: true },
  { key: "p4:sw", phase: 4, grapheme: "sw", pureSoundPrompt: "sw", exampleWord: "swing", mnemonic: "sw as in swing", spokenPrompt: "sw as in swing", symbolKey: "swing", color: "#D97706", isDigraph: true },
  { key: "p4:sn", phase: 4, grapheme: "sn", pureSoundPrompt: "sn", exampleWord: "snack", mnemonic: "sn as in snack", spokenPrompt: "sn as in snack", symbolKey: "cookie", color: "#D97706", isDigraph: true },
  { key: "p4:dr", phase: 4, grapheme: "dr", pureSoundPrompt: "dr", exampleWord: "drink", mnemonic: "dr as in drink", spokenPrompt: "dr as in drink", symbolKey: "water", color: "#D97706", isDigraph: true },
  { key: "p4:cl", phase: 4, grapheme: "cl", pureSoundPrompt: "cl", exampleWord: "clap", mnemonic: "cl as in clap", spokenPrompt: "cl as in clap", symbolKey: "hands-please", color: "#D97706", isDigraph: true },

  // ── PHASE 5: Alternative Spellings ──
  { key: "p5:ay", phase: 5, grapheme: "ay", pureSoundPrompt: "ay", exampleWord: "play", mnemonic: "ay (like ai) in play", spokenPrompt: "ay as in play", symbolKey: "puzzle", color: "#DB2777", isDigraph: true },
  { key: "p5:ea", phase: 5, grapheme: "ea", pureSoundPrompt: "ee", exampleWord: "read", mnemonic: "ea (like ee) in read", spokenPrompt: "ee as in read", symbolKey: "book", color: "#DB2777", isDigraph: true },
  { key: "p5:ou", phase: 5, grapheme: "ou", pureSoundPrompt: "ow", exampleWord: "loud", mnemonic: "ou (like ow) in loud", spokenPrompt: "ow as in loud", symbolKey: "ear-loud", color: "#DB2777", isDigraph: true },
  { key: "p5:ie", phase: 5, grapheme: "ie", pureSoundPrompt: "eye", exampleWord: "pie", mnemonic: "ie (like igh) in pie", spokenPrompt: "eye as in pie", symbolKey: "apple", color: "#DB2777", isDigraph: true },
  { key: "p5:a-e", phase: 5, grapheme: "a-e", pureSoundPrompt: "ay", exampleWord: "cake", mnemonic: "split a-e in cake", spokenPrompt: "ay as in cake", symbolKey: "cookie", color: "#7C3AED", isDigraph: true },
  { key: "p5:o-e", phase: 5, grapheme: "o-e", pureSoundPrompt: "oh", exampleWord: "home", mnemonic: "split o-e in home", spokenPrompt: "oh as in home", symbolKey: "home-board", color: "#7C3AED", isDigraph: true },
  { key: "p5:i-e", phase: 5, grapheme: "i-e", pureSoundPrompt: "eye", exampleWord: "like", mnemonic: "split i-e in like", spokenPrompt: "eye as in like", symbolKey: "thumbs-up", color: "#7C3AED", isDigraph: true },
  { key: "p5:u-e", phase: 5, grapheme: "u-e", pureSoundPrompt: "oo", exampleWord: "tune", mnemonic: "split u-e in tune", spokenPrompt: "oo as in tune", symbolKey: "music", color: "#7C3AED", isDigraph: true },
];

export const PHONICS_WORDS: PhonicsWord[] = [
  // Phase 2 CVC
  { word: "cat", phase: 2, chunks: ["c", "a", "t"], symbolKey: "cat", hint: "A furry pet that says meow" },
  { word: "dog", phase: 2, chunks: ["d", "o", "g"], symbolKey: "dog", hint: "A friendly pet that wags its tail" },
  { word: "sun", phase: 2, chunks: ["s", "u", "n"], symbolKey: "sun", hint: "Bright and warm in the sky" },
  { word: "bed", phase: 2, chunks: ["b", "e", "d"], symbolKey: "bed", hint: "Cosy place to sleep at night" },
  { word: "cup", phase: 2, chunks: ["c", "u", "p"], symbolKey: "water", hint: "We drink water or milk from it" },
  { word: "hug", phase: 2, chunks: ["h", "u", "g"], symbolKey: "hug", hint: "A warm squeeze when we want comfort" },
  { word: "sit", phase: 2, chunks: ["s", "i", "t"], symbolKey: "home-board", hint: "Rest on a chair" },
  { word: "mum", phase: 2, chunks: ["m", "u", "m"], symbolKey: "person-mum", hint: "Someone who loves and cares for you" },
  { word: "dad", phase: 2, chunks: ["d", "a", "d"], symbolKey: "person-dad", hint: "Someone who loves and cares for you" },

  // Phase 3 Digraphs & Trigraphs
  { word: "fish", phase: 3, chunks: ["f", "i", "sh"], symbolKey: "fish", hint: "Swims happily in water" },
  { word: "book", phase: 3, chunks: ["b", "oo", "k"], symbolKey: "book", hint: "Full of stories and pictures" },
  { word: "rain", phase: 3, chunks: ["r", "ai", "n"], symbolKey: "water", hint: "Drops of water from the clouds" },
  { word: "tree", phase: 3, chunks: ["t", "r", "ee"], symbolKey: "tree", hint: "Tall and green in the park" },
  { word: "car", phase: 3, chunks: ["c", "ar"], symbolKey: "car", hint: "Drives us to school and home" },
  { word: "night", phase: 3, chunks: ["n", "igh", "t"], symbolKey: "moon-sleep", hint: "Dark sky with the moon and stars" },
  { word: "boat", phase: 3, chunks: ["b", "oa", "t"], symbolKey: "water", hint: "Floats gently on the sea" },

  // Phase 4 Blends
  { word: "stop", phase: 4, chunks: ["s", "t", "o", "p"], symbolKey: "stop-hand", hint: "An important word when we want something to pause" },
  { word: "help", phase: 4, chunks: ["h", "e", "l", "p"], symbolKey: "life-buoy", hint: "Ask someone to lend a hand" },
  { word: "milk", phase: 4, chunks: ["m", "i", "l", "k"], symbolKey: "milk", hint: "A cool white drink" },
  { word: "swing", phase: 4, chunks: ["s", "w", "i", "ng"], symbolKey: "swing", hint: "Go up and down at the park" },
  { word: "snack", phase: 4, chunks: ["s", "n", "a", "ck"], symbolKey: "cookie", hint: "Something tasty to eat between meals" },

  // Phase 5 Alternative Spellings
  { word: "play", phase: 5, chunks: ["p", "l", "ay"], symbolKey: "puzzle", hint: "Time for toys, games and fun" },
  { word: "read", phase: 5, chunks: ["r", "ea", "d"], symbolKey: "book", hint: "Look at words and stories in a book" },
  { word: "loud", phase: 5, chunks: ["l", "ou", "d"], symbolKey: "ear-loud", hint: "Big noise — time for ear defenders" },
  { word: "home", phase: 5, chunks: ["h", "o", "m", "e"], symbolKey: "home-board", hint: "Our safe, cosy place" },
  { word: "like", phase: 5, chunks: ["l", "i", "k", "e"], symbolKey: "thumbs-up", hint: "Something that makes you feel good" },
];
