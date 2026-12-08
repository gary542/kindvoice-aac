"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BookHeart,
  BookOpen,
  CalendarCheck,
  HeartPulse,
  Lock,
  MessageSquareHeart,
  ShieldAlert,
  Volume2,
  X,
} from "lucide-react";
import type {
  AacTileRow,
  ChildProfileRow,
  CommunicationLogRow,
  DiaryEntryRow,
  PhonicsProgressRow,
  ScheduleStep,
  VisualScheduleRow,
} from "@/db/schema";
import { authClient } from "@/lib/auth-client";
import { TalkBoard } from "@/components/TalkBoard";
import { CalmPainToolkit } from "@/components/CalmPainToolkit";
import { RoutineBoard } from "@/components/RoutineBoard";
import { PhonicsStudio } from "@/components/PhonicsStudio";
import { DailyDiary } from "@/components/DailyDiary";
import { ParentHub, type ParentTab } from "@/components/ParentHub";
import { speakText } from "@/lib/speech";

interface WorkspaceData {
  parent: { id: string; name: string; email: string };
  children: ChildProfileRow[];
  activeChild: ChildProfileRow;
  tiles: AacTileRow[];
  schedules: VisualScheduleRow[];
  phonicsProgress: PhonicsProgressRow[];
  logs: CommunicationLogRow[];
  diaryEntries: DiaryEntryRow[];
}

type ChildTab = "talk" | "calm" | "routine" | "phonics" | "diary";

const SOS_CARDS = [
  { label: "I need help NOW", spoken: "I need help right now please." },
  { label: "Too loud — ear defenders", spoken: "It is too loud. I need my ear defenders." },
  { label: "I need a quiet break", spoken: "I feel overwhelmed. I need a quiet break." },
  { label: "Something hurts", spoken: "Something hurts on my body. Please help me." },
  { label: "Toilet right now", spoken: "I need to go to the toilet right now." },
  { label: "Stop — give me space", spoken: "Please stop and give me some calm space." },
];

