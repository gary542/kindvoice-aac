"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  BookHeart,
  Calendar,
  Camera,
  Heart,
  Maximize2,
  Printer,
  Repeat,
  Smile,
  Sparkles,
  Star,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import type { ChildProfileRow, DiaryEntryRow } from "@/db/schema";
import { AacSymbol } from "@/components/AacSymbol";
import { ParentDiaryEditor } from "@/components/ParentDiaryEditor";
import {
  buildChildSpeechOptions,
  playEnvironmentalSynth,
  speakText,
  speakTileAudio,
} from "@/lib/speech";
import { prewarmPhrases } from "@/lib/speech-prewarm";

interface DailyDiaryProps {
  child: ChildProfileRow;
  entries: DiaryEntryRow[];
  editMode?: boolean;
  onOpenParentDiary: () => void;
  onToggleFavorite: (entry: DiaryEntryRow) => Promise<void>;
  onDeleteDiaryEntry?: (entryId: string) => Promise<void>;
  onRefresh?: () => Promise<void>;
  onLogEvent: (
    eventType: "diary",
    summary: string,
    metadata?: Record<string, unknown>
  ) => void;
}

export const DIARY_FEELINGS: Record<
  string,
  { label: string; spoken: string; bg: string; border: string; text: string }
> = {
  happy: {
    label: "Happy",
    spoken: "I felt happy!",
    bg: "#DCFCE7",
    border: "#22C55E",
    text: "#14532D",
  },
  excited: {
    label: "Excited",
    spoken: "I felt really excited!",
    bg: "#FEF3C7",
    border: "#EAB308",
    text: "#713F12",
  },
  calm: {
    label: "Calm & Cosy",
    spoken: "I felt calm and cosy.",
    bg: "#E0EFFE",
    border: "#3B82F6",
    text: "#0F2952",
  },
  proud: {
    label: "Proud",
    spoken: "I felt proud of myself!",
    bg: "#EDE6FE",
    border: "#7C52D9",
    text: "#261254",
  },
  tired: {
    label: "Tired",
    spoken: "I felt a bit tired afterwards.",
    bg: "#E5E7EB",
    border: "#6B7280",
    text: "#1F2937",
  },
  tricky: {
    label: "A Bit Tricky",
    spoken: "It felt a bit tricky, and I was brave.",
    bg: "#FFEDD8",
    border: "#E07A22",
    text: "#431D05",
  },
};

export const DIARY_CATEGORIES: Record<string, string> = {
  weekend: "Weekend News",
  outing: "Day Out",
  home: "At Home",
  school: "School",
  milestone: "Proud Moment",
};

function formatFriendlyDate(isoDate: string): string {
  const parts = isoDate.split("-").map(Number);
  if (parts.length !== 3) return isoDate;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return dt.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "short",
  });
}

