# KindVoice AAC & Non-Verbal Phonics — Engineering Build Brief

## 1. Build Summary & Actions Taken

**KindVoice** is a sensory-safe, web-based Augmentative and Alternative Communication (AAC) and UK Systematic Synthetic Phonics (Phases 1–5) learning platform built for non-verbal autistic children, parents, carers, special needs schools, and Speech & Language Therapists (SLTs).

It synthesises the strongest clinical features from leading communication tools (**Proloquo2Go**, **TouchChat / WordPower**, **LAMP Words for Life**, **TD Snap**, **Avaz**, **Choiceworks**, **Zones of Regulation**, and **Accessible Literacy Learning**) into a single installable PWA hosted on the **Vercel Free (Hobby) tier** with **Better Auth**, **Neon Postgres** (London `lhr1`), and **private Vercel Blob** storage for family photos and custom voice clips.

| Action | File / Module | Purpose |
|---|---|---|
| Provisioned | Vercel project `kindvoice-aac` + `neon` (`kindvoice-db`, `lhr1`, Free) + private Blob (`kindvoice-media`) | Zero-cost production hosting, relational persistence, and private encrypted family media storage |
| Created | `src/db/schema.ts`, `src/db/index.ts`, `drizzle.config.ts` | PostgreSQL schema for Better Auth tables plus `child_profile` (with `voice_engine` & `voice_persona`), `aac_tile`, `visual_schedule`, `phonics_progress`, `communication_log`, `diary_entry`, and `voice_eval_rating` |
| Created | `src/lib/auth.ts`, `src/lib/auth-client.ts`, `src/proxy.ts`, `src/app/api/auth/[...all]/route.ts` | Self-hosted Better Auth (email/password + signed cookie cache) and Next.js 16 `proxy.ts` session gate |
| Created | `src/lib/child-seed.ts`, `src/data/aac-defaults.ts`, `src/data/phonics-uk.ts` | Clinical seed datasets: 96 Fitzgerald Key AAC tiles across 8 boards, WordPower smart next-word predictions, First–Then & visual schedules, and UK Synthetic Phonics Phases 1–5 |
| Created | `src/app/api/{workspace,children,tiles,schedules,phonics,logs,media,diary,tts,voice-eval}/route.ts` | Authenticated, Zod-validated, parent-ownership-checked REST endpoints, permanently cached Gemini Neural TTS route, Parent Blind A/B Voice Lab API, and private Vercel Blob streaming media proxy |
| Updated | `src/db/schema.ts`, `src/lib/child-seed.ts`, `src/app/api/tiles/route.ts` | Added nullable `spoken_text_override` and `audio_path` columns to `aac_tile` plus `static_audio_clip` table in Neon Postgres so every static MP3 clip is tracked once in DB and seeded automatically for new children |
| Created | `src/data/static-audio-catalog.ts`, `src/data/static-audio-manifest.ts`, `scripts/generate-static-audio.ts`, `public/audio/*.mp3`, `public/audio/manifest.json` | Complete 504-clip catalog (every AAC tile, letter, syllable/digraph/blend, phonics card/word/prompt, SOS, Calm Zone, Body/Pain map, Visual Schedule, Diary & Landing phrase) with phonetic overrides and resumable ElevenLabs (`Eve` / `BZgkqPqms7Kj9ulSkVzn` / `eleven_multilingual_v2` / `mp3_44100_64`) generator supporting `--force <id>` and `--verify-only` |
| Created | `src/lib/elevenlabs-server.ts`, `src/app/api/audio/custom/route.ts` | Authenticated, pay-once server-side ElevenLabs Eve synthesis & permanent private Vercel Blob + Neon Postgres caching for parent-added/edited custom tiles, diary stories, schedules, and typed text (rate-limited, never exposes `ELEVENLABS_API_KEY` to client bundles) |
| Refactored | `src/lib/speech.ts`, `src/lib/static-audio.ts`, `src/lib/speech-prewarm.ts`, `src/lib/voice-config.ts`, `src/components/TalkBoard.tsx`, `src/components/ParentHub.tsx`, `src/components/ParentVoiceLab.tsx`, `src/components/LandingPreviewStrip.tsx` | Replaced live Gemini TTS with a zero-API-call static MP3 Web Audio + pooled `HTMLAudioElement` player (with stop-before-play, mobile `AudioContext` unlock, multi-word sentence stitching, automatic pay-once `/api/audio/custom` Eve synthesis for custom/edited text, and quiet `window.speechSynthesis` fallback); removed `@google/genai`, `src/app/api/tts/**`, `src/lib/tts-server.ts`, and `src/lib/audio-pcm.ts` |
| Created | `public/sw.js`, `src/components/ServiceWorkerRegister.tsx`, `src/app/layout.tsx`, `next.config.ts` | Offline PWA Service Worker with cache-first `/audio/*` strategy, background precaching of `/audio/manifest.json`, and immutable `Cache-Control` headers for `/audio/*.mp3` |
| Created | `tests/speech/static-audio-player.test.ts` | Automated test suite verifying phonetic overrides, zero `/api/tts` calls, stop-before-play on rapid taps, mobile gesture `AudioContext` unlock, multi-word sentence stitching, and quiet `speechSynthesis` fallback |
| Created | `src/components/TalkBoard.tsx` | Sentence strip builder, smart next-word prediction bar, Fitzgerald Key colour coding, LAMP consistent core spots, tap-dwell double-tap guard, and single-switch auto-scanning |
| Created | `src/components/CalmPainToolkit.tsx`, `src/components/RoutineBoard.tsx` | Zones of Regulation check-in, guided breathing bubble, interactive Body Pain Map, First–Then board, visual schedules, and calm shrinking waiting timer |
| Created | `src/components/PhonicsStudio.tsx` | Non-verbal UK Phonics Phases 1–5 studio: environmental sounds, pure phoneme & fused digraph cards, interactive Elkonin sound boxes, errorless receptive matching, and Avaz-style picture-to-text symbol keyboard |
| Created | `src/components/DailyDiary.tsx`, `src/components/ParentDiaryEditor.tsx` | Interactive Daily & Weekend Photo Diary with private photo uploads, optional voice narration, read-aloud cards, child reaction prompts, full-screen "Show My Teacher" mode, and printable Weekend News sheets |
| Created | `src/components/ParentHub.tsx`, `src/components/KindVoiceWorkspace.tsx` | PIN-protected Parent & Carer Hub, multi-child switching, private photo upload & browser mic voice recorder, Communication Passport & printable low-tech laminated core board (`@media print`), and SLT activity log |
| Created | `src/app/page.tsx`, `src/app/sign-in/page.tsx`, `src/app/sign-up/page.tsx`, `src/app/app/page.tsx`, `public/manifest.json` | Landing page with live interactive UK voice AAC preview, parent auth flows, authenticated workspace loader, and PWA install manifest |

