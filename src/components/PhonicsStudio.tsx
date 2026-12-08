"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  Award,
  BookOpen,
  Delete,
  Ear,
  Keyboard,
  Puzzle,
  RefreshCw,
  Sparkles,
  Trash2,
  Volume2,
} from "lucide-react";
import type { AacTileRow, ChildProfileRow, PhonicsProgressRow } from "@/db/schema";
import {
  PHASE_1_SOUNDS,
  PHONICS_ITEMS,
  PHONICS_PHASES_META,
  PHONICS_WORDS,
  type PhonicsItem,
  type PhonicsWord,
} from "@/data/phonics-uk";
import { AacSymbol } from "@/components/AacSymbol";
import { playEnvironmentalSynth, speakText } from "@/lib/speech";

interface PhonicsStudioProps {
  child: ChildProfileRow;
  tiles: AacTileRow[];
  progress: PhonicsProgressRow[];
  onRecordProgress: (payload: {
    phase: number;
    itemKey: string;
    success: boolean;
    label: string;
  }) => Promise<void>;
}

type StudioMode = "sounds" | "elkonin" | "match" | "keyboard";

const KEYBOARD_ROWS = [
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l"],
  ["z", "x", "c", "v", "b", "n", "m"],
];
const VOWELS = new Set(["a", "e", "i", "o", "u"]);
const DIGRAPH_KEYS = ["sh", "ch", "th", "ee", "ai", "oo", "oa", "igh", "ay", "ea"];