export function DailyDiary({
  child,
  entries,
  editMode = false,
  onOpenParentDiary,
  onToggleFavorite,
  onDeleteDiaryEntry,
  onRefresh,
  onLogEvent,
}: DailyDiaryProps) {
  const [filter, setFilter] = useState<string>("all");
  const [showTellEntry, setShowTellEntry] = useState<DiaryEntryRow | null>(null);

  const speechOpts = useMemo(
    () => buildChildSpeechOptions(child, "diary"),
    [
      child.voiceLocale,
      child.voiceName,
      child.voiceEngine,
      child.voicePersona,
      child.voiceRate,
      child.voicePitch,
    ]
  );

  const filteredEntries = useMemo(() => {
    if (filter === "all") return entries;
    if (filter === "favorites") return entries.filter((e) => e.isFavorite);
    return entries.filter((e) => e.category === filter);
  }, [entries, filter]);

  // Pre-warm visible diary story cards for instant tap-to-hear storytelling
  useEffect(() => {
    const controller = new AbortController();
    const items = filteredEntries
      .filter((e) => !e.audioPathname)
      .slice(0, 6)
      .map((entry) => ({
        text: `${formatFriendlyDate(entry.entryDate)}. ${entry.title}. ${entry.storyText}`,
        context: "diary" as const,
      }));
    void prewarmPhrases(items, speechOpts, {
      concurrency: 2,
      synthesizeMissing: 2,
      signal: controller.signal,
    });
    return () => controller.abort();
  }, [filteredEntries, speechOpts]);

  function handleReadEntry(entry: DiaryEntryRow) {
    const dayLabel = formatFriendlyDate(entry.entryDate);
    const fullSpeech = `${dayLabel}. ${entry.title}. ${entry.storyText}`;
    speakTileAudio(entry.audioPathname, fullSpeech, speechOpts);
    onLogEvent("diary", `Shared diary story: "${entry.title}"`, {
      entryId: entry.id,
      category: entry.category,
    });
  }

  function handleReaction(entry: DiaryEntryRow, phrase: string) {
    playEnvironmentalSynth("chime-success");
    speakText(phrase, speechOpts);
    onLogEvent("diary", `Diary reaction on "${entry.title}": ${phrase}`, {
      entryId: entry.id,
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {/* ── Diary Header & Filters ── */}
      <section className="no-print rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-xl sm:text-2xl font-bold text-[var(--kv-ink)] flex items-center gap-2">
              <BookHeart className="w-6 h-6 text-[var(--kv-brand)]" />
              {child.name}’s Daily & Weekend Diary
            </h2>
            <p className="text-sm text-[var(--kv-ink-muted)] mt-0.5">
              Tap any weekend photo or story to hear it read aloud and share it with teachers & friends!
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={onOpenParentDiary}
              className="aac-tile inline-flex items-center gap-2 rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white px-4 py-2.5 text-sm font-semibold cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              Add / Edit Photos
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] hover:border-[var(--kv-brand)] px-3.5 py-2.5 text-sm font-semibold text-[var(--kv-ink)] cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Print Weekend News
            </button>
          </div>
        </div>

        {/* Filter Pills */}
        <div className="mt-4 flex items-center gap-2 overflow-x-auto pb-1">
          {[
            { id: "all", label: "All Memories" },
            { id: "weekend", label: "Weekend News" },
            { id: "outing", label: "Days Out" },
            { id: "home", label: "At Home" },
            { id: "school", label: "School" },
            { id: "milestone", label: "Proud Moments" },
            { id: "favorites", label: "Favourites ★" },
          ].map((pill) => {
            const active = filter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setFilter(pill.id)}
                className={`rounded-xl border-2 px-3.5 py-2 text-xs sm:text-sm font-semibold shrink-0 cursor-pointer transition-colors ${
                  active
                    ? "border-[var(--kv-brand)] bg-[var(--kv-brand-soft)] text-[var(--kv-ink)]"
                    : "border-[var(--kv-border)] bg-[var(--kv-bg)] text-[var(--kv-ink-muted)] hover:text-[var(--kv-ink)]"
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* ── Inline Parent Diary Editor when Edit Mode is Active ── */}
      {editMode && onRefresh && (
        <section className="no-print rounded-2xl border-2 border-[var(--kv-brand)] bg-[var(--kv-surface)] p-4 sm:p-5">
          <ParentDiaryEditor
            activeChild={child}
            entries={entries}
            onRefresh={onRefresh}
            onFlashStatus={() => {}}
          />
        </section>
      )}

      {/* ── Print Header (only shown on printed Weekend News sheet) ── */}
      <div className="hidden print-only border-b-2 border-[#1F6F78] pb-3 mb-4">
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#1F6F78]">
          {child.name}’s Weekend & Daily News
        </h1>
        <p className="text-xs text-[#4C626C]">
          Home–School Sharing Diary • Created with KindVoice AAC
        </p>
      </div>

      {/* ── Diary Story Cards ── */}
      {filteredEntries.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-[var(--kv-border)] bg-[var(--kv-surface)] p-10 text-center flex flex-col items-center gap-3">
          <Camera className="w-10 h-10 text-[var(--kv-brand)]" />
          <p className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--kv-ink)]">
            No memories in this category yet
          </p>
          <p className="text-sm text-[var(--kv-ink-muted)] max-w-md">
            Parents and carers can upload weekend photos and write a short story so {child.name} can tap and share what they did!
          </p>
          <button
            type="button"
            onClick={onOpenParentDiary}
            className="mt-1 rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white px-5 py-2.5 text-sm font-semibold cursor-pointer"
          >
            Add First Weekend Memory
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filteredEntries.map((entry) => {
            const feelingStyle =
              DIARY_FEELINGS[entry.feeling] ?? DIARY_FEELINGS.happy;
            const catLabel = DIARY_CATEGORIES[entry.category] ?? "Diary";

            return (
              <article
                key={entry.id}
                className="rounded-3xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] overflow-hidden flex flex-col shadow-xs"
              >
                {/* Photo or Illustrated Symbol Banner */}
                <button
                  type="button"
                  onClick={() => handleReadEntry(entry)}
                  aria-label={`Read story: ${entry.title}`}
                  className="relative w-full h-56 sm:h-64 bg-[var(--kv-brand-soft)] flex items-center justify-center overflow-hidden cursor-pointer group text-left"
                >
                  {entry.photoPathname ? (
                    <img
                      src={`/api/media?pathname=${encodeURIComponent(
                        entry.photoPathname
                      )}`}
                      alt={entry.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-[var(--kv-brand-dark)]">
                      <AacSymbol symbolKey={entry.symbolKey} size={68} />
                      <span className="text-xs font-semibold opacity-75">
                        Tap picture to hear story
                      </span>
                    </div>
                  )}

                  {/* Top Badges */}
                  <div className="absolute top-3 left-3 flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/95 text-[#16242B] px-3 py-1 text-xs font-bold shadow-xs">
                      <Calendar className="w-3.5 h-3.5 text-[#1F6F78]" />
                      {formatFriendlyDate(entry.entryDate)}
                    </span>
                    <span className="rounded-full bg-[#1F6F78] text-white px-2.5 py-1 text-xs font-semibold shadow-xs">
                      {catLabel}
                    </span>
                  </div>

                  {/* Speak pill overlay */}
                  <span className="no-print absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-[#1F6F78] text-white px-3.5 py-1.5 text-xs font-bold shadow-md">
                    <Volume2 className="w-4 h-4" />
                    Tap to Hear
                  </span>
                </button>

                {/* Story Body & Interactive Child Reactions */}
                <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-[family-name:var(--font-display)] text-xl sm:text-2xl font-bold text-[var(--kv-ink)] leading-tight">
                        {entry.title}
                      </h3>
                      <div className="no-print flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onToggleFavorite(entry)}
                          aria-label="Toggle favourite memory"
                          className="rounded-xl border border-[var(--kv-border)] p-2 hover:bg-amber-50 cursor-pointer"
                        >
                          <Star
                            className={`w-5 h-5 ${
                              entry.isFavorite
                                ? "fill-amber-400 text-amber-500"
                                : "text-[var(--kv-ink-muted)]"
                            }`}
                          />
                        </button>
                        {editMode && onDeleteDiaryEntry && (
                          <button
                            type="button"
                            onClick={async () => {
                              if (!window.confirm(`Delete diary memory "${entry.title}"?`)) return;
                              await onDeleteDiaryEntry(entry.id);
                            }}
                            aria-label={`Delete ${entry.title}`}
                            className="rounded-xl border border-red-200 bg-red-50 p-2 text-red-700 hover:bg-red-100 cursor-pointer"
                          >
                            <Trash2 className="w-5 h-5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="mt-2 flex items-center gap-2">
                      <span
                        style={{
                          backgroundColor: feelingStyle.bg,
                          borderColor: feelingStyle.border,
                          color: feelingStyle.text,
                        }}
                        className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold"
                      >
                        <Smile className="w-3.5 h-3.5" />
                        Felt: {feelingStyle.label}
                      </span>
                      {entry.audioPathname && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--kv-brand-soft)] text-[var(--kv-brand-dark)] px-2.5 py-0.5 text-xs font-semibold">
                          <Volume2 className="w-3 h-3" />
                          Family voice clip
                        </span>
                      )}
                    </div>

                    <p className="mt-3 text-base text-[var(--kv-ink)] leading-relaxed">
                      {entry.storyText}
                    </p>
                  </div>

                  {/* Interactive Child Action Bar */}
                  <div className="no-print pt-3 border-t border-[var(--kv-border)] flex flex-col gap-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => handleReadEntry(entry)}
                        className="aac-tile inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white py-2.5 px-3 text-sm font-semibold cursor-pointer"
                      >
                        <Volume2 className="w-4 h-4" />
                        Read My Story
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowTellEntry(entry);
                          handleReadEntry(entry);
                        }}
                        className="aac-tile inline-flex items-center justify-center gap-1.5 rounded-xl border-2 border-[var(--kv-brand)] bg-[var(--kv-brand-soft)] text-[var(--kv-ink)] py-2.5 px-3 text-sm font-semibold cursor-pointer"
                      >
                        <Maximize2 className="w-4 h-4 text-[var(--kv-brand)]" />
                        Show My Teacher
                      </button>
                    </div>

                    {/* Quick Child Reactions so the child can comment on their weekend! */}
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleReaction(
                            entry,
                            `I loved ${entry.title}! It was great!`
                          )
                        }
                        className="aac-tile rounded-xl border border-[#D64E8B] bg-[#FCE4F0] text-[#4A0F2C] py-2 px-2 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Heart className="w-3.5 h-3.5" />
                        I loved it!
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleReaction(
                            entry,
                            `Can we do ${entry.title} again soon please?`
                          )
                        }
                        className="aac-tile rounded-xl border border-[#2A9D58] bg-[#DFF7E5] text-[#0E331D] py-2 px-2 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Repeat className="w-3.5 h-3.5" />
                        Do it again!
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleReaction(
                            entry,
                            `Look at my photo from ${entry.title}! ${feelingStyle.spoken}`
                          )
                        }
                        className="aac-tile rounded-xl border border-[#D99B16] bg-[#FEF6D8] text-[#3B2B04] py-2 px-2 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Look at this!
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* ── Full-Screen "Show My Teacher" Monday News Presentation Modal ── */}
      {showTellEntry && (
        <div className="no-print fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
          <div className="w-full max-w-3xl max-h-[94vh] overflow-y-auto rounded-3xl border-4 border-[var(--kv-brand)] bg-[var(--kv-surface)] shadow-2xl">
            <div className="p-4 sm:p-5 border-b border-[var(--kv-border)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-[var(--kv-brand)] text-white px-3 py-1 text-xs font-bold">
                  {DIARY_CATEGORIES[showTellEntry.category] ?? "My News"}
                </span>
                <span className="text-sm font-semibold text-[var(--kv-ink-muted)]">
                  {formatFriendlyDate(showTellEntry.entryDate)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowTellEntry(null)}
                aria-label="Close Show and Tell"
                className="rounded-xl border-2 border-[var(--kv-border)] p-2 text-[var(--kv-ink)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {showTellEntry.photoPathname ? (
              <div className="w-full max-h-[46vh] bg-[var(--kv-bg)] flex items-center justify-center overflow-hidden">
                <img
                  src={`/api/media?pathname=${encodeURIComponent(
                    showTellEntry.photoPathname
                  )}`}
                  alt={showTellEntry.title}
                  className="w-full max-h-[46vh] object-contain"
                />
              </div>
            ) : (
              <div className="w-full py-10 bg-[var(--kv-brand-soft)] flex items-center justify-center">
                <AacSymbol symbolKey={showTellEntry.symbolKey} size={88} />
              </div>
            )}

            <div className="p-5 sm:p-6 flex flex-col gap-4">
              <h2 className="font-[family-name:var(--font-display)] text-2xl sm:text-3xl font-bold text-[var(--kv-ink)]">
                {showTellEntry.title}
              </h2>
              <p className="text-lg sm:text-xl text-[var(--kv-ink)] leading-relaxed">
                {showTellEntry.storyText}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => handleReadEntry(showTellEntry)}
                  className="aac-tile rounded-2xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white py-4 px-5 font-bold text-lg flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Volume2 className="w-6 h-6" />
                  Speak Story
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleReaction(
                      showTellEntry,
                      `I loved ${showTellEntry.title}!`
                    )
                  }
                  className="aac-tile rounded-2xl border-2 border-[#D64E8B] bg-[#FCE4F0] text-[#4A0F2C] py-4 px-5 font-bold text-lg flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Heart className="w-5 h-5" />
                  I loved it!
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleReaction(
                      showTellEntry,
                      `I want to tell you more about ${showTellEntry.title}!`
                    )
                  }
                  className="aac-tile rounded-2xl border-2 border-[#2A9D58] bg-[#DFF7E5] text-[#0E331D] py-4 px-5 font-bold text-lg flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Sparkles className="w-5 h-5" />
                  Ask me more!
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