---

## 2. Process-by-Process Breakdown

### Process A: Parent Authentication & Automatic Child Seeding
- **Role:** Secures each parent/carer account and guarantees every family immediately lands on a fully populated communication board rather than an empty screen.
- **Inputs & Triggers:** Sign-up (`POST /api/auth/sign-up/email`), sign-in (`POST /api/auth/sign-in/email`), or page navigation to `/app`.
- **Step-by-Step Mechanics:** `src/proxy.ts` performs a fast synchronous session-cookie check before redirecting unauthenticated visitors to `/sign-in`. Inside `/app/page.tsx` and API routes, `getAuthenticatedSession()` validates the real Better Auth session against Neon Postgres (with 5-minute signed cookie cache). `ensureParentHasChild()` checks for an existing child profile and, if none exists, runs `createSeededChildProfile()` to insert 96 Fitzgerald Key tiles and 3 visual schedules.
- **Outputs & Handoffs:** Hydrated `WorkspaceData` passed to `KindVoiceWorkspace` in Child Mode.

```mermaid
flowchart TD
    A["Parent visits /app"] --> B{"Session cookie present in proxy.ts?"}
    B -- No --> C["Redirect to /sign-in"]
    B -- Yes --> D["Verify session via auth.api.getSession"]
    D -- Invalid --> C
    D -- Valid --> E{"Parent has child_profile?"}
    E -- No --> F["Seed child + 96 AAC tiles + 3 schedules"]
    E -- Yes --> G["Load active child & boards from Neon"]
    F --> G
    G --> H["Render KindVoiceWorkspace (Child Mode)"]
```

