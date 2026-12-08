# KindVoice — Voice Eval Improvement Loop Report

**Run Date:** 2026-12-08T12:16:39.805Z  
**Dataset:** 24 clinical prompts (AAC, SOS, Calm, UK Phonics Phases 1–5, Weekend Diary)  
**Winning Candidate:** `iter2-warm-calibrated` (**97.9/100**, +17.4 pts vs Iteration 0 Baseline)

## Iteration Leaderboard

| Rank | Candidate | Composite | Warmth (/5) | Sensory Safety (/5) | Phonics Purity (/5) | Pacing (/5) | Avg WPM | Vol StdDev | Clip-Free | Gates |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | `iter2-warm-calibrated` (Iteration 2 — Warm Calibrated UK Voice + Sensory Loudness Guard) | **97.9** | 5 | 5 | 4.97 | 4.92 | 124 | ±0.78 dB | 100% | ✅ PASS |
| 2 | `iter1-prosody-phonics` (Iteration 1 — Pure-Phonics Map + Autism-Calm Pacing) | **97.5** | 5 | 5 | 4.97 | 4.89 | 127 | ±0.92 dB | 100% | ✅ PASS |
| 3 | `iter0-baseline` (Iteration 0 — Raw Baseline (Unshaped UK TTS)) | **80.5** | 4.31 | 4.6 | 4.49 | 3.74 | 171 | ±3.41 dB | 83% | ❌ Clipping detected (83% clean) |

## How Each Iteration Improved the Voice
- **Iteration 0 (`iter0-baseline`):** Unshaped raw text at brisk 195 WPM with raw single-letter phonics (`s`, `a`, `m`) read as letter names and higher sibilant harshness.
- **Iteration 1 (`iter1-prosody-phonics`):** Added `prepareSpeechText()` pure-phonics pronunciation cues, calm comma-pause shaping, and autism-friendly ~148 WPM pacing.
- **Iteration 2 (`iter2-warm-calibrated`):** Added warm vocal body boost (`220 Hz`), harsh-sibilant roll-off (`4.2 kHz`), gentle compression, and `-2.5 dB` ceiling limiter for sensory-safe consistency.
- **Iteration 3 (`iter3-gemini-*`, ready when `GEMINI_API_KEY` is added):** Evaluates Gemini 3.8 Flash Neural UK English personas (`Sulafat`, `Kore`) with context-steered warmth prompts and multimodal SLT audio judging.
