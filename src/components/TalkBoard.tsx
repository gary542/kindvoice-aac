"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Delete,
  FolderOpen,
  Lock,
  Sparkles,
  Trash2,
  Volume2,
} from "lucide-react";
import type { AacTileRow, ChildProfileRow } from "@/db/schema";
import {
  BOARD_METADATA,
  FITZGERALD_STYLES,
  SMART_PREDICTIONS,
  type PartOfSpeech,
} from "@/data/aac-defaults";
import { AacSymbol } from "@/components/AacSymbol";
import { speakText, speakTileAudio } from "@/lib/speech";

interface TalkBoardProps {
  child: ChildProfileRow;
  tiles: AacTileRow[];
  onLogEvent: (
    eventType: "sentence" | "quickfire" | "sos",
    summary: string,
    metadata?: Record<string, unknown>
  ) => void;
}

export function TalkBoard({ child, tiles, onLogEvent }: TalkBoardProps) {
  const [activeBoard, setActiveBoard] = useState<string>("core");
  const [sentence, setSentence] = useState<AacTileRow[]>([]);
  const [speakingIndex, setSpeakingIndex] = useState<number | null>(null);
  const [scanIndex, setScanIndex] = useState<number>(0);
  const lastTapRef = useRef<number>(0);

  const visibleTiles = useMemo(() => {
    const boardTiles = tiles
      .filter((t) => t.boardKey === activeBoard && !t.isHidden)
      .sort((a, b) => a.position - b.position);

    // LAMP Motor-Planning Lock: keep top row of core words pinned even when browsing fringe topic folders!
    if (child.motorPlanningLock && activeBoard !== "core" && activeBoard !== "quickfire") {
      const pinnedCore = tiles
        .filter((t) => t.boardKey === "core" && t.isCorePinned && !t.isHidden)
        .sort((a, b) => a.position - b.position)
        .slice(0, Math.min(child.gridCols, 4));
      return [...pinnedCore, ...boardTiles];
    }

    return boardTiles;
  }, [tiles, activeBoard, child.motorPlanningLock, child.gridCols]);

  // Smart next-word prediction bar (WordPower-inspired)
  const predictions = useMemo(() => {
    if (sentence.length === 0) return [];
    const lastWord = sentence[sentence.length - 1].label.toLowerCase();
    const suggestions = SMART_PREDICTIONS[lastWord] ?? [];
    if (suggestions.length === 0) return [];

    const matched: AacTileRow[] = [];
    for (const word of suggestions) {
      const found = tiles.find(
        (t) =>
          !t.isHidden &&
          t.partOfSpeech !== "folder" &&
          t.label.toLowerCase() === word.toLowerCase()
      );
      if (found && !matched.some((m) => m.id === found.id)) {
        matched.push(found);
      }
    }
    return matched.slice(0, 6);
  }, [sentence, tiles]);

  const speechOpts = useMemo(
    () => ({
      locale: child.voiceLocale,
      voiceName: child.voiceName,
      voiceEngine: child.voiceEngine,
      voicePersona: child.voicePersona,
      context: "aac" as const,
      rate: child.voiceRate,
      pitch: child.voicePitch,
    }),
    [
      child.voiceLocale,
      child.voiceName,
      child.voiceEngine,
      child.voicePersona,
      child.voiceRate,
      child.voicePitch,
    ]
  );

  // Switch / Auto-Scanning Mode (for motor challenges — press Space or Enter to select highlighted tile)
  useEffect(() => {
    if (!child.scanningEnabled || visibleTiles.length === 0) return;

    const timer = setInterval(() => {
      setScanIndex((prev) => (prev + 1) % visibleTiles.length);
    }, child.scanningSpeedMs || 1800);

    const handleKey = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.code === "Enter") {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        e.preventDefault();
        const targetTile = visibleTiles[scanIndex % visibleTiles.length];
        if (targetTile) {
          handleTileTap(targetTile);
        }
      }
    };

    window.addEventListener("keydown", handleKey);
    return () => {
      clearInterval(timer);
      window.removeEventListener("keydown", handleKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [child.scanningEnabled, child.scanningSpeedMs, visibleTiles, scanIndex]);

  function handleTileTap(tile: AacTileRow) {
    // Sensory Tap Dwell Guard — prevents accidental double-taps from stimming or tremor
    const now = Date.now();
    if (child.tapDelayMs > 0 && now - lastTapRef.current < child.tapDelayMs) {
      return;
    }
    lastTapRef.current = now;

    if (tile.partOfSpeech === "folder" && tile.targetBoard) {
      speakText(tile.spokenText, speechOpts);
      setActiveBoard(tile.targetBoard);
      setScanIndex(0);
      return;
    }

    // Quick-fire board speaks the full sentence immediately & logs it
    if (tile.boardKey === "quickfire") {
      speakTileAudio(tile.audioPathname, tile.spokenText, speechOpts);
      onLogEvent(
        tile.partOfSpeech === "urgent" ? "sos" : "quickfire",
        tile.spokenText,
        { board: "quickfire", label: tile.label }
      );
      return;
    }

    // Speak word immediately for instant auditory feedback & append to sentence strip
    speakTileAudio(tile.audioPathname, tile.spokenText, speechOpts);
    setSentence((prev) => [...prev, tile]);
  }

  function handleSpeakSentence() {
    if (sentence.length === 0) return;
    const fullText = sentence.map((t) => t.spokenText).join(" ");
    setSpeakingIndex(0);

    // Highlight words gently while speaking
    let idx = 0;
    const stepMs = Math.max(320, Math.round(520 / (child.voiceRate || 1)));
    const interval = setInterval(() => {
      idx += 1;
      if (idx >= sentence.length) {
        clearInterval(interval);
      } else {
        setSpeakingIndex(idx);
      }
    }, stepMs);

    speakText(fullText, {
      ...speechOpts,
      onEnd: () => {
        clearInterval(interval);
        setSpeakingIndex(null);
      },
    });

    onLogEvent("sentence", fullText, {
      wordCount: sentence.length,
      board: activeBoard,
    });
  }

  function getTilePalette(pos: string) {
    const key = (pos as PartOfSpeech) in FITZGERALD_STYLES ? (pos as PartOfSpeech) : "noun";
    const entry = FITZGERALD_STYLES[key];

    if (!child.fitzgeraldKey) {
      if (child.sensoryTheme === "dark-calm") {
        return { bg: "#1E2D34", border: "#3B535E", text: "#EEF4F3", badge: "#3CA6B5" };
      }
      if (child.sensoryTheme === "high-contrast") {
        return { bg: "#FFFFFF", border: "#000000", text: "#000000", badge: "#000000" };
      }
      return { bg: "#FFFFFF", border: "#CBD8D4", text: "#16242B", badge: "#1F6F78" };
    }

    if (child.sensoryTheme === "high-contrast") return entry.highContrast;
    if (child.sensoryTheme === "dark-calm") return entry.darkCalm;
    return entry.calm;
  }

  const gridColsClass =
    {
      2: "grid-cols-2",
      3: "grid-cols-2 sm:grid-cols-3",
      4: "grid-cols-2 sm:grid-cols-3 md:grid-cols-4",
      5: "grid-cols-3 sm:grid-cols-4 md:grid-cols-5",
      6: "grid-cols-3 sm:grid-cols-4 md:grid-cols-6",
    }[child.gridCols] ?? "grid-cols-2 sm:grid-cols-3 md:grid-cols-4";

  const currentBoardMeta = BOARD_METADATA.find((b) => b.key === activeBoard);

  return (
    <div className="flex flex-col gap-3.5">
      {/* ── Sentence Strip (Tap to Speak Full Sentence) ── */}
      <div className="rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-3 shadow-xs">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <button
            type="button"
            onClick={handleSpeakSentence}
            disabled={sentence.length === 0}
            aria-label="Speak full sentence"
            className="flex-1 min-h-[72px] rounded-xl border border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 flex items-center gap-2 overflow-x-auto text-left disabled:opacity-65 hover:border-[var(--kv-brand)] transition-colors"
          >
            {sentence.length === 0 ? (
              <span className="text-[var(--kv-ink-muted)] text-base sm:text-lg font-medium px-1">
                Tap pictures below to build your sentence…
              </span>
            ) : (
              sentence.map((tile, idx) => {
                const pal = getTilePalette(tile.partOfSpeech);
                const isSpeaking = speakingIndex === idx;
                return (
                  <span
                    key={`${tile.id}-${idx}`}
                    style={{
                      backgroundColor: pal.bg,
                      borderColor: pal.border,
                      color: pal.text,
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-xl border-2 px-3 py-1.5 shrink-0 font-semibold text-base transition-transform ${
                      isSpeaking ? "scale-105 ring-2 ring-[#1F6F78]" : ""
                    }`}
                  >
                    <AacSymbol
                      symbolKey={tile.symbolKey}
                      imagePathname={tile.imagePathname}
                      label={tile.label}
                      size={22}
                    />
                    {tile.label}
                  </span>
                );
              })
            )}
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSpeakSentence}
              disabled={sentence.length === 0}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] disabled:opacity-40 text-white font-semibold px-5 py-4 text-base shadow-xs cursor-pointer"
            >
              <Volume2 className="w-5 h-5" />
              Speak
            </button>
            <button
              type="button"
              onClick={() => setSentence((prev) => prev.slice(0, -1))}
              disabled={sentence.length === 0}
              aria-label="Remove last word"
              className="inline-flex items-center justify-center rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface-soft)] hover:bg-[var(--kv-border)]/40 disabled:opacity-40 px-3.5 py-4 text-[var(--kv-ink)] cursor-pointer"
            >
              <Delete className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setSentence([])}
              disabled={sentence.length === 0}
              aria-label="Clear sentence"
              className="inline-flex items-center justify-center rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface-soft)] hover:bg-[#FDE2DF] hover:text-[#C84630] disabled:opacity-40 px-3.5 py-4 text-[var(--kv-ink)] cursor-pointer"
            >
              <Trash2 className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* WordPower-style Smart Next-Word Predictions */}
        {predictions.length > 0 && (
          <div className="mt-2.5 pt-2.5 border-t border-[var(--kv-border)] flex items-center gap-2 overflow-x-auto">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--kv-ink-muted)] shrink-0">
              <Sparkles className="w-3.5 h-3.5 text-[var(--kv-brand)]" />
              Next word:
            </span>
            {predictions.map((tile) => (
              <button
                key={tile.id}
                type="button"
                onClick={() => handleTileTap(tile)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--kv-brand)]/40 bg-[var(--kv-brand-soft)] text-[var(--kv-ink)] px-3 py-1 text-sm font-semibold hover:bg-[var(--kv-brand)] hover:text-white transition-colors shrink-0 cursor-pointer"
              >
                <AacSymbol symbolKey={tile.symbolKey} size={16} />
                {tile.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ── Board Switcher Strip ── */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {activeBoard !== "core" && (
          <button
            type="button"
            onClick={() => {
              setActiveBoard("core");
              setScanIndex(0);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border-2 border-[var(--kv-brand)] bg-[var(--kv-brand)] text-white px-3.5 py-2 text-sm font-semibold shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Core Home
          </button>
        )}
        {BOARD_METADATA.map((board) => {
          const isActive = activeBoard === board.key;
          return (
            <button
              key={board.key}
              type="button"
              onClick={() => {
                setActiveBoard(board.key);
                setScanIndex(0);
              }}
              className={`inline-flex items-center gap-2 rounded-xl border-2 px-3.5 py-2 text-sm font-semibold shrink-0 transition-colors cursor-pointer ${
                isActive
                  ? "border-[var(--kv-brand)] bg-[var(--kv-brand-soft)] text-[var(--kv-ink)]"
                  : "border-[var(--kv-border)] bg-[var(--kv-surface)] text-[var(--kv-ink-muted)] hover:text-[var(--kv-ink)]"
              }`}
            >
              <AacSymbol symbolKey={board.symbolKey} size={18} />
              {board.title}
            </button>
          );
        })}
      </div>

      {/* ── Contextual Helper Bar (LAMP Lock & Switch Scan Indicators) ── */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--kv-ink-muted)] px-1">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-[var(--kv-ink)]">
            {currentBoardMeta?.title ?? activeBoard}
          </span>
          <span>•</span>
          <span>{currentBoardMeta?.subtitle ?? "Custom communication board"}</span>
        </div>
        <div className="flex items-center gap-2">
          {child.motorPlanningLock && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--kv-surface-soft)] px-2.5 py-0.5 font-medium">
              <Lock className="w-3 h-3 text-[var(--kv-brand)]" />
              Consistent spots ON
            </span>
          )}
          {child.scanningEnabled && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-900 px-2.5 py-0.5 font-semibold">
              Switch Scanning ON (Press Space / Enter)
            </span>
          )}
        </div>
      </div>

      {/* ── Main AAC Tile Grid ── */}
      <div className={`grid ${gridColsClass} gap-3`}>
        {visibleTiles.map((tile, idx) => {
          const pal = getTilePalette(tile.partOfSpeech);
          const isFolder = tile.partOfSpeech === "folder";
          const isScanned =
            child.scanningEnabled && scanIndex % visibleTiles.length === idx;

          return (
            <button
              key={`${tile.id}-${activeBoard}-${idx}`}
              type="button"
              onClick={() => handleTileTap(tile)}
              style={{
                backgroundColor: pal.bg,
                borderColor: pal.border,
                color: pal.text,
              }}
              className={`aac-tile relative flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-b-4 p-4 min-h-[112px] sm:min-h-[126px] text-center cursor-pointer select-none focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--kv-brand)] ${
                isScanned ? "scan-highlight" : ""
              }`}
            >
              {isFolder && (
                <span className="absolute top-2 right-2 opacity-75">
                  <FolderOpen className="w-4 h-4" />
                </span>
              )}
              {tile.audioPathname && (
                <span
                  title="Custom family voice recording"
                  className="absolute top-2 left-2 rounded-full bg-black/10 p-1"
                >
                  <Volume2 className="w-3 h-3" />
                </span>
              )}
              <AacSymbol
                symbolKey={tile.symbolKey}
                imagePathname={tile.imagePathname}
                label={tile.label}
                size={child.gridCols <= 3 ? 48 : 38}
              />
              <span
                className={`font-semibold leading-tight tracking-tight ${
                  child.gridCols <= 3 ? "text-xl" : "text-base sm:text-lg"
                }`}
              >
                {tile.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