### Process B: Talk AAC Board, Voice Engine & Accessibility Guard
- **Role:** Converts picture taps (or single-switch Space/Enter selections) into immediate spoken UK/US English sentences while protecting against accidental double-taps and preserving muscle memory.
- **Inputs & Triggers:** Child taps an AAC tile, prediction chip, or presses Space/Enter while Switch Auto-Scanning is active.
- **Step-by-Step Mechanics:** `TalkBoard` enforces `tapDelayMs` dwell filtering first. Folder tiles switch `activeBoard` while preserving pinned Core tiles when `motorPlanningLock` (LAMP mode) is enabled. Word tiles invoke `speakTileAudio()` (playing any private parent voice clip from `/api/media` first, or falling back to Web Speech API) and append to the sentence strip. `SMART_PREDICTIONS` surfaces grammar-appropriate next words. Tapping **Speak** highlights words sequentially and posts a non-blocking log to `/api/logs`.
- **Outputs & Handoffs:** Instant audio output + async activity entry in `communication_log`.

```mermaid
flowchart TD
    A["Child taps tile or presses Switch"] --> B{"Elapsed time >= tapDelayMs?"}
    B -- No --> C["Ignore accidental double-tap"]
    B -- Yes --> D{"Tile partOfSpeech == folder?"}
    D -- Yes --> E["Switch board (keep pinned Core if LAMP lock)"]
    D -- No --> F{"Custom audioPathname set?"}
    F -- Yes --> G["Play clip from /api/media"]
    F -- No --> H["Speak via Web Speech API (en-GB / en-US)"]
    G -- Playback error --> H
    H --> I["Append to Sentence Strip & compute next-word predictions"]
    I --> J["Tap Speak -> log to POST /api/logs"]
```

### Process C: Distress Prevention (SOS, Zones of Regulation, Body Pain Map & Routines)
- **Role:** Gives a distressed or overwhelmed child 1-tap access to urgent help, emotional zones, hidden physical pain reporting, and predictable transition supports.
- **Inputs & Triggers:** Always-visible red **I Need Help** button, Zone card tap, Body Pain Map tap, First–Then step completion, or Waiting Timer completion.
- **Step-by-Step Mechanics:** Tapping **I Need Help** speaks immediately and opens large urgent-need buttons. `CalmPainToolkit` maps Zone taps to tailored calming strategies and lets the child point to head/ears/teeth/tummy/limbs with intensity (`a little` / `a lot`). `RoutineBoard` optimistically ticks off schedule steps, plays a gentle Web Audio chime, and persists updated `stepsJson` via `PATCH /api/schedules`.
- **Outputs & Handoffs:** Spoken reassurance/request + persisted distress/pain insight in `communication_log` for parents and SLTs.

```mermaid
flowchart TD
    A["Distress or transition moment"] --> B{"Which support tapped?"}
    B -- SOS Bar --> C["Speak urgent request & open SOS cards"]
    B -- Zones / Pain Map --> D["Speak Zone or Body Pain phrase"]
    B -- First-Then / Schedule --> E["Optimistically toggle step + gentle chime"]
    B -- Wait Timer --> F["Shrink visual bar -> 10s warning -> chime"]
    C --> G["POST /api/logs (sos / zone / pain / routine)"]
    D --> G
    E --> H["PATCH /api/schedules in Neon Postgres"]
```

### Process D: Non-Verbal UK Synthetic Phonics Studio (Phases 1–5)
- **Role:** Builds decoding, phonemic awareness, and picture-to-text spelling without requiring oral speech output.
- **Inputs & Triggers:** Phase selection (1–5) and interactions in Soundboard, Elkonin Sound Boxes, Listen & Match, or Symbol Keyboard.
- **Step-by-Step Mechanics:** Phase 1 uses Web Audio synthesis for calm environmental sounds. Phases 2–5 present pure phonemes and colour-coded fused digraphs (`sh`, `ch`, `th`, `ee`, `igh`). Elkonin Sound Boxes check left-to-right tile placement with errorless spoken prompts and blend on completion. Listen & Match gently dims incorrect choices without buzzers and records attempts/successes via `POST /api/phonics` (marking `mastered = true` at 3 successes). The Symbol Keyboard live-matches typed words against AAC tiles and phonics vocabulary.
- **Outputs & Handoffs:** Upserted mastery rows in `phonics_progress` and milestones in `communication_log`.

