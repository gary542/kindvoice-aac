"use client";

import React, { useEffect, useState } from "react";
import { Trash2, Volume2 } from "lucide-react";
import { AacSymbol } from "@/components/AacSymbol";
import {
  buildChildSpeechOptions,
  initSpeechEngine,
  speakText,
  unlockAudioContext,
} from "@/lib/speech";
import { ACTIVE_VOICE_CONFIG } from "@/lib/voice-config";
import { prefetchPhrase, prewarmPhrases } from "@/lib/speech-prewarm";

const DEMO_SPEECH_OPTS = buildChildSpeechOptions(
  {
    voiceLocale: "en-US",
    voiceName: null,
    voiceEngine: "static",
    voicePersona: ACTIVE_VOICE_CONFIG.defaultPersonaId,
  },
  "aac"
);

const DEMO_TILES = [
  { label: "I", spoken: "I", symbol: "me", bg: "#FEF6D8", border: "#D99B16", text: "#3B2B04" },
  { label: "want", spoken: "want", symbol: "hand-reach", bg: "#DFF7E5", border: "#2A9D58", text: "#0E331D" },
  { label: "need", spoken: "need", symbol: "star-hand", bg: "#DFF7E5", border: "#2A9D58", text: "#0E331D" },
  { label: "help", spoken: "help please", symbol: "life-buoy", bg: "#FDE2DF", border: "#C84630", text: "#4E1108" },
  { label: "ear defenders", spoken: "my ear defenders", symbol: "headphones", bg: "#FDE2DF", border: "#C84630", text: "#4E1108" },
  { label: "quiet break", spoken: "a quiet break", symbol: "pause-break", bg: "#E0EFFE", border: "#3B82F6", text: "#0F2952" },
  { label: "water", spoken: "water", symbol: "water", bg: "#FFEDD8", border: "#E07A22", text: "#431D05" },
  { label: "please", spoken: "please", symbol: "hands-please", bg: "#FCE4F0", border: "#D64E8B", text: "#4A0F2C" },
];

export function LandingPreviewStrip() {
  const [words, setWords] = useState<string[]>(["I", "want", "a quiet break"]);

  useEffect(() => {
    const controller = new AbortController();
    void initSpeechEngine().then(() => {
      if (controller.signal.aborted) return;
      void prewarmPhrases(
        [
          ...DEMO_TILES.map((t) => ({ text: t.spoken, context: "aac" as const })),
          { text: "I want a quiet break", context: "aac" as const },
        ],
        DEMO_SPEECH_OPTS,
        { concurrency: 3, synthesizeMissing: 4, signal: controller.signal }
      );
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (words.length < 2) return;
    const phrase = words.join(" ");
    const timer = setTimeout(() => {
      void prefetchPhrase(phrase, DEMO_SPEECH_OPTS);
    }, 150);
    return () => clearTimeout(timer);
  }, [words]);

  function tapTile(tile: (typeof DEMO_TILES)[number]) {
    unlockAudioContext();
    speakText(tile.spoken, DEMO_SPEECH_OPTS);
    setWords((prev) => [...prev.slice(-5), tile.spoken]);
  }

  return (
    <div className="rounded-3xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-4 sm:p-5 shadow-sm">
      <div className="flex items-center justify-between gap-2 mb-3">
        <span className="text-xs font-semibold text-[var(--kv-ink-muted)]">
          Try tapping a tile — instant offline Eve voice preview
        </span>
        <span className="text-xs font-semibold text-[var(--kv-brand)]">
          Fitzgerald Key colour coding
        </span>
      </div>

      {/* Live Sentence Bar */}
      <div className="rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] p-2.5 flex items-center justify-between gap-2 mb-3.5">
        <div className="flex flex-wrap items-center gap-1.5 min-h-[38px] px-1">
          {words.length === 0 ? (
            <span className="text-sm text-[var(--kv-ink-muted)]">
              Tap pictures below to build a sentence…
            </span>
          ) : (
            words.map((w, i) => (
              <span
                key={`${w}-${i}`}
                className="rounded-lg bg-[var(--kv-surface)] border border-[var(--kv-border)] px-2.5 py-1 text-sm font-semibold text-[var(--kv-ink)]"
              >
                {w}
              </span>
            ))
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              unlockAudioContext();
              speakText(words.join(" "), DEMO_SPEECH_OPTS);
            }}
            disabled={words.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] disabled:opacity-40 text-white px-3.5 py-2 text-sm font-semibold cursor-pointer"
          >
            <Volume2 className="w-4 h-4" />
            Speak
          </button>
          <button
            type="button"
            onClick={() => setWords([])}
            aria-label="Clear preview sentence"
            className="rounded-xl border border-[var(--kv-border)] bg-[var(--kv-surface)] p-2 text-[var(--kv-ink-muted)] hover:text-[var(--kv-ink)] cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 8 Interactive Tactile AAC Tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {DEMO_TILES.map((tile) => (
          <button
            key={tile.label}
            type="button"
            onClick={() => tapTile(tile)}
            style={{
              backgroundColor: tile.bg,
              borderColor: tile.border,
              color: tile.text,
            }}
            className="aac-tile rounded-2xl border-2 border-b-4 p-3 flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer"
          >
            <AacSymbol symbolKey={tile.symbol} size={28} />
            <span className="font-semibold text-sm leading-tight">
              {tile.label}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
