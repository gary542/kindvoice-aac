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
| Created | `src/lib/voice-config.ts`, `src/components/ParentVoiceLab.tsx`, `evals/voice/{dataset.json,candidates.json,acoustic-metrics.ts,judge.ts,run-eval.ts}` | Warm UK/US voice personas, pure-phonics pronunciation & prosody preprocessor, Parent Hub Blind A/B Voice Lab, and automated multi-iteration Voice Eval Improvement Loop (`npm run eval:voice:promote`) |
| Created | `src/lib/speech.ts`, `src/components/AacSymbol.tsx` | Hybrid cached Neural TTS + Browser Cache API + 950 ms latency guard + ranked OS voice fallback, custom parent voice-clip playback, sensory-safe Web Audio synth, and 70+ AAC pictograms |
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

### Process G: Warm Natural Voice Engine & Eval Improvement Loop
- **Role:** Delivers warm, reassuring, context-steered UK/US English speech (`aac`, `sos`, `calm`, `phonics`, `diary`) with `< 25 ms` repeat latency, zero offline disruption, and an automated + parent-in-the-loop eval harness that prevents robotic or mispronounced phonics regressions.
- **Inputs & Triggers:** Child Mode speech calls (`speakText` with `context` + `voicePersona`), Parent Hub **Voice Lab (A/B)** votes (`POST /api/voice-eval`), or CLI benchmark runs (`npm run eval:voice:promote`).
- **Step-by-Step Mechanics:** `prepareSpeechText()` shapes isolated phonics graphemes into schwa-free pure sounds and softens pauses. `speakText()` checks in-memory URL cache → Browser Cache API → `/api/tts` (which checks permanent Vercel Blob cache before synthesizing via Gemini 3.8 Flash TTS with 24 kHz PCM-to-WAV wrapping) while racing against a 950 ms AAC safety timer that falls back seamlessly to our ranked OS voice scorer (`Premium` > `Enhanced` > `Natural`). In parallel, `evals/voice/run-eval.ts` evaluates candidates across 24 clinical prompts using `ffmpeg` acoustic DSP (WPM, warmth ratio, clipping-free loudness safety), optional Gemini multimodal SLT audio judging, and Neon `voice_eval_rating` parent votes, promoting passing winners into `src/lib/voice-config.ts`.
- **Outputs & Handoffs:** Promoted `ACTIVE_VOICE_CONFIG` (`iter2-warm-calibrated`: **97.9/100**, +17.4 pts vs baseline), permanently cached WAV files in Vercel Blob + browser Cache API, and leaderboard reports in `evals/voice/reports/latest.md`.

```mermaid
flowchart TD
    A["Child taps tile / Phonics / Diary"] --> B["prepareSpeechText(text, context)"]
    B --> C{"In-Memory or Browser Cache hit?"}
    C -- Yes --> D["Play cached WAV in <20ms"]
    C -- No --> E["Race /api/tts vs 950ms AAC safety timer"]
    E -- "Blob HIT or Gemini TTS <950ms" --> F["Cache in Browser + Blob & play WAV"]
    E -- "503 / Offline / >950ms" --> G["Speak via Ranked Enhanced Device Voice"]
    H["evals/voice/run-eval.ts + Parent Blind A/B Votes"] --> I["Measure Warmth, Safety, Phonics Purity, WPM"]
    I -- "Passes Gates" --> J["Promote Winner -> src/lib/voice-config.ts"]
```

### Process G: Warm Neural Voice Engine, RIFF/C2PA Sanitizer & Voice Eval Loop (`src/lib/audio-pcm.ts`, `src/app/api/tts/route.ts`, `src/lib/voice-config.ts`, `src/lib/speech.ts`, `evals/voice/`)
1. **Context-Steered Personas:** Four distinct personas (`warm-uk-gentle` / `Sulafat`, `warm-uk-friendly` / `Puck`, `warm-uk-storyteller` / `Kore`, `warm-us-gentle` / `Aoede`) with Google's official `#### TRANSCRIPT` director prompt delimiter so style instructions steer tone without ever being spoken aloud, plus ranked gender- and accent-matched OS device fallback voices.
2. **RIFF/C2PA Chunk Extraction & Sensory-Safe PCM Conditioning (`audio-pcm.ts`):**
   - `gemini-3.8-flash-tts` returns a full RIFF/WAVE container with an appended ~7.7 KB `C2PA` metadata chunk after the `data` chunk, while `gemini-2.5-flash-preview-tts` returns raw 24 kHz 16-bit mono PCM.
   - `normalizeGeminiAudioToWav()` parses RIFF subchunks properly to extract **only** the `data` PCM payload (eliminating the C2PA "out-of-tune radio" trailing static burst), trims excess silence, caps peak amplitude at `-2.5 dBFS` (`24500/32768`, 0 digital clipping), applies smooth cosine fade-in (`10 ms`) & fade-out (`25 ms`) ramps, and wraps in a single clean 44-byte WAV header.
