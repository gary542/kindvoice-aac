# KindVoice — Calm AAC Communication, Weekend Photo Diary & Non-Verbal Phonics

**Live app:** https://kindvoice-aac.vercel.app

KindVoice is an open-source, sensory-safe **Augmentative and Alternative Communication (AAC)**, distress-support, visual-routine, photo-diary, and **non-verbal UK Synthetic Phonics (Phases 1–5)** web application built for non-verbal autistic children, their families, special needs schools, and Speech & Language Therapists (SLTs).

Born from a parent's real need to help their 8-year-old non-verbal autistic son communicate calmly and reduce distress, KindVoice brings together the strongest evidence-based features from leading AAC and literacy apps into one free, customisable platform that runs on **Vercel's Free (Hobby) tier** and installs like a native tablet app (PWA).

---

## Key Features

### 1. Talk — Robust AAC Core + Fringe Board
- **Fitzgerald Key Colour Coding:** Clinically standard colour-coded parts of speech (Pronouns, Verbs, Describing/Feelings, Nouns, Social, Questions, Urgent) — toggleable for calm low-arousal, high-contrast, or dark-calm palettes.
- **LAMP-Style Consistent Core Spots:** Optional Motor-Planning Lock keeps core words pinned in the exact same positions so children build muscle memory.
- **WordPower-Inspired Smart Next-Word Predictions:** Suggests natural follow-up words as the child builds a sentence.
- **Progressive Disclosure & Flexible Grid Sizes:** Scale smoothly from extra-large `2×2` beginner grids up to `6×4` robust core boards, and hide/reveal individual tiles as vocabulary grows.
- **Quick-Fire Full Phrases:** One-tap sentences for urgent everyday needs (*"I need help"*, *"It's too loud"*, *"Toilet please"*, *"I need a break"*).
- **Custom Family Photos & Voice Clips:** Parents can upload real photos (favourite toys, snacks, family members, teachers) and record custom voice clips directly in the browser — stored privately with per-family authentication.

### 2. Calm & Pain — Distress Prevention Toolkit
- **Always-Visible 1-Tap SOS ("I Need Help") Bar:** Accessible from anywhere in the app so distress never escalates while hunting through folders.
- **Zones of Regulation Check-In:** Blue, Green, Yellow, and Red zones paired with tailored calming choices.
- **Interactive Body Pain Map:** Tap head, ears, teeth, throat, chest, tummy, arms, legs, or feet with intensity (*"a little"* / *"a lot"*) to communicate hidden physical discomfort or sensory overload.
- **Guided Breathing Bubble & Sensory Requests:** Gentle 4-second inhale/exhale bubble (respects Reduced Motion) plus 1-tap requests for ear defenders, quiet corner, dim lights, water, or deep pressure.

### 3. Routine — First–Then Board & Visual Schedules
- **Choiceworks-Style First–Then Board:** Clear visual bridge (*"First: Phonics → Then: Tablet Time"*) to ease tricky transitions.
- **Multi-Step Visual Checklists:** Morning Routine, Bedtime Wind-Down, and custom schedules with tap-to-speak steps and gentle celebration chimes.
- **Calm Visual Waiting Timer:** Shrinking visual progress bar (1, 2, 5, or 10 minutes) with a soft chime instead of jarring alarms.

### 4. Phonics — Non-Verbal UK Synthetic Phonics Studio (Phases 1–5)
Designed specifically for **non-speaking learners** (100% receptive and touch-based — zero oral speaking required):
- **Phase 1:** Offline Web Audio environmental sound explorer & matching.
- **Phases 2–3:** Pure phoneme soundboards and colour-coded fused digraph/trigraph cards (`sh`, `ch`, `th`, `ai`, `ee`, `igh`, `oa`).
- **Phases 4–5:** Interactive **Elkonin Sound Boxes** for left-to-right word blending and alternative spellings.
- **Errorless Receptive Games:** Gentle encouragement and soft dimming on wrong taps — never harsh buzzers or red X's.
- **Avaz-Style Picture-to-Text Symbol Keyboard:** Vowel-highlighted lowercase keyboard with digraph keys that automatically displays matching AAC symbols above words the child spells.

### 5. Daily & Weekend Photo Diary ("Show My Teacher")
- **Home–School Bridge:** Parents upload private weekend photos, write short stories, choose feeling/category badges, and optionally record voice narration.
- **Interactive Child Sharing:** Children tap photos to hear their story read aloud, tap reaction pills (*"I loved it!"*, *"Do it again!"*, *"Look at this!"*), open a distraction-free full-screen **"Show My Teacher"** card for Monday circle time, or print a **Weekend News** sheet.

### 6. PIN-Protected Parent & Carer Hub + Accessibility
- **Individual Family Accounts:** Every parent has their own saved login with support for multiple child profiles.
- **4-Digit Parent PIN Lock:** Keeps Child Mode safe from accidental edits or sign-outs (default PIN: `1234`, customisable per child).
- **Accessibility Controls:** UK English (`en-GB`) & US English (`en-US`) voice selector, speed & pitch controls, **Tap Dwell Anti-Double-Tap Guard** (for tremor or stimming), **Single-Switch / Keyboard Auto-Scanning** (Space/Enter), High Contrast, Dark Calm, and Reduced Motion.
- **Printable Communication Passport & Low-Tech Core Board:** One-click clean print layout for teachers, respite carers, hospital visits, and waterproof laminated boards.

---

## Tech Stack (100% Vercel Free Tier Friendly)

- **Framework:** Next.js 16 (App Router, Turbopack, `proxy.ts`) + React 19 + Tailwind CSS v4
- **Database:** Neon Postgres (Vercel Marketplace Free Tier) + Drizzle ORM
- **Authentication:** Better Auth (self-hosted email/password + signed cookie cache, unlimited free accounts)
- **Private Media Storage:** Vercel Blob (Private store — authenticated per-user streaming via `/api/media`)
- **Voice & Audio:** Web Speech API (`en-GB` / `en-US`) + Web Audio API (offline-resilient)

---

## Self-Hosting & Local Development

### 1. Clone and install
```bash
git clone https://github.com/gary542/kindvoice-aac.git
cd kindvoice-aac
npm install
```

### 2. Configure environment variables
Copy `.env.example` to `.env.local` and fill in your Neon Postgres URL, Vercel Blob token, and Better Auth secret:

```bash
cp .env.example .env.local
```

Generate a random auth secret with:
```bash
openssl rand -base64 32
```

### 3. Push the database schema & start locally
```bash
npm run db:push
npm run dev
```
Open [http://localhost:3000](http://localhost:3000).

### 4. Deploy to Vercel (Free Hobby Tier)
```bash
npx vercel link
npx vercel integration add neon --billing-plan free_v3
npx vercel blob create-store kindvoice-media --access private
npx vercel env add BETTER_AUTH_SECRET production
npx vercel env add BETTER_AUTH_URL production
npx vercel deploy --prod
```

---

## Architecture & Engineering Docs

- Full process-by-process breakdown with Mermaid diagrams: [`docs/BUILD_BRIEF.md`](docs/BUILD_BRIEF.md)
- Interactive architecture explorer: [`docs/ARCHITECTURE_VIEWER.html`](docs/ARCHITECTURE_VIEWER.html)

---

## Contributing

Contributions from parents, carers, Speech & Language Therapists, special education teachers, designers, and developers are warmly welcomed! See [`CONTRIBUTING.md`](CONTRIBUTING.md) to get started.

## License

Released under the [MIT License](LICENSE) — free for families, schools, charities, and communities worldwide.