```mermaid
flowchart TD
    A["Select UK Phonics Phase (1-5)"] --> B{"Activity Mode"}
    B -- Soundboard --> C["Play Web Audio synth or pure phoneme TTS"]
    B -- Elkonin Boxes --> D{"Tapped chunk matches next box?"}
    D -- No --> E["Gentle spoken hint (errorless)"]
    D -- Yes --> F["Fill box; blend full word when complete"]
    B -- Listen & Match --> G{"Matched target sound?"}
    G -- No --> H["Softly dim card + encouraging retry"]
    G -- Yes --> I["Play success chime + POST /api/phonics"]
    B -- Symbol Keyboard --> J["Match typed words to live AAC symbols"]
    F --> I
```

### Process E: PIN-Protected Parent Hub & Private Vercel Blob Media Pipeline
- **Role:** Allows parents/carers to customise every aspect of their child's board, upload real family photos, record familiar voice clips, and print low-tech laminated boards/passports without risking child mis-taps or public media exposure.
- **Inputs & Triggers:** 4-digit Parent PIN unlock → Settings update, Custom Tile creation, Photo file pick, Browser MediaRecorder audio clip, or Print trigger.
- **Step-by-Step Mechanics:** `POST /api/media` validates session, MIME type, and 4 MB limit, then writes directly to **private** Vercel Blob under `users/<parentUserId>/<kind>/<uuid>`. When Child Mode renders a custom photo or plays a custom clip, `GET /api/media?pathname=...` re-verifies the authenticated session and prefix ownership before streaming the private blob. Printing triggers `@media print` CSS that hides app chrome and lays out the Communication Passport (page 1) and a laminated-ready 20-tile Fitzgerald Key core board (page 2).
- **Outputs & Handoffs:** Private Blob storage paths stored on `aac_tile`, updated `child_profile` preferences applied immediately to Child Mode CSS attributes, and clean print output.

```mermaid
flowchart TD
    A["Parent enters 4-digit PIN"] --> B{"Matches child.parentPin?"}
    B -- No --> C["Show PIN error (stay in Child Mode)"]
    B -- Yes --> D["Unlock Parent & Carer Hub"]
    D --> E["Upload photo / record voice -> POST /api/media"]
    E --> F["Validate MIME & size -> put(private Blob)"]
    F --> G["Save pathname on aac_tile in Neon"]
    G --> H["Child Mode requests GET /api/media?pathname=..."]
    H --> I{"Prefix matches session.user.id?"}
    I -- No --> J["Return 403 Forbidden"]
    I -- Yes --> K["Stream private media to browser"]
```

### Process F: Interactive Daily & Weekend Photo Diary ("Show My Teacher")
- **Role:** Bridges home and special needs school by turning weekend family photos and stories into an interactive, child-operated speaking diary for Monday sharing and calm reminiscing.
- **Inputs & Triggers:** Parent uploads private photo + story text (+ optional voice clip) in `ParentDiaryEditor`, or child taps a diary card, reaction button, or **"Show My Teacher"** in `DailyDiary`.
- **Step-by-Step Mechanics:** Parents upload photos via `POST /api/media` (stored under `users/<parentUserId>/image/<uuid>` in private Vercel Blob) and save entries to `POST/PATCH /api/diary` in Neon Postgres. In Child Mode, `DailyDiary` renders filtered memory cards (`All`, `Weekend News`, `Days Out`, `At Home`, `School`, `Proud Moments`, `Favourites`), plays custom voice clips or UK/US TTS via `speakTileAudio()`, provides 1-tap reaction phrases (*"I loved it!"*, *"Do it again!"*, *"Look at this!"*), offers a distraction-free full-screen **Show My Teacher** view, and supports 1-click `@media print` Weekend News handouts.
- **Outputs & Handoffs:** Persisted `diary_entry` records, private Blob media streams, spoken weekend news, and `diary` engagement logs in `communication_log`.

```mermaid
flowchart TD
    A["Parent opens Daily Diary Editor (PIN-gated)"] --> B["Upload weekend photo -> POST /api/media (private Blob)"]
    B --> C["Save date, title, story, feeling -> POST /api/diary"]
    C --> D["Child opens Diary tab in Child Mode"]
    D --> E{"Child interaction"}
    E -- Tap photo / Read Story --> F["Play voice clip or UK/US TTS"]
    E -- Tap Reaction --> G["Speak reaction + chime + POST /api/logs"]
    E -- Show My Teacher --> H["Open full-screen Monday News card"]
    E -- Print --> I["Render clean Weekend News handout"]
```