export function PhonicsStudio({
  child,
  tiles,
  progress,
  onRecordProgress,
}: PhonicsStudioProps) {
  const [selectedPhase, setSelectedPhase] = useState<1 | 2 | 3 | 4 | 5>(
    (Math.min(5, Math.max(1, child.phonicsPhase)) as 1 | 2 | 3 | 4 | 5) || 2
  );
  const [mode, setMode] = useState<StudioMode>("sounds");

  // Elkonin Sound Box state
  const phaseWords = useMemo(() => {
    const exact = PHONICS_WORDS.filter((w) => w.phase === selectedPhase);
    return exact.length > 0 ? exact : PHONICS_WORDS.filter((w) => w.phase === 2);
  }, [selectedPhase]);
  const [wordIdx, setWordIdx] = useState(0);
  const currentWord: PhonicsWord = phaseWords[wordIdx % phaseWords.length];
  const [placedChunks, setPlacedChunks] = useState<string[]>([]);
  const [wordSolved, setWordSolved] = useState(false);

  // Errorless Receptive Matching Game state
  const [matchRound, setMatchRound] = useState(0);
  const [dimmedWrongKeys, setDimmedWrongKeys] = useState<string[]>([]);
  const [matchBanner, setMatchBanner] = useState<string>(
    "Tap Listen, then tap the matching card!"
  );

  // Picture-to-Text Keyboard state
  const [typedText, setTypedText] = useState("");

  const speechOpts = {
    locale: child.voiceLocale,
    voiceName: child.voiceName,
    voiceEngine: child.voiceEngine,
    voicePersona: child.voicePersona,
    context: "phonics" as const,
    rate: Math.max(0.75, child.voiceRate - 0.08),
    pitch: child.voicePitch,
  };

  const progressMap = useMemo(() => {
    const map = new Map<string, PhonicsProgressRow>();
    for (const row of progress) {
      map.set(row.itemKey, row);
    }
    return map;
  }, [progress]);

  const phaseItems = useMemo(
    () => PHONICS_ITEMS.filter((item) => item.phase === selectedPhase),
    [selectedPhase]
  );

  // Deterministic, stable 4 choices for Listen & Match
  const matchOptions = useMemo(() => {
    if (selectedPhase === 1) {
      const target = PHASE_1_SOUNDS[matchRound % PHASE_1_SOUNDS.length];
      const others = PHASE_1_SOUNDS.filter((s) => s.key !== target.key).slice(0, 3);
      const list = [target, ...others];
      // Rotate order by round so answer isn't always first
      const shift = matchRound % list.length;
      return {
        kind: "env" as const,
        targetKey: target.key,
        targetLabel: target.label,
        playPrompt: () => {
          playEnvironmentalSynth(target.synthType);
          setTimeout(() => speakText(target.spokenHint, speechOpts), 750);
        },
        cards: [...list.slice(shift), ...list.slice(0, shift)].map((s) => ({
          key: s.key,
          title: s.label,
          subtitle: s.soundCue,
          symbolKey: s.symbolKey,
          color: "#0D9488",
        })),
      };
    }

    const pool = phaseItems.length >= 4 ? phaseItems : PHONICS_ITEMS.slice(0, 8);
    const target = pool[matchRound % pool.length];
    const distractors = pool.filter((p) => p.key !== target.key).slice(0, 3);
    const list = [target, ...distractors];
    const shift = (matchRound * 3 + 1) % list.length;
    return {
      kind: "phoneme" as const,
      targetKey: target.key,
      targetLabel: target.grapheme,
      playPrompt: () => {
        speakText(
          `Find the sound ${target.pureSoundPrompt}, as in ${target.exampleWord}`,
          speechOpts
        );
      },
      cards: [...list.slice(shift), ...list.slice(0, shift)].map((p) => ({
        key: p.key,
        title: p.grapheme,
        subtitle: p.exampleWord,
        symbolKey: p.symbolKey,
        color: p.color,
      })),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPhase, matchRound, phaseItems]);

  // Shuffled bank of sound tiles for the active Elkonin word
  const elkoninBank = useMemo(() => {
    const distractors = ["s", "m", "p", "sh", "ee", "t"].filter(
      (d) => !currentWord.chunks.includes(d)
    );
    const combined = [...currentWord.chunks, distractors[0], distractors[1]];
    // Stable pseudo-shuffle based on word length
    return combined
      .map((chunk, idx) => ({ chunk, sortKey: (idx * 7 + currentWord.word.length) % 11 }))
      .sort((a, b) => a.sortKey - b.sortKey)
      .map((x) => x.chunk);
  }, [currentWord]);

  function handleSelectElkoninTile(chunk: string) {
    if (wordSolved) return;
    const expected = currentWord.chunks[placedChunks.length];
    speakText(chunk, { ...speechOpts, rate: 0.78 });

    if (chunk === expected) {
      const next = [...placedChunks, chunk];
      setPlacedChunks(next);
      if (next.length === currentWord.chunks.length) {
        setWordSolved(true);
        setTimeout(() => {
          playEnvironmentalSynth("chime-success");
          speakText(
            `${currentWord.chunks.join(" ")}... ${currentWord.word}! Well done!`,
            speechOpts
          );
        }, 350);
        onRecordProgress({
          phase: currentWord.phase,
          itemKey: `word:${currentWord.word}`,
          success: true,
          label: `Blended "${currentWord.word}"`,
        });
      }
    } else {
      // Gentle errorless guidance — never harsh buzzers
      speakText(`Listen carefully… the next sound is ${expected}`, speechOpts);
    }
  }

  function handleNextElkoninWord() {
    setWordIdx((i) => i + 1);
    setPlacedChunks([]);
    setWordSolved(false);
  }

  async function handleMatchCardTap(cardKey: string, cardTitle: string) {
    if (cardKey === matchOptions.targetKey) {
      playEnvironmentalSynth("chime-success");
      setMatchBanner(`Brilliant! You found "${cardTitle}"!`);
      speakText(`Well done! That is ${cardTitle}.`, speechOpts);
      await onRecordProgress({
        phase: selectedPhase,
        itemKey: cardKey,
        success: true,
        label: `Matched "${cardTitle}"`,
      });
      setTimeout(() => {
        setDimmedWrongKeys([]);
        setMatchRound((r) => r + 1);
        setMatchBanner("Tap Listen for the next sound!");
      }, 1400);
    } else {
      // Errorless gentle fade
      setDimmedWrongKeys((prev) =>
        prev.includes(cardKey) ? prev : [...prev, cardKey]
      );
      setMatchBanner("Good try! Tap Listen again — you've got this.");
      await onRecordProgress({
        phase: selectedPhase,
        itemKey: matchOptions.targetKey,
        success: false,
        label: matchOptions.targetLabel,
      });
    }
  }

  function handleTapPhonemeCard(item: PhonicsItem) {
    speakText(`${item.pureSoundPrompt}. ${item.mnemonic}.`, speechOpts);
    onRecordProgress({
      phase: item.phase,
      itemKey: item.key,
      success: true,
      label: `Practised /${item.grapheme}/`,
    });
  }

  // Match typed words to known AAC symbols or phonics words for Avaz-style Picture-to-Text Bridge
  const matchedSymbols = useMemo(() => {
    const words = typedText
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    return words.map((w) => {
      const tileMatch = tiles.find(
        (t) => t.label.toLowerCase() === w || t.spokenText.toLowerCase() === w
      );
      if (tileMatch) {
        return {
          word: w,
          symbolKey: tileMatch.symbolKey,
          imagePathname: tileMatch.imagePathname,
        };
      }
      const phonicsMatch = PHONICS_WORDS.find((p) => p.word === w);
      if (phonicsMatch) {
        return { word: w, symbolKey: phonicsMatch.symbolKey, imagePathname: null };
      }
      return { word: w, symbolKey: null, imagePathname: null };
    });
  }, [typedText, tiles]);

  const phaseMeta = PHONICS_PHASES_META.find((p) => p.phase === selectedPhase)!;
  const masteredInPhase = progress.filter(
    (p) => p.phase === selectedPhase && p.mastered
  ).length;

  return (
    <div className="flex flex-col gap-4">
      {/* ── UK Synthetic Phonics Phase Bar (Phases 1–5) ── */}
      <div className="rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--kv-ink)]">
              {phaseMeta.title}
            </h2>
            <p className="text-sm text-[var(--kv-ink-muted)]">
              {phaseMeta.subtitle}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--kv-brand-soft)] text-[var(--kv-ink)] px-3.5 py-1.5 text-sm font-semibold">
            <Award className="w-4 h-4 text-[var(--kv-brand)]" />
            {masteredInPhase} sounds mastered in Phase {selectedPhase}
          </span>
        </div>

        <div className="grid grid-cols-5 gap-2">
          {PHONICS_PHASES_META.map((p) => {
            const active = selectedPhase === p.phase;
            return (
              <button
                key={p.phase}
                type="button"
                onClick={() => {
                  setSelectedPhase(p.phase);
                  setPlacedChunks([]);
                  setWordSolved(false);
                  setDimmedWrongKeys([]);
                  setMatchRound(0);
                }}
                className={`rounded-xl border-2 py-2.5 px-2 text-center font-semibold text-xs sm:text-sm transition-colors cursor-pointer ${
                  active
                    ? "border-[var(--kv-brand)] bg-[var(--kv-brand)] text-white"
                    : "border-[var(--kv-border)] bg-[var(--kv-bg)] text-[var(--kv-ink)] hover:border-[var(--kv-brand)]"
                }`}
              >
                {p.shortTitle}
              </button>
            );
          })}
        </div>

        {/* Studio Activity Tabs */}
        <div className="mt-3 pt-3 border-t border-[var(--kv-border)] grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            { id: "sounds" as const, label: "Soundboard", icon: BookOpen },
            { id: "elkonin" as const, label: "Sound Boxes", icon: Puzzle },
            { id: "match" as const, label: "Listen & Match", icon: Ear },
            { id: "keyboard" as const, label: "Symbol Keyboard", icon: Keyboard },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = mode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id)}
                className={`inline-flex items-center justify-center gap-2 rounded-xl border-2 py-2.5 px-3 text-sm font-semibold cursor-pointer ${
                  active
                    ? "border-[var(--kv-brand)] bg-[var(--kv-brand-soft)] text-[var(--kv-ink)]"
                    : "border-[var(--kv-border)] bg-[var(--kv-surface)] text-[var(--kv-ink-muted)] hover:text-[var(--kv-ink)]"
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ── MODE 1: SOUNDBOARD (Phase 1 Environmental OR Phases 2–5 Pure Phonemes & Digraphs) ── */}
      {mode === "sounds" && (
        <section className="rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-4 sm:p-5">
          {selectedPhase === 1 ? (
            <>
              <p className="text-sm text-[var(--kv-ink-muted)] mb-3">
                Tap any card to hear a calm everyday sound — great for tuning listening skills without needing speech.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                {PHASE_1_SOUNDS.map((sound) => (
                  <button
                    key={sound.key}
                    type="button"
                    onClick={() => {
                      playEnvironmentalSynth(sound.synthType);
                      setTimeout(() => speakText(sound.spokenHint, speechOpts), 750);
                      onRecordProgress({
                        phase: 1,
                        itemKey: sound.key,
                        success: true,
                        label: `Explored ${sound.label}`,
                      });
                    }}
                    className="aac-tile rounded-2xl border-2 border-b-4 border-[#0D9488] bg-[#E6F7F5] text-[#0E3F3B] p-5 flex flex-col items-center gap-2.5 text-center cursor-pointer"
                  >
                    <AacSymbol symbolKey={sound.symbolKey} size={44} />
                    <span className="font-[family-name:var(--font-display)] text-xl font-semibold">
                      {sound.label}
                    </span>
                    <span className="text-xs font-medium opacity-80">
                      {sound.soundCue}
                    </span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-[var(--kv-ink-muted)] mb-3">
                Tap a letter or fused digraph card to hear the pure phonics sound and its picture anchor.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {phaseItems.map((item) => {
                  const stat = progressMap.get(item.key);
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => handleTapPhonemeCard(item)}
                      style={{ borderColor: item.color }}
                      className="aac-tile relative rounded-2xl border-2 border-b-4 bg-[var(--kv-bg)] p-4 flex flex-col items-center gap-2 text-center cursor-pointer"
                    >
                      {stat?.mastered && (
                        <span
                          title="Mastered"
                          className="absolute top-2 right-2 rounded-full bg-[#DCFCE7] text-[#15803D] p-1"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                        </span>
                      )}
                      {item.isDigraph && (
                        <span
                          style={{ backgroundColor: item.color }}
                          className="text-[10px] font-bold uppercase tracking-wide text-white px-2 py-0.5 rounded-full"
                        >
                          Fused sound
                        </span>
                      )}
                      <span
                        style={{ color: item.color }}
                        className="font-[family-name:var(--font-display)] text-4xl sm:text-5xl font-bold leading-none py-1"
                      >
                        {item.grapheme}
                      </span>
                      <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--kv-ink)]">
                        <AacSymbol symbolKey={item.symbolKey} size={20} />
                        <span>{item.exampleWord}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </section>
      )}

      {/* ── MODE 2: INTERACTIVE ELKONIN SOUND BOXES (Non-Verbal Blending) ── */}
      {mode === "elkonin" && (
        <section className="rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <h3 className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--kv-ink)]">
                Elkonin Sound Boxes — Build & Blend the Word
              </h3>
              <p className="text-sm text-[var(--kv-ink-muted)]">
                Tap the sound tiles in order from left to right. No speaking needed!
              </p>
            </div>
            <button
              type="button"
              onClick={handleNextElkoninWord}
              className="inline-flex items-center gap-1.5 rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-4 py-2 text-sm font-semibold text-[var(--kv-ink)] hover:border-[var(--kv-brand)] cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Next Word
            </button>
          </div>

          <div className="flex flex-col items-center gap-5 rounded-2xl bg-[var(--kv-bg)] border border-[var(--kv-border)] p-6">
            {/* Picture Anchor & Listen Hint */}
            <button
              type="button"
              onClick={() =>
                speakText(
                  `${currentWord.word}. ${currentWord.chunks.join("… ")}`,
                  speechOpts
                )
              }
              className="flex flex-col items-center gap-2 rounded-2xl border-2 border-[var(--kv-brand)] bg-[var(--kv-surface)] px-8 py-4 cursor-pointer hover:bg-[var(--kv-brand-soft)]/50"
            >
              <AacSymbol symbolKey={currentWord.symbolKey} size={56} />
              <span className="text-sm font-semibold text-[var(--kv-ink-muted)]">
                {currentWord.hint}
              </span>
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--kv-brand)]">
                <Volume2 className="w-4 h-4" />
                Tap to hear word
              </span>
            </button>

            {/* Elkonin Sound Boxes */}
            <div className="flex flex-col items-center gap-2">
              <div className="flex items-center gap-3 flex-wrap justify-center">
                {currentWord.chunks.map((chunk, idx) => {
                  const filled = placedChunks[idx];
                  const isCurrentSlot = idx === placedChunks.length && !wordSolved;
                  return (
                    <div
                      key={`${currentWord.word}-${idx}`}
                      className={`w-20 h-20 sm:w-24 sm:h-24 rounded-2xl border-3 flex items-center justify-center font-[family-name:var(--font-display)] text-4xl font-bold transition-all ${
                        filled
                          ? "border-[#22C55E] bg-[#DCFCE7] text-[#14532D]"
                          : isCurrentSlot
                          ? "border-[var(--kv-brand)] bg-[var(--kv-surface)] ring-4 ring-[var(--kv-brand)]/20 text-[var(--kv-ink-muted)]"
                          : "border-dashed border-[var(--kv-border)] bg-[var(--kv-surface)] text-transparent"
                      }`}
                    >
                      {filled ?? "•"}
                    </div>
                  );
                })}
              </div>
              {/* Left-to-right blending arrow */}
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--kv-brand)] mt-1">
                <span>Blend left to right</span>
                <ArrowRight className="w-4 h-4" />
              </div>
            </div>

            {wordSolved ? (
              <div className="flex flex-col items-center gap-3 text-center">
                <p className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#15803D]">
                  You built “{currentWord.word}”!
                </p>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => speakText(currentWord.word, speechOpts)}
                    className="inline-flex items-center gap-2 rounded-xl bg-[var(--kv-brand)] text-white px-5 py-3 font-semibold cursor-pointer"
                  >
                    <Volume2 className="w-5 h-5" />
                    Hear “{currentWord.word}”
                  </button>
                  <button
                    type="button"
                    onClick={handleNextElkoninWord}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#22C55E] text-white px-5 py-3 font-semibold cursor-pointer"
                  >
                    Next Word
                    <ArrowRight className="w-5 h-5" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                {elkoninBank.map((chunk, i) => (
                  <button
                    key={`${chunk}-${i}`}
                    type="button"
                    onClick={() => handleSelectElkoninTile(chunk)}
                    className="aac-tile min-w-[74px] rounded-2xl border-2 border-b-4 border-[var(--kv-brand)] bg-[var(--kv-surface)] px-5 py-3.5 font-[family-name:var(--font-display)] text-3xl font-bold text-[var(--kv-ink)] hover:bg-[var(--kv-brand-soft)] cursor-pointer"
                  >
                    {chunk}
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* ── MODE 3: ERRORLESS RECEPTIVE LISTEN & MATCH GAME ── */}
      {mode === "match" && (
        <section className="rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-5">
          <div className="flex flex-col items-center text-center gap-3 mb-5">
            <h3 className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--kv-ink)]">
              Listen & Tap the Matching Sound
            </h3>
            <p className="text-sm font-medium text-[var(--kv-ink-muted)]">
              {matchBanner}
            </p>
            <button
              type="button"
              onClick={matchOptions.playPrompt}
              className="aac-tile inline-flex items-center gap-2.5 rounded-2xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white px-7 py-4 text-lg font-semibold cursor-pointer"
            >
              <Volume2 className="w-6 h-6" />
              Listen to the Sound
            </button>
          </div>

          <div className="grid grid-cols-2 gap-4 max-w-2xl mx-auto">
            {matchOptions.cards.map((card) => {
              const isDimmed = dimmedWrongKeys.includes(card.key);
              return (
                <button
                  key={card.key}
                  type="button"
                  onClick={() => handleMatchCardTap(card.key, card.title)}
                  style={{ borderColor: card.color }}
                  className={`aac-tile rounded-2xl border-2 border-b-4 bg-[var(--kv-bg)] p-6 flex flex-col items-center gap-2.5 text-center cursor-pointer transition-opacity ${
                    isDimmed ? "opacity-35" : "opacity-100"
                  }`}
                >
                  <AacSymbol symbolKey={card.symbolKey} size={42} />
                  <span
                    style={{ color: card.color }}
                    className="font-[family-name:var(--font-display)] text-3xl sm:text-4xl font-bold"
                  >
                    {card.title}
                  </span>
                  <span className="text-sm font-medium text-[var(--kv-ink-muted)]">
                    {card.subtitle}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* ── MODE 4: AVAZ-STYLE PICTURE-TO-TEXT SYMBOL KEYBOARD ── */}
      {mode === "keyboard" && (
        <section className="rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-4 sm:p-5 flex flex-col gap-4">
          <div>
            <h3 className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--kv-ink)]">
              Symbol-Supported Phonics Keyboard
            </h3>
            <p className="text-sm text-[var(--kv-ink-muted)]">
              Type letters or digraphs to hear sounds — matching pictures appear automatically above words you spell!
            </p>
          </div>

          {/* Live Symbol + Text Strip */}
          <div className="rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] p-4 min-h-[104px] flex flex-col justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              {matchedSymbols.length === 0 ? (
                <span className="text-[var(--kv-ink-muted)] text-base">
                  Try spelling words like “cat”, “mum”, “help”, “water”, or “play”…
                </span>
              ) : (
                matchedSymbols.map((m, idx) => (
                  <span
                    key={`${m.word}-${idx}`}
                    className="inline-flex items-center gap-2 rounded-xl border-2 border-[var(--kv-brand)]/40 bg-[var(--kv-surface)] px-3 py-1.5 font-semibold text-xl text-[var(--kv-ink)]"
                  >
                    {m.symbolKey && (
                      <AacSymbol
                        symbolKey={m.symbolKey}
                        imagePathname={m.imagePathname}
                        size={24}
                      />
                    )}
                    {m.word}
                  </span>
                ))
              )}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => speakText(typedText, speechOpts)}
                disabled={!typedText.trim()}
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] disabled:opacity-40 text-white px-5 py-2.5 font-semibold cursor-pointer"
              >
                <Volume2 className="w-4 h-4" />
                Speak
              </button>
              <button
                type="button"
                onClick={() => setTypedText((t) => t.slice(0, -1))}
                disabled={!typedText}
                aria-label="Backspace"
                className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-2.5 text-[var(--kv-ink)] disabled:opacity-40 cursor-pointer"
              >
                <Delete className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => setTypedText("")}
                disabled={!typedText}
                aria-label="Clear"
                className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-2.5 text-[var(--kv-ink)] disabled:opacity-40 cursor-pointer"
              >
                <Trash2 className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Fused Digraph Quick Keys */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <span className="text-xs font-semibold text-[var(--kv-ink-muted)] shrink-0">
              Digraphs:
            </span>
            {DIGRAPH_KEYS.map((dg) => (
              <button
                key={dg}
                type="button"
                onClick={() => {
                  speakText(dg, { ...speechOpts, rate: 0.78 });
                  setTypedText((prev) => prev + dg);
                }}
                className="aac-tile rounded-xl border-2 border-[#7C3AED] bg-[#EDE6FE] text-[#261254] px-3.5 py-2 font-[family-name:var(--font-display)] text-lg font-bold shrink-0 cursor-pointer"
              >
                {dg}
              </button>
            ))}
          </div>

          {/* Lowercase Vowel-Highlighted Keyboard */}
          <div className="flex flex-col gap-2">
            {KEYBOARD_ROWS.map((row, rIdx) => (
              <div key={rIdx} className="flex justify-center gap-1.5 sm:gap-2">
                {row.map((letter) => {
                  const isVowel = VOWELS.has(letter);
                  return (
                    <button
                      key={letter}
                      type="button"
                      onClick={() => {
                        speakText(letter, { ...speechOpts, rate: 0.8 });
                        setTypedText((prev) => prev + letter);
                      }}
                      className={`aac-tile flex-1 max-w-[60px] h-13 sm:h-14 rounded-xl border-2 border-b-4 font-[family-name:var(--font-display)] text-2xl font-bold cursor-pointer ${
                        isVowel
                          ? "border-[#E11D48] bg-[#FFE4E6] text-[#881337]"
                          : "border-[var(--kv-border)] bg-[var(--kv-bg)] text-[var(--kv-ink)]"
                      }`}
                    >
                      {letter}
                    </button>
                  );
                })}
              </div>
            ))}
            <div className="flex justify-center mt-1">
              <button
                type="button"
                onClick={() => setTypedText((prev) => (prev.endsWith(" ") ? prev : prev + " "))}
                className="aac-tile w-full max-w-sm rounded-xl border-2 border-b-4 border-[var(--kv-border)] bg-[var(--kv-surface-soft)] py-3 font-semibold text-sm text-[var(--kv-ink)] cursor-pointer"
              >
                Space (Next Word)
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