export function KindVoiceWorkspace({ initialData }: { initialData: WorkspaceData }) {
  const router = useRouter();
  const [data, setData] = useState<WorkspaceData>(initialData);
  const [activeTab, setActiveTab] = useState<ChildTab>("talk");
  const [showSosOverlay, setShowSosOverlay] = useState(false);

  // PIN-protected Parent Hub gate (keeps Child Mode safe from accidental taps!)
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinEntry, setPinEntry] = useState("");
  const [pinError, setPinError] = useState("");
  const [parentUnlocked, setParentUnlocked] = useState(false);
  const [pendingParentTab, setPendingParentTab] = useState<ParentTab>("settings");

  const child = data.activeChild;

  // Apply Child's Sensory Theme & Reduced Motion globally
  useEffect(() => {
    document.documentElement.setAttribute("data-sensory-theme", child.sensoryTheme);
    document.documentElement.setAttribute(
      "data-reduced-motion",
      child.reducedMotion ? "true" : "false"
    );
    return () => {
      document.documentElement.removeAttribute("data-sensory-theme");
      document.documentElement.removeAttribute("data-reduced-motion");
    };
  }, [child.sensoryTheme, child.reducedMotion]);

  const refreshWorkspace = useCallback(
    async (childId?: string) => {
      const url = childId
        ? `/api/workspace?childId=${encodeURIComponent(childId)}`
        : `/api/workspace?childId=${encodeURIComponent(data.activeChild.id)}`;
      const res = await fetch(url, { cache: "no-store" });
      if (res.ok) {
        const next = (await res.json()) as WorkspaceData;
        setData(next);
      }
    },
    [data.activeChild.id]
  );

  const handleLogEvent = useCallback(
    async (
      eventType:
        | "sentence"
        | "quickfire"
        | "sos"
        | "zone"
        | "pain"
        | "phonics"
        | "routine"
        | "diary",
      summary: string,
      metadataJson?: Record<string, unknown>
    ) => {
      try {
        const res = await fetch("/api/logs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            childId: child.id,
            eventType,
            summary,
            metadataJson: metadataJson ?? null,
          }),
        });
        if (res.ok) {
          const { log } = await res.json();
          setData((prev) => ({
            ...prev,
            logs: [log, ...prev.logs].slice(0, 40),
          }));
        }
      } catch {
        // Offline-safe: speech never blocks on network logging
      }
    },
    [child.id]
  );

  const handleUpdateSchedule = useCallback(
    async (scheduleId: string, stepsJson: ScheduleStep[]) => {
      // Optimistic update for instant child feedback
      setData((prev) => ({
        ...prev,
        schedules: prev.schedules.map((s) =>
          s.id === scheduleId ? { ...s, stepsJson } : s
        ),
      }));
      await fetch("/api/schedules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: scheduleId,
          childId: child.id,
          stepsJson,
        }),
      });
    },
    [child.id]
  );

  const handleRecordPhonics = useCallback(
    async (payload: {
      phase: number;
      itemKey: string;
      success: boolean;
      label: string;
    }) => {
      try {
        const res = await fetch("/api/phonics", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            childId: child.id,
            ...payload,
          }),
        });
        if (res.ok) {
          const { progress } = await res.json();
          setData((prev) => {
            const exists = prev.phonicsProgress.some(
              (p) => p.itemKey === progress.itemKey
            );
            return {
              ...prev,
              phonicsProgress: exists
                ? prev.phonicsProgress.map((p) =>
                    p.itemKey === progress.itemKey ? progress : p
                  )
                : [...prev.phonicsProgress, progress],
            };
          });
        }
      } catch {
        // Offline-safe
      }
    },
    [child.id]
  );

  const handleToggleDiaryFavorite = useCallback(
    async (entry: DiaryEntryRow) => {
      const nextFav = !entry.isFavorite;
      setData((prev) => ({
        ...prev,
        diaryEntries: prev.diaryEntries.map((d) =>
          d.id === entry.id ? { ...d, isFavorite: nextFav } : d
        ),
      }));
      await fetch("/api/diary", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: entry.id,
          childId: child.id,
          isFavorite: nextFav,
        }),
      });
    },
    [child.id]
  );

  function openParentWithTab(targetTab: ParentTab) {
    setPendingParentTab(targetTab);
    setPinEntry("");
    setPinError("");
    setShowPinModal(true);
  }

  function handlePinSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (pinEntry === child.parentPin) {
      setShowPinModal(false);
      setPinEntry("");
      setPinError("");
      setParentUnlocked(true);
    } else {
      setPinError("Incorrect 4-digit PIN (default is 1234).");
    }
  }

  async function handleSignOut() {
    await authClient.signOut();
    router.push("/");
    router.refresh();
  }

  if (parentUnlocked) {
    return (
      <main className="min-h-screen max-w-6xl mx-auto px-3 sm:px-6 py-4 sm:py-6">
        <ParentHub
          parentName={data.parent.name}
          parentEmail={data.parent.email}
          childrenList={data.children}
          activeChild={child}
          tiles={data.tiles}
          schedules={data.schedules}
          phonicsProgress={data.phonicsProgress}
          logs={data.logs}
          diaryEntries={data.diaryEntries}
          initialTab={pendingParentTab}
          onClose={() => setParentUnlocked(false)}
          onSelectChild={(id) => refreshWorkspace(id)}
          onRefresh={refreshWorkspace}
          onSignOut={handleSignOut}
        />
      </main>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      {/* ── Calm Top Navigation Bar (All 4 Pillars Upfront + Always-On SOS Trigger) ── */}
      <header className="no-print sticky top-0 z-30 border-b-2 border-[var(--kv-border)] bg-[var(--kv-surface)]/95 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          {/* Child Identity + Brand */}
          <div className="flex items-center gap-2.5">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-[family-name:var(--font-display)] font-bold text-lg shadow-xs"
              style={{ backgroundColor: child.avatarColor || "#1F6F78" }}
            >
              {child.name.slice(0, 1).toUpperCase()}
            </div>
            <div className="leading-tight">
              <p className="font-[family-name:var(--font-display)] font-bold text-base sm:text-lg text-[var(--kv-ink)]">
                {child.name}’s Voice
              </p>
              <p className="text-[11px] font-medium text-[var(--kv-ink-muted)]">
                KindVoice AAC • {child.voiceLocale === "en-GB" ? "UK English" : "US English"}
              </p>
            </div>
          </div>

          {/* 1-Tap SOS Distress Button + PIN-Protected Parent Hub */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowSosOverlay(true);
                speakText("I need help please.", {
                  locale: child.voiceLocale,
                  voiceName: child.voiceName,
                  voiceEngine: child.voiceEngine,
                  voicePersona: child.voicePersona,
                  context: "sos",
                  rate: child.voiceRate,
                  pitch: child.voicePitch,
                });
                handleLogEvent("sos", "Opened SOS I Need Help bar");
              }}
              className="aac-tile inline-flex items-center gap-1.5 rounded-xl border-2 border-[#9B2C1B] bg-[var(--kv-sos)] hover:brightness-110 text-white px-3.5 py-2 text-sm font-bold cursor-pointer"
            >
              <ShieldAlert className="w-4 h-4" />
              <span>I Need Help</span>
            </button>

            <button
              type="button"
              onClick={() => openParentWithTab("settings")}
              className="inline-flex items-center gap-1.5 rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] hover:border-[var(--kv-brand)] px-3 py-2 text-xs sm:text-sm font-semibold text-[var(--kv-ink)] cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5 text-[var(--kv-brand)]" />
              <span className="hidden sm:inline">Parent Hub</span>
            </button>
          </div>
        </div>

        {/* 5 Core Child Mode Tabs Upfront */}
        <nav
          aria-label="Communication Modes"
          className="max-w-6xl mx-auto px-3 sm:px-5 pb-2.5 grid grid-cols-5 gap-1.5 sm:gap-2"
        >
          {[
            { id: "talk" as const, label: "Talk", icon: MessageSquareHeart },
            { id: "calm" as const, label: "Calm", icon: HeartPulse },
            { id: "routine" as const, label: "Routine", icon: CalendarCheck },
            { id: "phonics" as const, label: "Phonics", icon: BookOpen },
            { id: "diary" as const, label: "Diary", icon: BookHeart },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 rounded-xl border-2 py-2.5 px-2 font-semibold text-xs sm:text-base transition-colors cursor-pointer ${
                  active
                    ? "border-[var(--kv-brand)] bg-[var(--kv-brand)] text-white shadow-xs"
                    : "border-[var(--kv-border)] bg-[var(--kv-bg)] text-[var(--kv-ink)] hover:border-[var(--kv-brand)]"
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* ── Active Child Mode Workspace ── */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-5 py-4 sm:py-5">
        {activeTab === "talk" && (
          <TalkBoard
            child={child}
            tiles={data.tiles}
            onLogEvent={handleLogEvent}
          />
        )}
        {activeTab === "calm" && (
          <CalmPainToolkit child={child} onLogEvent={handleLogEvent} />
        )}
        {activeTab === "routine" && (
          <RoutineBoard
            child={child}
            schedules={data.schedules}
            onUpdateSchedule={handleUpdateSchedule}
            onLogEvent={handleLogEvent}
          />
        )}
        {activeTab === "phonics" && (
          <PhonicsStudio
            child={child}
            tiles={data.tiles}
            progress={data.phonicsProgress}
            onRecordProgress={handleRecordPhonics}
          />
        )}
        {activeTab === "diary" && (
          <DailyDiary
            child={child}
            entries={data.diaryEntries}
            onOpenParentDiary={() => openParentWithTab("diary")}
            onToggleFavorite={handleToggleDiaryFavorite}
            onLogEvent={handleLogEvent}
          />
        )}
      </main>

      {/* ── Instant 1-Tap SOS Distress Support Modal ── */}
      {showSosOverlay && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-3xl border-4 border-[var(--kv-sos)] bg-[var(--kv-surface)] p-5 sm:p-6 shadow-xl">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="w-7 h-7 text-[var(--kv-sos)]" />
                <div>
                  <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[var(--kv-ink)]">
                    It’s okay — tell us what you need
                  </h2>
                  <p className="text-sm text-[var(--kv-ink-muted)]">
                    Tap any big button to speak immediately.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSosOverlay(false)}
                aria-label="Close help overlay"
                className="rounded-xl border-2 border-[var(--kv-border)] p-2 text-[var(--kv-ink)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {SOS_CARDS.map((card) => (
                <button
                  key={card.label}
                  type="button"
                  onClick={() => {
                    speakText(card.spoken, {
                      locale: child.voiceLocale,
                      voiceName: child.voiceName,
                      voiceEngine: child.voiceEngine,
                      voicePersona: child.voicePersona,
                      context: "sos",
                      rate: child.voiceRate,
                      pitch: child.voicePitch,
                    });
                    handleLogEvent("sos", card.spoken);
                  }}
                  className="aac-tile rounded-2xl border-2 border-b-4 border-[var(--kv-sos)] bg-[var(--kv-sos-soft)] text-[#4E1108] p-4 flex items-center justify-between gap-3 text-left font-bold text-lg cursor-pointer"
                >
                  <span>{card.label}</span>
                  <Volume2 className="w-6 h-6 shrink-0" />
                </button>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowSosOverlay(false);
                  setActiveTab("calm");
                }}
                className="rounded-xl bg-[var(--kv-brand)] text-white px-5 py-2.5 font-semibold text-sm cursor-pointer"
              >
                Open Body Pain Map & Breathing Bubble
              </button>
              <button
                type="button"
                onClick={() => setShowSosOverlay(false)}
                className="rounded-xl border-2 border-[var(--kv-border)] px-5 py-2.5 font-semibold text-sm text-[var(--kv-ink)] cursor-pointer"
              >
                I feel calmer now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Parent PIN Gate Modal ── */}
      {showPinModal && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handlePinSubmit}
            className="w-full max-w-sm rounded-3xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-6 shadow-xl flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-[family-name:var(--font-display)] text-xl font-bold text-[var(--kv-ink)] flex items-center gap-2">
                <Lock className="w-5 h-5 text-[var(--kv-brand)]" />
                Parent & Carer Access
              </h2>
              <button
                type="button"
                onClick={() => setShowPinModal(false)}
                className="rounded-lg p-1 text-[var(--kv-ink-muted)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-[var(--kv-ink-muted)]">
              Enter your 4-digit Parent PIN to customise boards, sensory settings, and printable passports. (Default PIN: <strong>1234</strong>)
            </p>
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              autoFocus
              value={pinEntry}
              onChange={(e) => {
                setPinEntry(e.target.value.replace(/\D/g, "").slice(0, 4));
                setPinError("");
              }}
              placeholder="••••"
              className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-4 py-3 text-center text-2xl tracking-[0.6em] font-bold"
            />
            {pinError && (
              <p className="text-xs font-semibold text-[var(--kv-sos)]">
                {pinError}
              </p>
            )}
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="flex-1 rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white py-3 font-semibold cursor-pointer"
              >
                Unlock Parent Hub
              </button>
              <button
                type="button"
                onClick={() => setShowPinModal(false)}
                className="rounded-xl border-2 border-[var(--kv-border)] px-4 py-3 font-semibold text-[var(--kv-ink)] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