### Process G: Static Pre-Generated ElevenLabs Audio Pipeline & Offline Playback Engine (`scripts/generate-static-audio.ts`, `src/data/static-audio-catalog.ts`, `src/lib/static-audio.ts`, `src/lib/speech.ts`, `public/sw.js`)
- **Role:** Eliminates live TTS API latency, rate limits, and runtime variability by serving 504 pre-generated **Eve** (`BZgkqPqms7Kj9ulSkVzn`, `eleven_multilingual_v2`, `mp3_44100_64`) static MP3 clips from `/public/audio/` with 100% offline Service Worker caching and zero runtime API calls.
- **Inputs & Triggers:**
  - *Build-time / Dev:* `npm run audio:generate` (resumable, idempotent, supports `--force <id>` and `--verify-only`) using local-only `ELEVENLABS_API_KEY` from gitignored `.env.local`.
  - *Runtime:* Child tile tap (`tile.audioPath`), composed sentence **Speak** (`speakTileSequence`), Phonics Soundboard / Elkonin / Keyboard tap, SOS / Calm / Body Pain Map / Routine / Diary tap, and Service Worker install/fetch events.
- **Step-by-Step Mechanics:**
  1. **Database & Catalog Sync (`static-audio-catalog.ts`, `generate-static-audio.ts`):** Normalizes every AAC tile, letter, syllable/digraph/blend, phonics card/word/prompt, SOS card, Calm Zone, Body/Pain map phrase, Visual Schedule step, and Diary phrase with phonetic overrides (`"watch TV"` -> `"Watch T. V."`, `"st"` -> `"sst."`, `"dr"` -> `"druh."`, trailing `.` on single words). Generates missing MP3s to `/public/audio/<sanitized_id>.mp3`, upserts all 504 rows in Neon `static_audio_clip`, stamps `audio_path` + `spoken_text_override` across all 1,824 `aac_tile` rows, and writes `src/data/static-audio-manifest.ts` + `public/audio/manifest.json`.
  2. **Zero-API Static + Pay-Once Custom Eve Playback (`speech.ts`, `static-audio.ts`, `elevenlabs-server.ts`, `src/app/api/audio/custom/route.ts`, `src/app/api/tiles/route.ts`):** Every tap unlocks/resumes the shared `AudioContext`, increments `speechGeneration`, and immediately halts any prior `AudioBufferSourceNode`, `HTMLAudioElement`, or `speechSynthesis` utterance (**stop-before-play**). Plays custom parent recordings (`audioPathname`) first if present, then built-in static `/audio/<id>.mp3` clips (or stitched static multi-word sentences) with 0 API calls. For brand-new parent-added/edited tiles or custom text, `POST/PATCH /api/tiles` and `POST /api/audio/custom` check static `/audio/*` -> L1 memory -> Neon Postgres + private Vercel Blob, and ONLY synthesize via ElevenLabs Eve once, saving the MP3 permanently to private Vercel Blob + `static_audio_clip` so families never pay twice. If offline or unconfigured, falls back quietly to `window.speechSynthesis`.
  3. **Offline Tablet Caching (`public/sw.js`, `ServiceWorkerRegister.tsx`, `next.config.ts`):** Service Worker background-precaches `/audio/manifest.json` in polite batches and serves both `/audio/*` and `/api/audio/custom?blob=...` cache-first with versioned cache-busting (`eve-static-mp3-v2`) and immutable 1-year `Cache-Control` headers.
- **Outputs & Handoffs:** Instant, deterministic offline Eve voice playback across all screens and verified 1:1 DB-to-MP3 integrity (`npm run audio:verify`).

```mermaid
flowchart TD
    Tap["Child Taps Tile / Phonics / Calm / SOS"] --> Stop["Stop Prior Audio + Unlock AudioContext"]
    Stop --> Custom{"Parent custom audioPathname?"}
    Custom -- Yes --> Media["Play Private Blob via /api/media"]
    Custom -- No --> Resolve{"DB audioPath or Manifest Match?"}
    Resolve -- Direct MP3 --> L1{"Decoded in L1 AudioBuffer Cache?"}
    L1 -- Yes --> PlayWA["Play Web Audio Buffer (<5ms)"]
    L1 -- No --> SW["Fetch /audio/<id>.mp3 (SW Cache-First)"]
    SW -- OK --> Decode["Decode & Cache -> Play Web Audio"]
    Decode -- Decode Error --> Html["Pooled HTMLAudioElement"]
    Resolve -- Composed Sentence --> Stitch["Load Tile MP3s -> Stitch AudioBuffer -> Play"]
    Resolve -- Custom / Edited Text --> CustomEve["POST /api/audio/custom (Blob+DB Cache -> Pay Once Eve)"]
    CustomEve -- MP3 Cached --> Decode
    SW -. Missing / Error .-> Fallback["Quiet window.speechSynthesis Fallback"]
    Html -. Playback Error .-> Fallback
    CustomEve -. Offline / 503 .-> Fallback
```

