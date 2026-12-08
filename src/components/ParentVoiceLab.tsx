"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Award, Check, Shuffle, Sparkles, ThumbsUp, Volume2 } from "lucide-react";
import type { ChildProfileRow } from "@/db/schema";
import {
  VOICE_PERSONAS,
  getPersonaById,
  type SpeechContext,
} from "@/lib/voice-config";
import {
  describePersonaDeviceVoice,
  getAvailableVoices,
  setNeuralAvailable as syncNeuralAvailability,
  speakText,
} from "@/lib/speech";

interface ParentVoiceLabProps {
  activeChild: ChildProfileRow;
  onPromotePersona: (personaId: string) => Promise<void>;
  onFlashStatus: (msg: string) => void;
}

interface LeaderboardEntry {
  candidateId: string;
  wins: number;
  comparisons: number;
  winRate: number;
}

const EVAL_PROMPTS: Array<{
  key: string;
  label: string;
  context: SpeechContext;
  text: string;
}> = [
  {
    key: "aac-water",
    label: "Core AAC Sentence",
    context: "aac",
    text: "I want more water please.",
  },
  {
    key: "sos-loud",
    label: "Urgent SOS Request",
    context: "sos",
    text: "It is too loud. I need my ear defenders please.",
  },
  {
    key: "calm-breathe",
    label: "Calm Regulation Cue",
    context: "calm",
    text: "Breathe in slowly... Breathe out gently. You are safe.",
  },
  {
    key: "phonics-cat",
    label: "UK Phonics Word Blend",
    context: "phonics",
    text: "c... a... t... cat! Well done!",
  },
  {
    key: "diary-park",
    label: "Weekend Diary Story",
    context: "diary",
    text: "On Saturday we went to the park and went on the swings! I loved it!",
  },
];

function pickRandomPair(locale: string): [string, string] {
  const pool =
    locale === "en-US"
      ? VOICE_PERSONAS.map((p) => p.id)
      : VOICE_PERSONAS.filter((p) => p.accent === "en-GB").map((p) => p.id);
  const candidates = pool.length >= 2 ? pool : VOICE_PERSONAS.map((p) => p.id);
  const firstIdx = Math.floor(Math.random() * candidates.length);
  let secondIdx = Math.floor(Math.random() * candidates.length);
  if (secondIdx === firstIdx) {
    secondIdx = (firstIdx + 1) % candidates.length;
  }
  return [candidates[firstIdx], candidates[secondIdx]];
}