3. **3-Tier Offline & Serverless Caching:** In-memory object URL (`< 5 ms`) → Browser Cache API (offline tablet playback + automatic legacy bucket pruning) → Private Vercel Blob (`tts-cache/iter4-clean-wav-pcm/...`) persisted reliably via Next.js `after()` so the serverless function never terminates mid-write, with automatic zero-quota in-place healing of legacy `iter3` cached clips.
4. **Voice Eval Loop (`evals/voice/`):** 24 clinical AAC/SOS/Calm/Phonics/Diary prompts scored on acoustic warmth, pacing, loudness consistency, clipping (`<= -1.2 dB`), and a hard **Zero Tail-Static / Zero Nested-RIFF/C2PA** regression gate (`tailStaticFreePct === 100%`).

```mermaid
flowchart TD
    Tap["Child Taps Tile / Sentence / Phonics"] --> Mem{"In-Memory or Browser Cache Hit?"}
    Mem -- "Yes (<20ms / Offline)" --> Play["Play Clean WAV"]
    Mem -- "No" --> API["POST /api/tts"]
    API --> Blob{"Vercel Blob iter4 Cache Hit?"}
    Blob -- "Yes (<30ms, $0)" --> Play
    Blob -- "Legacy iter3 Hit" --> Heal["Auto-Heal: Strip Outer WAV + C2PA"]
    Blob -- "Miss" --> Gem["Gemini TTS (v1beta, #### TRANSCRIPT)"]
    Gem --> Norm["normalizeGeminiAudioToWav (Strip C2PA, -2.5 dBFS, Cosine Fades)"]
    Heal --> After["Next.js after() -> Put iter4 Blob"]
    Norm --> After
    Norm --> Play
    Heal --> Play
    Gem -. "Rate limit / Offline Fallback" .-> Dev["Gender-Matched Enhanced Device Voice"]
```

---

## 3. How Everything Knits Together

When a parent signs up and hands the tablet to their child, **KindVoice** transitions smoothly across all five processes:

1. **Identity & Seeding:** Better Auth issues an `HttpOnly` session cookie backed by Neon Postgres, and `ensureParentHasChild` provisions the child's starting vocabulary and routines.
2. **Sensory State:** `KindVoiceWorkspace` applies `data-sensory-theme` (`calm`, `high-contrast`, `dark-calm`) and `data-reduced-motion` directly to `<html>`, adapting every tile, border, and animation across all four child tabs.
3. **Offline-Resilient Speech:** Every communication action speaks immediately via client-side Web Speech API / Web Audio (or cached private audio clip) *before* asynchronously persisting telemetry to Neon Postgres—so slow school Wi-Fi never delays a child's voice.
4. **Closed Feedback Loop for Parents & SLTs:** Every spoken sentence, Zone check-in, Body Pain Map tap, and Phonics mastery milestone flows into `communication_log` and `phonics_progress`, surfacing in the PIN-locked **SLT Insights** view so parents can spot hidden sensory triggers and share real progress with teachers and therapists.

```mermaid
flowchart LR
    P["Parent / Child Browser (PWA)"] -- "Email/Password + Session Cookie" --> A["Better Auth & proxy.ts"]
    A -- "Verified userId" --> API["Next.js 16 Route Handlers"]
    API -- "Drizzle ORM SQL" --> DB["Neon Postgres (London lhr1)"]
    API -- "Private Put / Authenticated Stream" --> BLOB["Vercel Blob (Private Store)"]
    P -- "Tile / Zone / Pain / Phonics Tap" --> TTS["Web Speech API & Web Audio Synth"]
    P -- "Async Telemetry & Progress" --> API
    DB -- "Child Profile, 96+ Tiles, Schedules, Insights" --> P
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