---

## 3. How Everything Knits Together

When a parent signs up and hands the tablet to their child, **KindVoice** transitions smoothly across all five processes:

1. **Identity & Seeding:** Better Auth issues an `HttpOnly` session cookie backed by Neon Postgres, and `ensureParentHasChild` provisions the child's starting vocabulary and routines.
2. **Sensory State:** `KindVoiceWorkspace` applies `data-sensory-theme` (`calm`, `high-contrast`, `dark-calm`) and `data-reduced-motion` directly to `<html>`, adapting every tile, border, and animation across all four child tabs.
3. **Instant Offline Static Speech:** On load, `public/sw.js` precaches `/audio/*.mp3` (all 504 Eve clips) and `speech-prewarm.ts` hydrates visible tiles into the L1 Web Audio `AudioBuffer` cache so taps and composed sentences play in `< 5 ms` with zero runtime TTS API calls.
4. **Closed Feedback Loop for Parents & SLTs:** Every spoken sentence, Zone check-in, Body Pain Map tap, and Phonics mastery milestone flows into `communication_log` and `phonics_progress`, surfacing in the PIN-locked **SLT Insights** view so parents can spot hidden sensory triggers and share real progress with teachers and therapists.

```mermaid
flowchart LR
    P["Parent / Child Browser (PWA)"] -- "Email/Password + Session Cookie" --> A["Better Auth & proxy.ts"]
    A -- "Verified userId" --> API["Next.js 16 Route Handlers"]
    API -- "Drizzle ORM SQL" --> DB["Neon Postgres (London lhr1)"]
    API -- "Private Put / Authenticated Stream" --> BLOB["Vercel Blob (Private Store)"]
    DEV["Local Dev Script (audio:generate)"] -- "One-Time ElevenLabs Eve Synthesis" --> MP3["/public/audio/*.mp3 (504 clips, 6.12 MB)"]
    DEV -- "audio_path + spoken_text_override" --> DB
    P -- "Cache-First Offline Fetch" --> SW["Service Worker (/sw.js)"]
    SW -- "Static MP3 Assets" --> MP3
    P -- "Tile / Zone / Pain / Phonics Tap (<5ms)" --> WA["Web Audio AudioBuffer L1 + Stitched AAC + SpeechSynthesis Fallback"]
    P -- "Async Telemetry & Progress" --> API
    DB -- "Child Profile, 96+ Tiles (audio_path), Schedules, Insights" --> P
```

---

## 4. Verification & Edge Cases

- **TypeScript & Production Build:** `npx tsc --noEmit && npm run build` succeeded with 0 errors under Next.js 16.5.0 (Turbopack), React 19.3.1, and `proxy.ts`.
- **Live Database Schema Push:** `drizzle-kit push` created all 9 tables in Neon Postgres (`kindvoice-db`, London `lhr1`).
- **Live End-to-End Integration Pass:** Verified against a running production build + live Neon Postgres:
  - `GET /api/auth/ok` returned `{"ok":true}`
  - Unauthenticated `GET /app` returned `307 -> /sign-in?next=%2Fapp`
  - `POST /api/auth/sign-up/email` created a user + session cookie
  - `GET /api/workspace` auto-seeded 96 AAC tiles and 3 visual schedules
  - `POST /api/tiles`, `POST /api/phonics`, and `POST /api/logs` persisted and returned records
  - Synthetic verification user was deleted cleanly afterwards
- **Safeguarding & Edge Cases Handled:**
  - Private Vercel Blob media enforces strict `users/<parentUserId>/` prefix authorization on every read (prevents cross-family URL guessing).
  - Tap-dwell guard filters involuntary double-taps from stimming or motor tremor.
  - Custom audio clips gracefully fall back to Web Speech TTS if offline or unsupported.
  - Parent PIN lock (default `1234`, customisable per child) prevents children from accidentally editing boards or signing out.
  - Errorless phonics design avoids harsh buzzers or red failure states that could trigger sensory distress.
