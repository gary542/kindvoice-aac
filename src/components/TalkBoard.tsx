"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Camera,
  Check,
  Delete,
  FolderOpen,
  FolderPlus,
  Lock,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import type { AacTileRow, ChildProfileRow } from "@/db/schema";
import {
  BOARD_METADATA,
  FITZGERALD_STYLES,
  SMART_PREDICTIONS,
  type PartOfSpeech,
} from "@/data/aac-defaults";
import { AacSymbol, SYMBOL_CATALOG } from "@/components/AacSymbol";
import {
  buildChildSpeechOptions,
  speakText,
  speakTileAudio,
  speakTileSequence,
  unlockAudioContext,
} from "@/lib/speech";
import { prefetchPhrase, prewarmBoardTiles } from "@/lib/speech-prewarm";

interface TalkBoardProps {
  child: ChildProfileRow;
  tiles: AacTileRow[];
  editMode?: boolean;
  onRequestEditMode?: () => void;
  onCreateTile?: (payload: {
    boardKey: string;
    label: string;
    spokenText: string;
    partOfSpeech: PartOfSpeech;
    symbolKey: string;
    imagePathname?: string | null;
    targetBoard?: string | null;
  }) => Promise<AacTileRow | null>;
  onUpdateTile?: (
    tileId: string,
    patch: {
      label?: string;
      spokenText?: string;
      partOfSpeech?: PartOfSpeech;
      symbolKey?: string;
      imagePathname?: string | null;
      isHidden?: boolean;
    }
  ) => Promise<void>;
  onDeleteTile?: (tileId: string) => Promise<void>;
  onLogEvent: (
    eventType: "sentence" | "quickfire" | "sos",
    summary: string,
    metadata?: Record<string, unknown>
  ) => void;
}