export function ParentVoiceLab({
  activeChild,
  onPromotePersona,
  onFlashStatus,
}: ParentVoiceLabProps) {
  const [neuralAvailable, setNeuralAvailable] = useState<boolean | null>(null);
  const [promptIdx, setPromptIdx] = useState(0);
  const [pair, setPair] = useState<[string, string]>(() => [
    "warm-uk-gentle",
    "warm-uk-friendly",
  ]);
  const [revealed, setRevealed] = useState(false);
  const [warmthNote, setWarmthNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [totalVotes, setTotalVotes] = useState(0);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [, setVoicesTick] = useState(0);

  const loadLabData = useCallback(async () => {
    const [ttsRes, evalRes] = await Promise.all([
      fetch("/api/tts", { cache: "no-store" }),
      fetch("/api/voice-eval", { cache: "no-store" }),
    ]);
    if (ttsRes.ok) {
      const tts = await ttsRes.json();
      const avail = Boolean(tts.neuralAvailable);
      setNeuralAvailable(avail);
      syncNeuralAvailability(avail);
    }
    if (evalRes.ok) {
      const ev = await evalRes.json();
      setTotalVotes(ev.totalVotes ?? 0);
      setLeaderboard(ev.leaderboard ?? []);
    }
  }, []);

  useEffect(() => {
    loadLabData();
    const bump = () => {
      getAvailableVoices();
      setVoicesTick((n) => n + 1);
    };
    bump();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.addEventListener("voiceschanged", bump);
      return () =>
        window.speechSynthesis.removeEventListener("voiceschanged", bump);
    }
  }, [loadLabData]);

  const currentPrompt = EVAL_PROMPTS[promptIdx % EVAL_PROMPTS.length];

  function playCandidate(personaId: string) {
    const persona = getPersonaById(personaId);
    speakText(currentPrompt.text, {
      locale: persona.accent,
      voiceEngine: neuralAvailable ? "neural" : activeChild.voiceEngine,
      voicePersona: persona.id,
      context: currentPrompt.context,
      rate: persona.deviceRate,
      pitch: persona.devicePitch,
    });
  }

  async function submitVote(winner: "A" | "B" | "tie") {
    setSubmitting(true);
    try {
      const res = await fetch("/api/voice-eval", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          childId: activeChild.id,
          promptKey: currentPrompt.key,
          candidateA: pair[0],
          candidateB: pair[1],
          winner,
          warmthNote,
        }),
      });
      if (res.ok) {
        setRevealed(true);
        setWarmthNote("");
        await loadLabData();
        onFlashStatus("Voice preference saved to your Eval Loop!");
      }
    } finally {
      setSubmitting(false);
    }
  }

  function nextRound() {
    setRevealed(false);
    setPromptIdx((i) => (i + 1) % EVAL_PROMPTS.length);
    setPair(pickRandomPair(activeChild.voiceLocale));
  }

  return (
    <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* ── Left: Blind A/B Listening Test ── */}
      <section className="lg:col-span-7 rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-xl font-bold text-[var(--kv-ink)] flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[var(--kv-brand)]" />
              Blind A/B Voice Warmth Lab
            </h2>
            <p className="text-sm text-[var(--kv-ink-muted)] mt-0.5">
              Listen to Voice A and Voice B without labels, then pick whichever sounds calmer and warmer for {activeChild.name}. Every vote feeds the voice improvement loop.
            </p>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-xs font-bold ${
              neuralAvailable
                ? "bg-[#DCFCE7] text-[#14532D]"
                : "bg-amber-100 text-amber-900"
            }`}
          >
            {neuralAvailable === null
              ? "Checking engine…"
              : neuralAvailable
              ? "Neural Gemini TTS Active"
              : "Enhanced Device Voices Active"}
          </span>
        </div>

        {neuralAvailable === false && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 text-amber-950 p-3 text-xs leading-relaxed">
            <strong>Want studio-warm neural UK voices?</strong> Add a free{" "}
            <code>GEMINI_API_KEY</code> from Google AI Studio to your Vercel
            environment variables — KindVoice will automatically synthesize with
            Gemini 3.8 Flash TTS and permanently cache repeated tiles in Vercel
            Blob. Right now you’re testing our upgraded prosody-tuned device
            voices.
          </div>
        )}

        {/* Prompt Picker */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {EVAL_PROMPTS.map((p, idx) => (
            <button
              key={p.key}
              type="button"
              onClick={() => {
                setPromptIdx(idx);
                setRevealed(false);
              }}
              className={`rounded-xl border-2 px-3 py-1.5 text-xs font-semibold shrink-0 cursor-pointer ${
                idx === promptIdx
                  ? "border-[var(--kv-brand)] bg-[var(--kv-brand-soft)] text-[var(--kv-ink)]"
                  : "border-[var(--kv-border)] bg-[var(--kv-bg)] text-[var(--kv-ink-muted)]"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Active Clinical Phrase Box */}
        <div className="rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] p-4">
          <span className="text-xs font-bold uppercase text-[var(--kv-brand)]">
            Test Phrase ({currentPrompt.context})
          </span>
          <p className="font-[family-name:var(--font-display)] text-lg font-semibold text-[var(--kv-ink)] mt-1">
            “{currentPrompt.text}”
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
            <button
              type="button"
              onClick={() => playCandidate(pair[0])}
              className="aac-tile rounded-2xl border-2 border-b-4 border-[var(--kv-brand)] bg-[var(--kv-surface)] p-4 flex items-center justify-between gap-3 cursor-pointer"
            >
              <div className="text-left">
                <p className="font-bold text-base text-[var(--kv-ink)]">
                  Play Voice A
                </p>
                <p className="text-xs text-[var(--kv-ink-muted)]">
                  {revealed ? getPersonaById(pair[0]).label : "Blind candidate"}
                </p>
              </div>
              <Volume2 className="w-6 h-6 text-[var(--kv-brand)] shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => playCandidate(pair[1])}
              className="aac-tile rounded-2xl border-2 border-b-4 border-[#7C52D9] bg-[var(--kv-surface)] p-4 flex items-center justify-between gap-3 cursor-pointer"
            >
              <div className="text-left">
                <p className="font-bold text-base text-[var(--kv-ink)]">
                  Play Voice B
                </p>
                <p className="text-xs text-[var(--kv-ink-muted)]">
                  {revealed ? getPersonaById(pair[1]).label : "Blind candidate"}
                </p>
              </div>
              <Volume2 className="w-6 h-6 text-[#7C52D9] shrink-0" />
            </button>
          </div>
        </div>

        {/* Optional Parent Note & Blind Vote Buttons */}
        <input
          value={warmthNote}
          onChange={(e) => setWarmthNote(e.target.value)}
          placeholder="Optional note (e.g. 'Leo smiled at A', 'B felt calmer', 'too fast')"
          className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3.5 py-2.5 text-sm"
        />

        {!revealed ? (
          <div className="grid grid-cols-3 gap-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={() => submitVote("A")}
              className="aac-tile rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white py-3 font-semibold text-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <ThumbsUp className="w-4 h-4" />
              Voice A Warmer
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => submitVote("tie")}
              className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] text-[var(--kv-ink)] py-3 font-semibold text-sm cursor-pointer disabled:opacity-50"
            >
              Both Good
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => submitVote("B")}
              className="aac-tile rounded-xl bg-[#7C52D9] hover:brightness-110 text-white py-3 font-semibold text-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <ThumbsUp className="w-4 h-4" />
              Voice B Warmer
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#DCFCE7] border border-[#22C55E] p-3.5 text-sm text-[#14532D]">
            <span className="font-semibold flex items-center gap-1.5">
              <Check className="w-4 h-4" />
              Revealed: A = {getPersonaById(pair[0]).label} • B ={" "}
              {getPersonaById(pair[1]).label}
            </span>
            <button
              type="button"
              onClick={nextRound}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#15803D] text-white px-4 py-2 text-xs font-bold cursor-pointer"
            >
              <Shuffle className="w-3.5 h-3.5" />
              Next Phrase Pair
            </button>
          </div>
        )}
      </section>

      {/* ── Right: Live Family Eval Leaderboard & 1-Click Promotion ── */}
      <section className="lg:col-span-5 rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-5 flex flex-col gap-4 self-start">
        <div className="flex items-center justify-between">
          <h2 className="font-[family-name:var(--font-display)] text-xl font-bold text-[var(--kv-ink)] flex items-center gap-2">
            <Award className="w-5 h-5 text-[var(--kv-brand)]" />
            Family Voice Leaderboard
          </h2>
          <span className="text-xs font-semibold text-[var(--kv-ink-muted)]">
            {totalVotes} vote{totalVotes === 1 ? "" : "s"}
          </span>
        </div>

        <p className="text-xs text-[var(--kv-ink-muted)]">
          Scores merge with our automated acoustic & phonics eval harness (
          <code>npm run eval:voice</code>). Promote any persona for{" "}
          {activeChild.name} in one click.
        </p>

        <div className="flex flex-col gap-2.5">
          {VOICE_PERSONAS.map((persona) => {
            const stat = leaderboard.find((l) => l.candidateId === persona.id);
            const isActive = activeChild.voicePersona === persona.id;
            return (
              <div
                key={persona.id}
                className={`rounded-xl border-2 p-3.5 flex flex-col gap-2 ${
                  isActive
                    ? "border-[var(--kv-brand)] bg-[var(--kv-brand-soft)]/60"
                    : "border-[var(--kv-border)] bg-[var(--kv-bg)]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-sm text-[var(--kv-ink)]">
                      {persona.label}
                    </p>
                    <p className="text-xs text-[var(--kv-ink-muted)]">
                      {persona.tagline}
                    </p>
                    {!neuralAvailable && (
                      <p className="text-[11px] font-medium text-[var(--kv-brand-dark)] mt-1">
                        Playing via:{" "}
                        {describePersonaDeviceVoice(persona.id) ??
                          "Loading browser voices…"}
                      </p>
                    )}
                  </div>
                  {stat && (
                    <span className="rounded-full bg-[var(--kv-surface)] border border-[var(--kv-border)] px-2.5 py-0.5 text-xs font-bold text-[var(--kv-brand)] shrink-0">
                      {stat.winRate}% ({stat.wins}/{stat.comparisons})
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => playCandidate(persona.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--kv-border)] bg-[var(--kv-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--kv-ink)] cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-[var(--kv-brand)]" />
                    Preview
                  </button>
                  <button
                    type="button"
                    disabled={isActive}
                    onClick={() => onPromotePersona(persona.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                      isActive
                        ? "bg-[#22C55E] text-white cursor-default"
                        : "bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white"
                    }`}
                  >
                    {isActive ? "Active Voice ✓" : `Use for ${activeChild.name}`}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