- **Neural TTS Crackle Fix & Waveform Verification (`iter4-clean-wav-pcm`):**
  - Diagnosed the trailing ~160–200 ms "out-of-tune radio" static burst to `gemini-3.8-flash-tts` returning a RIFF/WAVE container with an appended 7.7 KB `C2PA` metadata chunk that was previously double-wrapped as PCM.
  - Verified live on `https://kindvoice-aac.vercel.app/api/tts`: `X-TTS-Stripped-Chunks: C2PA`, `hasC2pa: false`, `hasNestedRiff: false`, `clippingFree: true` (`maxDb <= -2.5 dB`), `tailStaticFree: true` (`tail100msRms` dropped from `~20,280` to `37–142`), `sensorySafetyScore: 5/5`, and repeat calls return `X-TTS-Cache: HIT` via Next.js `after()`.
- **Instant & Consistent Speech Optimization Loop (Rounds 0 → 3, `evals/voice/reports/loop-history.md`):**
  | Metric | Round 0 Baseline | Round 1 | Round 2 | Round 3 Final | Gate |
  |---|---:|---:|---:|---:|---|
  | Prewarmed Board Tiles p95 (`<50 ms`) | 449.4 ms | 1.7 ms | 1.2 ms | **0.7 ms** (p50 0.5 ms) | PASS |
  | Repeat Taps p95 (`<20 ms`) | 22.5 ms | 0.5 ms | 0.5 ms | **0.5 ms** (p50 0.5 ms) | PASS |
  | Custom Sentences p95 (`<300 ms`) | 1431.9 ms | 1411.2 ms | 4.1 ms | **2.0 ms** (composed 2.0 ms, live-prefetched 0.5 ms) | PASS |
  | Zero Double-Speak (`100%`) | 14.3% (13 dup) | 100% (7/7) | 100% (9/9) | **100% (9/9, 0 dup)** | PASS |
  | Voice Consistency (`100%`) | 58.9% (1 flip) | 83.9% | 81.0% (caught ellipsis bug) | **100% (0 flips across 18 cards / 8 screens)** | PASS |
  | Acoustic Safety (`/100`) | 99.8 | 99.8 | 99.8 | **99.8 / 100** | PASS |
- **Single Female Voice Unification & Zero "Capital I" Pronunciation Loop (Rounds 4 → 6, `iter5-unified-female-v1`, `evals/voice/voice-unification-eval.ts`):**
  | Round | Label | Gate A: Zero 'Capital X' | Gate B: Single Female Voice (10 Surfaces) | Gate C: Latency / 2x / Acoustic | Overall |
  |---:|---|---:|---|---|---|
  | 4 | Baseline Audit | ❌ 83% | ❌ 30% (Neural: ❌ Split-Brain: ❌ Device: ❌) | ✅ 0.5 ms / 2.0 ms / 100% / 99.8 | ❌ FAIL |
  | 5 | Round 1 Opt | ❌ 86% (`A7` mixed-caps) | ❌ 77% (`B11` calm-dot / `B12` init race / `B13` match closure) | ✅ 0.5 ms / 2.0 ms / 100% / 99.8 | ❌ FAIL |
  | 6 | Round 2 Final | **✅ 100% (7/7)** | **✅ 100% (14/14 — Neural: ✅ Split-Brain: ✅ Device: ✅)** | **✅ 0.5 ms / 0.5 ms / 2.0 ms / 100% / 99.8** | **✅ 26/26 PASS** |