export function TalkBoard({
  child,
  tiles,
  editMode = false,
  onRequestEditMode,
  onCreateTile,
  onUpdateTile,
  onDeleteTile,
  onLogEvent,
}: TalkBoardProps) {
  const [activeBoard, setActiveBoard] = useState<string>("core");
  const [sentence, setSentence] = useState<AacTileRow[]>([]);
  const [speakingIndex, setSpeakingIndex] = useState<number | null>(null);
  const [scanIndex, setScanIndex] = useState<number>(0);
  const lastTapRef = useRef<number>(0);
  const highlightIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // In-place Edit Mode state for adding/editing cards & custom folders
  const [showAddCard, setShowAddCard] = useState(false);
  const [showAddFolder, setShowAddFolder] = useState(false);
  const [editingTile, setEditingTile] = useState<AacTileRow | null>(null);
  const [cardLabel, setCardLabel] = useState("");
  const [cardSpoken, setCardSpoken] = useState("");
  const [cardPos, setCardPos] = useState<PartOfSpeech>("noun");
  const [cardSymbol, setCardSymbol] = useState("sparkles");
  const [cardPhoto, setCardPhoto] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [folderSymbol, setFolderSymbol] = useState("sparkles");

  // Combine default boards + any parent-created custom folders
  const allBoards = useMemo(() => {
    const base = [...BOARD_METADATA];
    const known = new Set(base.map((b) => b.key));
    for (const tile of tiles) {
      if (tile.partOfSpeech === "folder" && tile.targetBoard && !known.has(tile.targetBoard)) {
        known.add(tile.targetBoard);
        base.push({
          key: tile.targetBoard,
          title: tile.label,
          subtitle: "Custom family folder",
          symbolKey: tile.symbolKey,
          accent: "#1F6F78",
        });
      }
    }
    return base;
  }, [tiles]);

  async function uploadPrivatePhoto(file: File): Promise<string | null> {
    setUploadingPhoto(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("childId", child.id);
      fd.append("kind", "image");
      const res = await fetch("/api/media", { method: "POST", body: fd });
      if (res.ok) {
        const { pathname } = (await res.json()) as { pathname: string };
        return pathname;
      }
      return null;
    } finally {
      setUploadingPhoto(false);
    }
  }

  function openAddCardForm() {
    setEditingTile(null);
    setShowAddFolder(false);
    setCardLabel("");
    setCardSpoken("");
    setCardPos(activeBoard === "quickfire" ? "urgent" : activeBoard === "feelings" ? "adjective" : "noun");
    setCardSymbol(activeBoard === "food" ? "apple" : activeBoard === "play" ? "puzzle" : "sparkles");
    setCardPhoto(null);
    setShowAddCard(true);
  }

  function openEditTileForm(tile: AacTileRow) {
    setShowAddCard(false);
    setShowAddFolder(false);
    setEditingTile(tile);
    setCardLabel(tile.label);
    setCardSpoken(tile.spokenText);
    setCardPos(
      ((tile.partOfSpeech as PartOfSpeech) in FITZGERALD_STYLES
        ? tile.partOfSpeech
        : "noun") as PartOfSpeech
    );
    setCardSymbol(tile.symbolKey);
    setCardPhoto(tile.imagePathname ?? null);
  }

  async function handleSubmitCard(e: React.FormEvent) {
    e.preventDefault();
    const label = cardLabel.trim();
    if (!label) return;
    const spoken = cardSpoken.trim() || label;
    if (editingTile && onUpdateTile) {
      await onUpdateTile(editingTile.id, {
        label,
        spokenText: spoken,
        partOfSpeech: cardPos,
        symbolKey: cardSymbol,
        imagePathname: cardPhoto,
      });
      setEditingTile(null);
    } else if (onCreateTile) {
      await onCreateTile({
        boardKey: activeBoard,
        label,
        spokenText: spoken,
        partOfSpeech: cardPos,
        symbolKey: cardSymbol,
        imagePathname: cardPhoto,
      });
      setShowAddCard(false);
    }
    setCardLabel("");
    setCardSpoken("");
    setCardPhoto(null);
  }

  async function handleCreateFolder(e: React.FormEvent) {
    e.preventDefault();
    const name = folderName.trim();
    if (!name || !onCreateTile) return;
    const slug = `custom-${name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 22)}-${Date.now().toString(36).slice(-4)}`;
    await onCreateTile({
      boardKey: "core",
      label: name,
      spokenText: name,
      partOfSpeech: "folder",
      symbolKey: folderSymbol,
      targetBoard: slug,
    });
    setFolderName("");
    setShowAddFolder(false);
    setActiveBoard(slug);
    openAddCardForm();
  }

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
    () => buildChildSpeechOptions(child, "aac"),
    [
      child.voiceLocale,
      child.voiceName,
      child.voiceEngine,
      child.voicePersona,
      child.voiceRate,
      child.voicePitch,
    ]
  );

  // Pre-warm visible board tiles into L1 Web Audio AudioBuffer cache for < 5ms click-to-audio
  useEffect(() => {
    const controller = new AbortController();
    void prewarmBoardTiles(visibleTiles, speechOpts, {
      concurrency: 3,
      synthesizeMissing: 4,
      signal: controller.signal,
    });
    return () => controller.abort();
  }, [visibleTiles, speechOpts]);

  // Prefetch the composed sentence in the background as the child adds words
  useEffect(() => {
    if (sentence.length < 2) return;
    const fullText = sentence.map((t) => t.spokenText).join(" ");
    const timer = setTimeout(() => {
      void prefetchPhrase(fullText, speechOpts);
    }, 150);
    return () => clearTimeout(timer);
  }, [sentence, speechOpts]);

  // Clean up highlight interval on unmount
  useEffect(() => {
    return () => {
      if (highlightIntervalRef.current) {
        clearInterval(highlightIntervalRef.current);
        highlightIntervalRef.current = null;
      }
    };
  }, []);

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
    unlockAudioContext();
    // Sensory Tap Dwell Guard — prevents accidental double-taps from stimming or tremor
    const now = Date.now();
    if (child.tapDelayMs > 0 && now - lastTapRef.current < child.tapDelayMs) {
      return;
    }
    lastTapRef.current = now;

    if (highlightIntervalRef.current) {
      clearInterval(highlightIntervalRef.current);
      highlightIntervalRef.current = null;
      setSpeakingIndex(null);
    }

    if (tile.partOfSpeech === "folder" && tile.targetBoard) {
      speakText(tile.spokenText, { ...speechOpts, audioPath: tile.audioPath });
      setActiveBoard(tile.targetBoard);
      setScanIndex(0);
      return;
    }

    // Quick-fire board speaks the full sentence immediately & logs it
    if (tile.boardKey === "quickfire") {
      void speakTileAudio(tile.audioPathname, tile.spokenText, {
        ...speechOpts,
        audioPath: tile.audioPath,
      });
      onLogEvent(
        tile.partOfSpeech === "urgent" ? "sos" : "quickfire",
        tile.spokenText,
        { board: "quickfire", label: tile.label }
      );
      return;
    }

    // Speak word immediately for instant auditory feedback & append to sentence strip
    void speakTileAudio(tile.audioPathname, tile.spokenText, {
      ...speechOpts,
      audioPath: tile.audioPath,
    });
    setSentence((prev) => [...prev, tile]);
  }

  function handleSpeakSentence() {
    if (sentence.length === 0) return;
    unlockAudioContext();
    const fullText = sentence.map((t) => t.spokenText).join(" ");

    if (highlightIntervalRef.current) {
      clearInterval(highlightIntervalRef.current);
      highlightIntervalRef.current = null;
    }
    setSpeakingIndex(0);

    // Highlight words gently while speaking
    let idx = 0;
    const stepMs = Math.max(320, Math.round(520 / (child.voiceRate || 1)));
    const interval = setInterval(() => {
      idx += 1;
      if (idx >= sentence.length) {
        clearInterval(interval);
        if (highlightIntervalRef.current === interval) {
          highlightIntervalRef.current = null;
        }
      } else {
        setSpeakingIndex(idx);
      }
    }, stepMs);
    highlightIntervalRef.current = interval;

    speakTileSequence(sentence, {
      ...speechOpts,
      onEnd: () => {
        clearInterval(interval);
        if (highlightIntervalRef.current === interval) {
          highlightIntervalRef.current = null;
        }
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

  const currentBoardMeta = allBoards.find((b) => b.key === activeBoard);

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
        {allBoards.map((board) => {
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
        {editMode && onCreateTile && (
          <button
            type="button"
            onClick={() => {
              setShowAddCard(false);
              setEditingTile(null);
              setShowAddFolder((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border-2 border-dashed border-[var(--kv-brand)] bg-[var(--kv-brand-soft)]/50 px-3.5 py-2 text-sm font-semibold text-[var(--kv-brand-dark)] shrink-0 cursor-pointer"
          >
            <FolderPlus className="w-4 h-4" />
            New Folder
          </button>
        )}
      </div>

      {/* ── Contextual Helper Bar (LAMP Lock, Switch Scan & Quick Edit Actions) ── */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--kv-ink-muted)] px-1">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-[var(--kv-ink)]">
            {currentBoardMeta?.title ?? activeBoard}
          </span>
          <span>•</span>
          <span>{currentBoardMeta?.subtitle ?? "Custom communication board"}</span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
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
          {editMode && onCreateTile ? (
            <button
              type="button"
              onClick={openAddCardForm}
              className="inline-flex items-center gap-1 rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white px-3 py-1.5 text-xs font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Card to {currentBoardMeta?.title ?? "Board"}
            </button>
          ) : (
            onRequestEditMode && (
              <button
                type="button"
                onClick={onRequestEditMode}
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--kv-brand)]/40 bg-[var(--kv-brand-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--kv-brand-dark)] cursor-pointer"
              >
                <Pencil className="w-3 h-3" />
                Edit Cards
              </button>
            )
          )}
        </div>
      </div>

      {/* ── Inline New Folder Form (Edit Mode) ── */}
      {editMode && showAddFolder && (
        <form
          onSubmit={handleCreateFolder}
          className="rounded-2xl border-2 border-[var(--kv-brand)] bg-[var(--kv-surface)] p-4 flex flex-col gap-3"
        >
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold text-[var(--kv-ink)]">
              Create a New Category Folder (e.g. Favourite Foods, School, Pets)
            </p>
            <button
              type="button"
              onClick={() => setShowAddFolder(false)}
              className="text-[var(--kv-ink-muted)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              required
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              placeholder="Folder name (e.g. Snacks, Toys)"
              className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm font-medium"
            />
            <select
              value={folderSymbol}
              onChange={(e) => setFolderSymbol(e.target.value)}
              className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
            >
              {SYMBOL_CATALOG.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--kv-brand)] text-white px-4 py-2 text-sm font-semibold cursor-pointer"
            >
              <FolderPlus className="w-4 h-4" />
              Create Folder
            </button>
          </div>
        </form>
      )}

      {/* ── Inline Add / Edit AAC Card Form (Edit Mode) ── */}
      {editMode && (showAddCard || editingTile) && (
        <form
          onSubmit={handleSubmitCard}
          className="rounded-2xl border-2 border-[var(--kv-brand)] bg-[var(--kv-surface)] p-4 flex flex-col gap-3"
        >
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold text-[var(--kv-ink)]">
              {editingTile
                ? `Edit Card “${editingTile.label}”`
                : `Add New Card to “${currentBoardMeta?.title ?? activeBoard}”`}
            </p>
            <button
              type="button"
              onClick={() => {
                setShowAddCard(false);
                setEditingTile(null);
              }}
              className="text-[var(--kv-ink-muted)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <input
              type="text"
              required
              value={cardLabel}
              onChange={(e) => {
                const v = e.target.value;
                setCardLabel(v);
                if (!editingTile && (!cardSpoken || cardSpoken === cardLabel)) {
                  setCardSpoken(v);
                }
              }}
              placeholder="Card label (e.g. Chicken nuggets)"
              className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm font-medium"
            />
            <input
              type="text"
              value={cardSpoken}
              onChange={(e) => setCardSpoken(e.target.value)}
              placeholder="Spoken words (defaults to label)"
              className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm font-medium"
            />
            <select
              value={cardPos}
              onChange={(e) => setCardPos(e.target.value as PartOfSpeech)}
              className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
            >
              <option value="noun">Food / Thing / Place (Orange)</option>
              <option value="verb">Action / Activity (Green)</option>
              <option value="adjective">Feeling / Describing (Blue)</option>
              <option value="pronoun">Person / Pronoun (Yellow)</option>
              <option value="social">Social / Polite (Pink)</option>
              <option value="urgent">Quick Help / Urgent (Red)</option>
            </select>
            <select
              value={cardSymbol}
              onChange={(e) => setCardSymbol(e.target.value)}
              className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
            >
              {SYMBOL_CATALOG.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 rounded-xl border-2 border-dashed border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-xs font-semibold text-[var(--kv-ink)] cursor-pointer hover:border-[var(--kv-brand)]">
                <Camera className="w-4 h-4 text-[var(--kv-brand)]" />
                {uploadingPhoto
                  ? "Uploading photo…"
                  : cardPhoto
                  ? "Private photo attached (change)"
                  : "Upload real photo (optional)"}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const p = await uploadPrivatePhoto(f);
                    if (p) setCardPhoto(p);
                  }}
                />
              </label>
              {cardPhoto && (
                <button
                  type="button"
                  onClick={() => setCardPhoto(null)}
                  className="text-xs font-semibold text-red-700 hover:underline cursor-pointer"
                >
                  Remove photo
                </button>
              )}
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white px-5 py-2 text-sm font-semibold cursor-pointer"
            >
              <Check className="w-4 h-4" />
              {editingTile ? "Save Changes" : "Add Card"}
            </button>
          </div>
        </form>
      )}

      {/* ── Main AAC Tile Grid ── */}
      <div className={`grid ${gridColsClass} gap-3`}>
        {visibleTiles.map((tile, idx) => {
          const pal = getTilePalette(tile.partOfSpeech);
          const isFolder = tile.partOfSpeech === "folder";
          const isScanned =
            child.scanningEnabled && scanIndex % visibleTiles.length === idx;

          return (
            <div
              key={`${tile.id}-${activeBoard}-${idx}`}
              className="relative"
            >
              <button
                type="button"
                onClick={() => handleTileTap(tile)}
                onPointerEnter={() => {
                  if (!tile.audioPathname) {
                    void prefetchPhrase(tile.spokenText, {
                      ...speechOpts,
                      audioPath: tile.audioPath,
                    });
                  }
                }}
                onFocus={() => {
                  if (!tile.audioPathname) {
                    void prefetchPhrase(tile.spokenText, {
                      ...speechOpts,
                      audioPath: tile.audioPath,
                    });
                  }
                }}
                style={{
                  backgroundColor: pal.bg,
                  borderColor: pal.border,
                  color: pal.text,
                }}
                className={`w-full aac-tile relative flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-b-4 p-4 min-h-[112px] sm:min-h-[126px] text-center cursor-pointer select-none focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--kv-brand)] ${
                  isScanned ? "scan-highlight" : ""
                }`}
              >
                {isFolder && !editMode && (
                  <span className="absolute top-2 right-2 opacity-75">
                    <FolderOpen className="w-4 h-4" />
                  </span>
                )}
                {tile.audioPathname && !editMode && (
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

              {/* Edit / Delete overlay buttons in Parent Edit Mode */}
              {editMode && (
                <div className="absolute top-1.5 right-1.5 flex items-center gap-1 z-10">
                  {onUpdateTile && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditTileForm(tile);
                      }}
                      aria-label={`Edit ${tile.label}`}
                      className="rounded-lg bg-white/95 border border-[var(--kv-brand)]/40 p-1.5 text-[var(--kv-brand-dark)] shadow-xs hover:bg-[var(--kv-brand-soft)] cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {onDeleteTile && (
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (!window.confirm(`Delete the "${tile.label}" card?`)) return;
                        await onDeleteTile(tile.id);
                      }}
                      aria-label={`Delete ${tile.label}`}
                      className="rounded-lg bg-white/95 border border-red-300 p-1.5 text-red-700 shadow-xs hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* Direct "+ Add Card" Tile Slot in Edit Mode */}
        {editMode && onCreateTile && (
          <button
            type="button"
            onClick={openAddCardForm}
            className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--kv-brand)] bg-[var(--kv-brand-soft)]/35 hover:bg-[var(--kv-brand-soft)]/60 p-4 min-h-[112px] sm:min-h-[126px] text-center text-[var(--kv-brand-dark)] font-bold cursor-pointer"
          >
            <Plus className="w-8 h-8" />
            <span className="text-sm">Add Card</span>
          </button>
        )}
      </div>
    </div>
  );
}
