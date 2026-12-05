# Contributing to KindVoice

Thank you for helping give non-verbal autistic children and their families a calmer, more empowering way to communicate and learn!

## High-Impact Areas Welcome for Contributions
- **AAC Symbols & Vocabulary Packs:** Additional open-licensed SVG symbols (e.g. Mulberry CC BY-SA), regional/cultural food & school boards, and multi-language packs.
- **Phonics & Literacy:** Additional UK Letters & Sounds Phase 1–5 word sets, tricky words, and US/international phonics progressions.
- **Accessibility & Sensory Safety:** Eye-gaze support, two-switch scanning, auditory scanning, dyslexic-friendly options, and offline PWA caching improvements.
- **Home–School Collaboration:** Printable social stories, teacher/SLT read-only invite links, and multi-photo weekend albums.

## Guiding Principles
1. **Sensory safety first:** Avoid flashing animations, loud buzzers, harsh error states, or cluttered layouts.
2. **Child privacy & safeguarding:** Keep all uploaded child photos and voice recordings strictly authenticated behind per-user private storage (`/api/media`).
3. **Never block a child's voice on the network:** Speech synthesis should always trigger immediately, with database logging handled asynchronously.

## Local Development Workflow
1. Fork the repository and create a feature branch (`git checkout -b feat/my-improvement`).
2. Run `npm install`, copy `.env.example` to `.env.local`, and run `npm run db:push`.
3. Verify TypeScript and production build pass cleanly:
   ```bash
   npx tsc --noEmit && npm run build
   ```
4. Open a pull request describing how your change helps children, parents, or carers.