- **Automated Speech Test Suite (`npx tsx --test tests/speech/*.test.ts` — 62/62 PASS, 0 failures):**
  - `voice-unification.test.ts` (20/20 PASS): Includes all Round 1–2 voice-unification checks PLUS single-utterance Phonics Soundboard zero-stutter check across all 47 Phase 2–5 cards (`"m for milk"`, `"p for park"`), Elkonin clean single-letter pronunciation (`e` -> `"e"` instead of `"eh"`/`"ay"`), and Phase 1 `playEnvironmentalSynth()` suspended-`AudioContext` resume sequencing.
  - `concurrency-double-speak.test.ts` (12/12 PASS): 10/50/200/600 ms rapid taps, A->B out-of-order & fast-cancel races, 500/1500/5000 ms slow-network timer races, rapid sentence build + Speak, `stopSpeaking()` abort, failing `speakTileAudio` race.
  - `voice-consistency.test.ts` (5/5 PASS): cold `voiceschanged` hydration, identical voice across all 7 surfaces, 429/503 stress with zero ping-pong, gender/non-robotic lock, component static audit.
  - `latency-and-audio-pcm.test.ts` (5/5 PASS): prewarmed & repeat click-to-audio `<50 ms`, C2PA strip, `-2.5 dBFS` peak ceiling, tail-static trim, clinical WAV fixtures.
  - `tts-api.test.ts` (9/9 PASS): metadata contract, 400/401/public preview, locked single model, L1 `MEM-HIT` `<10 ms`, 5x `COALESCED-HIT`, 429 circuit breaker preserving L1/L2 cache, `ETag`/304, `POST /api/tts/prewarm`.
  - `round2-edge-cases.test.ts` (9/9 PASS): background/stitch/hover 503 isolation, iPad Safari suspended `AudioContext` -> HTMLAudio/device fallback (0 silence), slow-fetch mid-syllable bounce guard, RFC 9110 weak/multi `ETag` (`W/"..."`), `iter5` zero-`iter3`-poisoning prewarm inspection, `prepareSpeechText` strict idempotency + ellipsis prewarm->tap L1 hit, offline Cache API `<50 ms`, StrictMode double-prewarm coalescing, Parent Voice Lab persona switch, same-tick `A->B->A` race.
  - `browser-e2e.test.ts` (2/2 PASS): real Headless Chrome (CDP) DOM clicks on `/` against production build (`I`, `need`, `water` + Speak `"I need water"`, `<50 ms` cached/stitched click, 0 double-speaks, 0 bare uppercase `"I"` to `speechSynthesis`, 100% consistent female voice).
- **Full PIN-Protected In-Place Customization Across All Pages (`child_profile.custom_config_json` + `/api/schedules` + `/api/tiles` + `/api/diary` + `/api/children/[id]`):**
  - Added PIN-protected **Edit Page** toggle & amber **Parent Edit Mode** banner (`Lock for {child.name}` 1-tap exit) across every page so parents can fully tailor the app to each child's foods, activities, routines, calmers, phonics words, and diary stories without leaving Child Mode.
  - **Routine:** Create brand-new Visual Schedules, rename or delete any default/custom schedule, add/edit/reorder/delete individual steps (with icons or private family photos), edit First–Then boxes inline, and customize `"While I wait, I can:"` ideas.
  - **Talk:** Add/edit/delete cards in any folder (Core, Food & Drink, Play & Fun, Feelings, People, Places, Quick Phrases) with private photo upload, and create brand-new custom topic folders.
  - **Calm & SOS:** Add/delete/restore Zone calming choices (Blue/Green/Yellow/Red), Sensory Comfort cards, and urgent 1-tap `I Need Help` SOS buttons.
  - **Phonics & Diary:** Add/hide/restore custom Phonics Soundboard cards & custom Elkonin spelling words (e.g. child's name, favourite foods/toys), and add/edit/delete Diary stories inline.
- **Static ElevenLabs Eve Audio Migration (`eve-static-mp3-v1`):**
  - Generated **504 unique static MP3 clips** (`6.12 MB`, `mp3_44100_64`, voice **Eve** `BZgkqPqms7Kj9ulSkVzn`, model `eleven_multilingual_v2`, `stability: 0.80`, `similarity_boost: 0.75`, `style: 0.0`, `use_speaker_boost: true`) covering every AAC tile, core word, isolated letter/syllable/digraph/blend, phonics card/word/game prompt, SOS card, Calm Zone, Body/Pain map, Visual Schedule, Diary, and Landing phrase.
  - Verified via `npm run audio:verify`: **1,824/1,824** `aac_tile` rows valid (`0` null, `0` broken) and **504/504** `static_audio_clip` rows valid (`0` null, `0` broken).
  - Verified `--force <id>` single-clip regeneration live (`phonics-next-w,pain-ears-mild,pain-ears-lot` re-rolled in 3 calls without regenerating untouched clips).
  - Removed `@google/genai`, `src/app/api/tts/**`, `src/lib/tts-server.ts`, and `src/lib/audio-pcm.ts`; verified zero `ELEVENLABS_API_KEY`, `GEMINI_API_KEY`, or `/api/tts` references in `src/` or `public/`, and confirmed `.env.local` is gitignored.
  - Verified `npx tsc --noEmit` (0 errors), `npx tsx --test tests/speech/static-audio-player.test.ts` (6/6 PASS), and `npm run build` (clean Next.js 16.5 Turbopack production build).
