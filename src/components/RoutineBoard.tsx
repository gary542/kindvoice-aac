"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Camera,
  Check,
  CheckCircle2,
  Circle,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Timer,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import type {
  ChildCustomConfig,
  ChildProfileRow,
  ScheduleStep,
  VisualScheduleRow,
} from "@/db/schema";
import { AacSymbol, SYMBOL_CATALOG } from "@/components/AacSymbol";
import {
  buildChildSpeechOptions,
  playEnvironmentalSynth,
  speakText,
} from "@/lib/speech";
import { prewarmPhrases } from "@/lib/speech-prewarm";

interface RoutineBoardProps {
  child: ChildProfileRow;
  schedules: VisualScheduleRow[];
  editMode?: boolean;
  onRequestEditMode?: () => void;
  onUpdateSchedule: (
    scheduleId: string,
    patch: { title?: string; stepsJson?: ScheduleStep[] }
  ) => Promise<void>;
  onCreateSchedule: (payload: {
    title: string;
    kind: "first-then" | "schedule";
    stepsJson: ScheduleStep[];
  }) => Promise<VisualScheduleRow | null>;
  onDeleteSchedule: (scheduleId: string) => Promise<void>;
  onUpdateCustomConfig: (
    updater: (prev: ChildCustomConfig) => ChildCustomConfig
  ) => Promise<void>;
  onLogEvent: (
    eventType: "routine",
    summary: string,
    metadata?: Record<string, unknown>
  ) => void;
}

const WAIT_PRESETS = [
  { label: "1 min", sec: 60 },
  { label: "2 min", sec: 120 },
  { label: "5 min", sec: 300 },
  { label: "10 min", sec: 600 },
];

const DEFAULT_WAITING_IDEAS = [
  "Squeeze a sensory toy",
  "Look at a picture book",
  "Count slowly to 10",
  "Listen to calm music",
];

function makeStepId() {
  return `step-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function RoutineBoard({
  child,
  schedules,
  editMode = false,
  onRequestEditMode,
  onUpdateSchedule,
  onCreateSchedule,
  onDeleteSchedule,
  onUpdateCustomConfig,
  onLogEvent,
}: RoutineBoardProps) {
  const firstThen = schedules.find((s) => s.kind === "first-then");
  const routines = schedules.filter((s) => s.kind === "schedule");
  const [activeRoutineId, setActiveRoutineId] = useState<string>(
    routines.find((r) => r.isActive)?.id ?? routines[0]?.id ?? ""
  );

  // Calm visual countdown timer
  const [totalSec, setTotalSec] = useState<number>(120);
  const [remainingSec, setRemainingSec] = useState<number>(120);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);

  // Inline Schedule Editing state
  const [showNewScheduleForm, setShowNewScheduleForm] = useState(false);
  const [newScheduleTitle, setNewScheduleTitle] = useState("");
  const [newScheduleFirstStep, setNewScheduleFirstStep] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [newStepLabel, setNewStepLabel] = useState("");
  const [newStepSymbol, setNewStepSymbol] = useState("sparkles");
  const [newStepPhoto, setNewStepPhoto] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  const [editStepLabel, setEditStepLabel] = useState("");
  const [editStepSymbol, setEditStepSymbol] = useState("sparkles");

  // First–Then editing state
  const [editingFirstThenIdx, setEditingFirstThenIdx] = useState<0 | 1 | null>(null);
  const [ftLabel, setFtLabel] = useState("");
  const [ftSymbol, setFtSymbol] = useState("book");
  const [ftPhoto, setFtPhoto] = useState<string | null>(null);

  // Waiting ideas editing
  const [newWaitIdea, setNewWaitIdea] = useState("");

  const activeRoutine =
    routines.find((r) => r.id === activeRoutineId) ?? routines[0];
  const lastTimerCueRef = useRef<number | null>(null);

  const waitingIdeas = useMemo(() => {
    const custom = child.customConfigJson?.waitingIdeas;
    return custom && custom.length > 0 ? custom : DEFAULT_WAITING_IDEAS;
  }, [child.customConfigJson?.waitingIdeas]);

  const speechOpts = useMemo(
    () => buildChildSpeechOptions(child, "calm"),
    [
      child.voiceLocale,
      child.voiceName,
      child.voiceEngine,
      child.voicePersona,
      child.voiceRate,
      child.voicePitch,
    ]
  );

  // Pre-warm routine step labels & timer prompts for instant <5ms playback
  useEffect(() => {
    const controller = new AbortController();
    const items: Array<{ text: string; context: "calm" }> = [
      { text: "Ten seconds left", context: "calm" },
      { text: "Waiting is all finished! Well done.", context: "calm" },
    ];
    if (firstThen && firstThen.stepsJson.length >= 2) {
      items.push({
        text: `First: ${firstThen.stepsJson[0].label}. Then: ${firstThen.stepsJson[1].label}.`,
        context: "calm",
      });
    }
    for (const step of activeRoutine?.stepsJson ?? []) {
      items.push({ text: step.label, context: "calm" });
    }
    void prewarmPhrases(items, speechOpts, {
      concurrency: 2,
      synthesizeMissing: 2,
      signal: controller.signal,
    });
    return () => controller.abort();
  }, [firstThen, activeRoutine, speechOpts]);

  // Pure countdown tick — side effects live outside the React state updater (StrictMode-safe!)
  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => {
      setRemainingSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  // Trigger audio cues strictly once per countdown threshold
  useEffect(() => {
    if (!timerRunning) {
      if (remainingSec > 10) lastTimerCueRef.current = null;
      return;
    }
    if (remainingSec === 10 && lastTimerCueRef.current !== 10) {
      lastTimerCueRef.current = 10;
      speakText("Ten seconds left", speechOpts);
    } else if (remainingSec === 0 && lastTimerCueRef.current !== 0) {
      lastTimerCueRef.current = 0;
      setTimerRunning(false);
      playEnvironmentalSynth("chime-success");
      speakText("Waiting is all finished! Well done.", speechOpts);
    }
  }, [remainingSec, timerRunning, speechOpts]);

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

  async function toggleStep(schedule: VisualScheduleRow, stepId: string) {
    const updated = schedule.stepsJson.map((step) =>
      step.id === stepId ? { ...step, completed: !step.completed } : step
    );
    const target = updated.find((s) => s.id === stepId);
    if (target?.completed) {
      playEnvironmentalSynth("chime-success");
      speakText(`${target.label} is all finished!`, speechOpts);
      onLogEvent("routine", `Finished: ${target.label}`, {
        schedule: schedule.title,
      });
    }
    await onUpdateSchedule(schedule.id, { stepsJson: updated });
  }

  async function resetSchedule(schedule: VisualScheduleRow) {
    const reset = schedule.stepsJson.map((s) => ({ ...s, completed: false }));
    await onUpdateSchedule(schedule.id, { stepsJson: reset });
  }

  async function handleAddSchedule(e: React.FormEvent) {
    e.preventDefault();
    const title = newScheduleTitle.trim();
    if (!title) return;
    const firstLabel = newScheduleFirstStep.trim() || "First activity";
    const created = await onCreateSchedule({
      title,
      kind: "schedule",
      stepsJson: [
        {
          id: makeStepId(),
          label: firstLabel,
          symbolKey: "sparkles",
          completed: false,
        },
      ],
    });
    if (created) {
      setActiveRoutineId(created.id);
    }
    setNewScheduleTitle("");
    setNewScheduleFirstStep("");
    setShowNewScheduleForm(false);
  }

  async function handleRenameSchedule(scheduleId: string) {
    const trimmed = renameTitle.trim();
    if (!trimmed) {
      setRenamingId(null);
      return;
    }
    await onUpdateSchedule(scheduleId, { title: trimmed });
    setRenamingId(null);
  }

  async function handleDeleteActiveSchedule(schedule: VisualScheduleRow) {
    if (!window.confirm(`Delete the "${schedule.title}" schedule?`)) return;
    await onDeleteSchedule(schedule.id);
    const remaining = routines.filter((r) => r.id !== schedule.id);
    setActiveRoutineId(remaining[0]?.id ?? "");
  }

  async function handleAddStep(e: React.FormEvent) {
    e.preventDefault();
    if (!activeRoutine || !newStepLabel.trim()) return;
    const nextSteps: ScheduleStep[] = [
      ...activeRoutine.stepsJson,
      {
        id: makeStepId(),
        label: newStepLabel.trim(),
        symbolKey: newStepSymbol,
        imagePathname: newStepPhoto,
        completed: false,
      },
    ];
    await onUpdateSchedule(activeRoutine.id, { stepsJson: nextSteps });
    setNewStepLabel("");
    setNewStepSymbol("sparkles");
    setNewStepPhoto(null);
  }

  async function handleDeleteStep(schedule: VisualScheduleRow, stepId: string) {
    const nextSteps = schedule.stepsJson.filter((s) => s.id !== stepId);
    await onUpdateSchedule(schedule.id, { stepsJson: nextSteps });
  }

  async function handleMoveStep(
    schedule: VisualScheduleRow,
    index: number,
    direction: -1 | 1
  ) {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= schedule.stepsJson.length) return;
    const copy = [...schedule.stepsJson];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, moved);
    await onUpdateSchedule(schedule.id, { stepsJson: copy });
  }

  async function handleSaveStepEdit(schedule: VisualScheduleRow, stepId: string) {
    const trimmed = editStepLabel.trim();
    if (!trimmed) {
      setEditingStepId(null);
      return;
    }
    const nextSteps = schedule.stepsJson.map((s) =>
      s.id === stepId
        ? { ...s, label: trimmed, symbolKey: editStepSymbol }
        : s
    );
    await onUpdateSchedule(schedule.id, { stepsJson: nextSteps });
    setEditingStepId(null);
  }

  async function handleSaveFirstThenSlot() {
    if (!firstThen || editingFirstThenIdx === null || !ftLabel.trim()) return;
    const nextSteps = firstThen.stepsJson.map((step, i) =>
      i === editingFirstThenIdx
        ? {
            ...step,
            label: ftLabel.trim(),
            symbolKey: ftSymbol,
            imagePathname: ftPhoto,
          }
        : step
    );
    await onUpdateSchedule(firstThen.id, { stepsJson: nextSteps });
    setEditingFirstThenIdx(null);
  }

  async function handleAddWaitingIdea(e: React.FormEvent) {
    e.preventDefault();
    const idea = newWaitIdea.trim();
    if (!idea) return;
    await onUpdateCustomConfig((prev) => ({
      ...prev,
      waitingIdeas: [...(prev.waitingIdeas ?? DEFAULT_WAITING_IDEAS), idea],
    }));
    setNewWaitIdea("");
  }

  async function handleDeleteWaitingIdea(index: number) {
    await onUpdateCustomConfig((prev) => {
      const current = prev.waitingIdeas ?? DEFAULT_WAITING_IDEAS;
      const next = current.filter((_, i) => i !== index);
      return {
        ...prev,
        waitingIdeas: next.length > 0 ? next : DEFAULT_WAITING_IDEAS,
      };
    });
  }

  const pct = totalSec > 0 ? Math.round((remainingSec / totalSec) * 100) : 0;
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;

  return (
    <div className="flex flex-col gap-5">
      {/* ── Choiceworks-style First–Then Board ── */}
      {firstThen && firstThen.stepsJson.length >= 2 && (
        <section className="rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--kv-ink)]">
                First – Then Board
              </h2>
              <p className="text-sm text-[var(--kv-ink-muted)]">
                Makes transitions predictable and calm. Tap either box to hear it.
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() =>
                  speakText(
                    `First: ${firstThen.stepsJson[0].label}. Then: ${firstThen.stepsJson[1].label}.`,
                    speechOpts
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white px-4 py-2 text-sm font-semibold cursor-pointer"
              >
                <Volume2 className="w-4 h-4" />
                Speak First–Then
              </button>
              <button
                type="button"
                onClick={() => resetSchedule(firstThen)}
                className="inline-flex items-center gap-1 rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm font-semibold text-[var(--kv-ink)] cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Reset
              </button>
              {!editMode && onRequestEditMode && (
                <button
                  type="button"
                  onClick={onRequestEditMode}
                  className="inline-flex items-center gap-1.5 rounded-xl border-2 border-[var(--kv-brand)]/40 bg-[var(--kv-brand-soft)] px-3 py-2 text-sm font-semibold text-[var(--kv-brand-dark)] hover:border-[var(--kv-brand)] cursor-pointer"
                >
                  <Pencil className="w-4 h-4" />
                  Edit Schedules
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-11 gap-3 items-center">
            {([0, 1] as const).map((slotIdx) => {
              const step = firstThen.stepsJson[slotIdx];
              const isFirst = slotIdx === 0;
              return (
                <React.Fragment key={step.id}>
                  <div className="sm:col-span-5 relative">
                    <button
                      type="button"
                      onClick={() => {
                        if (editMode) {
                          setEditingFirstThenIdx(slotIdx);
                          setFtLabel(step.label);
                          setFtSymbol(step.symbolKey);
                          setFtPhoto(step.imagePathname ?? null);
                        } else {
                          void toggleStep(firstThen, step.id);
                        }
                      }}
                      className={`w-full aac-tile rounded-2xl border-2 border-b-4 p-5 flex flex-col items-center gap-3 text-center cursor-pointer ${
                        step.completed
                          ? "bg-[#DCFCE7] border-[#22C55E] text-[#14532D]"
                          : isFirst
                          ? "bg-[#FEF6D8] border-[#D99B16] text-[#3B2B04]"
                          : "bg-[#E0EFFE] border-[#3B82F6] text-[#0F2952]"
                      }`}
                    >
                      <span className="text-xs font-bold tracking-wider uppercase px-3 py-1 rounded-full bg-black/10">
                        {isFirst ? "1. FIRST" : "2. THEN"}{" "}
                        {step.completed ? "— ALL DONE!" : ""}
                      </span>
                      <AacSymbol
                        symbolKey={step.symbolKey}
                        imagePathname={step.imagePathname}
                        size={52}
                      />
                      <span className="font-[family-name:var(--font-display)] text-2xl font-semibold">
                        {step.label}
                      </span>
                      {editMode && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-white/80 px-2.5 py-1 text-xs font-bold text-[#15535A] border border-[#1F6F78]/30">
                          <Pencil className="w-3 h-3" />
                          Tap to edit {isFirst ? "First" : "Then"}
                        </span>
                      )}
                    </button>
                  </div>
                  {isFirst && (
                    <div className="sm:col-span-1 flex justify-center">
                      <ArrowRight className="w-8 h-8 text-[var(--kv-brand)] rotate-90 sm:rotate-0" />
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>

          {/* Inline First–Then Slot Editor */}
          {editMode && editingFirstThenIdx !== null && (
            <div className="mt-4 rounded-2xl border-2 border-[var(--kv-brand)] bg-[var(--kv-bg)] p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-sm text-[var(--kv-ink)]">
                  Edit {editingFirstThenIdx === 0 ? "1. FIRST" : "2. THEN"} Activity
                </p>
                <button
                  type="button"
                  onClick={() => setEditingFirstThenIdx(null)}
                  className="text-[var(--kv-ink-muted)] hover:text-[var(--kv-ink)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={ftLabel}
                  onChange={(e) => setFtLabel(e.target.value)}
                  placeholder="Activity name (e.g. Brush teeth)"
                  className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] px-3 py-2 text-sm font-medium"
                />
                <select
                  value={ftSymbol}
                  onChange={(e) => setFtSymbol(e.target.value)}
                  className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] px-3 py-2 text-sm"
                >
                  {SYMBOL_CATALOG.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <label className="inline-flex items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-[var(--kv-border)] bg-[var(--kv-surface)] px-3 py-2 text-xs font-semibold text-[var(--kv-ink)] cursor-pointer hover:border-[var(--kv-brand)]">
                  <Camera className="w-4 h-4 text-[var(--kv-brand)]" />
                  {uploadingPhoto
                    ? "Uploading…"
                    : ftPhoto
                    ? "Photo attached (change)"
                    : "Upload photo (optional)"}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const p = await uploadPrivatePhoto(file);
                      if (p) setFtPhoto(p);
                    }}
                  />
                </label>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveFirstThenSlot}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--kv-brand)] text-white px-4 py-2 text-sm font-semibold cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  Save Activity
                </button>
                {ftPhoto && (
                  <button
                    type="button"
                    onClick={() => setFtPhoto(null)}
                    className="rounded-xl border border-[var(--kv-border)] px-3 py-2 text-xs font-semibold text-[var(--kv-ink-muted)] cursor-pointer"
                  >
                    Remove photo
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* ── Visual Schedule + Calm Waiting Countdown Timer ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Multi-step Visual Schedule */}
        <section className="lg:col-span-7 rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--kv-ink)]">
              Visual Schedule
            </h2>
            <div className="flex items-center gap-2 flex-wrap">
              {routines.map((r) => (
                <div key={r.id} className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveRoutineId(r.id)}
                    className={`rounded-xl border-2 px-3 py-1.5 text-sm font-semibold cursor-pointer ${
                      activeRoutine?.id === r.id
                        ? "border-[var(--kv-brand)] bg-[var(--kv-brand-soft)] text-[var(--kv-ink)]"
                        : "border-[var(--kv-border)] bg-[var(--kv-bg)] text-[var(--kv-ink-muted)]"
                    }`}
                  >
                    {r.title}
                  </button>
                </div>
              ))}
              {editMode && (
                <button
                  type="button"
                  onClick={() => setShowNewScheduleForm((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white px-3 py-1.5 text-sm font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  New Schedule
                </button>
              )}
            </div>
          </div>

          {/* Create New Visual Schedule Form */}
          {editMode && showNewScheduleForm && (
            <form
              onSubmit={handleAddSchedule}
              className="mb-4 rounded-2xl border-2 border-[var(--kv-brand)] bg-[var(--kv-bg)] p-4 flex flex-col gap-2.5"
            >
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold text-[var(--kv-ink)]">
                  Create a New Visual Schedule
                </p>
                <button
                  type="button"
                  onClick={() => setShowNewScheduleForm(false)}
                  className="text-[var(--kv-ink-muted)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  value={newScheduleTitle}
                  onChange={(e) => setNewScheduleTitle(e.target.value)}
                  placeholder="Schedule name (e.g. After School, Weekend)"
                  className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] px-3 py-2 text-sm font-medium"
                />
                <input
                  type="text"
                  value={newScheduleFirstStep}
                  onChange={(e) => setNewScheduleFirstStep(e.target.value)}
                  placeholder="First step (e.g. Take off shoes)"
                  className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] px-3 py-2 text-sm font-medium"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--kv-brand)] text-white px-4 py-2 text-sm font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Create Schedule
                </button>
              </div>
            </form>
          )}

          {/* Active Schedule Controls in Edit Mode (Rename / Delete Default or Custom Schedule) */}
          {editMode && activeRoutine && (
            <div className="mb-3 rounded-xl border-2 border-[var(--kv-brand)]/30 bg-[var(--kv-brand-soft)]/50 p-3 flex flex-wrap items-center justify-between gap-2">
              {renamingId === activeRoutine.id ? (
                <div className="flex items-center gap-2 flex-1">
                  <input
                    type="text"
                    value={renameTitle}
                    onChange={(e) => setRenameTitle(e.target.value)}
                    className="flex-1 rounded-lg border-2 border-[var(--kv-brand)] bg-[var(--kv-surface)] px-3 py-1.5 text-sm font-semibold"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => handleRenameSchedule(activeRoutine.id)}
                    className="rounded-lg bg-[var(--kv-brand)] text-white px-3 py-1.5 text-xs font-semibold cursor-pointer"
                  >
                    Save Name
                  </button>
                  <button
                    type="button"
                    onClick={() => setRenamingId(null)}
                    className="rounded-lg border border-[var(--kv-border)] bg-[var(--kv-surface)] px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <>
                  <span className="text-xs font-bold text-[var(--kv-ink)]">
                    Editing “{activeRoutine.title}”
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(activeRoutine.id);
                        setRenameTitle(activeRoutine.title);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--kv-border)] bg-[var(--kv-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--kv-ink)] hover:border-[var(--kv-brand)] cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Rename
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteActiveSchedule(activeRoutine)}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-300 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete Schedule
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {!activeRoutine ? (
            <div className="rounded-2xl border-2 border-dashed border-[var(--kv-border)] bg-[var(--kv-bg)] p-8 text-center flex flex-col items-center gap-3">
              <p className="text-sm font-semibold text-[var(--kv-ink-muted)]">
                No visual schedules yet.
              </p>
              <button
                type="button"
                onClick={() => {
                  if (!editMode && onRequestEditMode) {
                    onRequestEditMode();
                  } else {
                    setShowNewScheduleForm(true);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--kv-brand)] text-white px-4 py-2 text-sm font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Create Your First Visual Schedule
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--kv-ink-muted)] mb-2">
                <span>
                  {activeRoutine.stepsJson.filter((s) => s.completed).length} of{" "}
                  {activeRoutine.stepsJson.length} steps finished
                </span>
                <button
                  type="button"
                  onClick={() => resetSchedule(activeRoutine)}
                  className="text-[var(--kv-brand)] hover:underline cursor-pointer"
                >
                  Reset checklist
                </button>
              </div>
              <div className="flex flex-col gap-2.5">
                {activeRoutine.stepsJson.map((step, idx) => (
                  <div
                    key={step.id}
                    className={`flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border-2 p-3.5 transition-colors ${
                      step.completed
                        ? "border-[#22C55E] bg-[#DCFCE7]/70 text-[#14532D]"
                        : "border-[var(--kv-border)] bg-[var(--kv-bg)] text-[var(--kv-ink)]"
                    }`}
                  >
                    {editMode && editingStepId === step.id ? (
                      <div className="flex flex-wrap items-center gap-2 w-full">
                        <input
                          type="text"
                          value={editStepLabel}
                          onChange={(e) => setEditStepLabel(e.target.value)}
                          className="flex-1 min-w-[160px] rounded-xl border-2 border-[var(--kv-brand)] bg-[var(--kv-surface)] px-3 py-2 text-sm font-semibold"
                          autoFocus
                        />
                        <select
                          value={editStepSymbol}
                          onChange={(e) => setEditStepSymbol(e.target.value)}
                          className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] px-2.5 py-2 text-sm"
                        >
                          {SYMBOL_CATALOG.map((s) => (
                            <option key={s.key} value={s.key}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => handleSaveStepEdit(activeRoutine, step.id)}
                          className="rounded-xl bg-[var(--kv-brand)] text-white px-3 py-2 text-xs font-semibold cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingStepId(null)}
                          className="rounded-xl border border-[var(--kv-border)] bg-[var(--kv-surface)] px-3 py-2 text-xs font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => toggleStep(activeRoutine, step.id)}
                          className="flex items-center gap-3 flex-1 min-w-[160px] text-left cursor-pointer"
                        >
                          {step.completed ? (
                            <CheckCircle2 className="w-7 h-7 text-[#22C55E] shrink-0" />
                          ) : (
                            <Circle className="w-7 h-7 text-[var(--kv-ink-muted)] shrink-0" />
                          )}
                          <div className="w-11 h-11 rounded-xl bg-[var(--kv-surface)] border border-[var(--kv-border)] flex items-center justify-center shrink-0">
                            <AacSymbol
                              symbolKey={step.symbolKey}
                              imagePathname={step.imagePathname}
                              size={26}
                            />
                          </div>
                          <div>
                            <span className="text-xs font-semibold opacity-70">
                              Step {idx + 1}
                            </span>
                            <p
                              className={`font-semibold text-base sm:text-lg leading-tight ${
                                step.completed ? "line-through opacity-75" : ""
                              }`}
                            >
                              {step.label}
                            </p>
                          </div>
                        </button>
                        <div className="flex items-center gap-1.5">
                          {editMode ? (
                            <>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveStep(activeRoutine, idx, -1)}
                                aria-label="Move step up"
                                className="rounded-lg border border-[var(--kv-border)] bg-[var(--kv-surface)] p-2 text-[var(--kv-ink)] disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowUp className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === activeRoutine.stepsJson.length - 1}
                                onClick={() => handleMoveStep(activeRoutine, idx, 1)}
                                aria-label="Move step down"
                                className="rounded-lg border border-[var(--kv-border)] bg-[var(--kv-surface)] p-2 text-[var(--kv-ink)] disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowDown className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingStepId(step.id);
                                  setEditStepLabel(step.label);
                                  setEditStepSymbol(step.symbolKey);
                                }}
                                aria-label={`Edit ${step.label}`}
                                className="rounded-lg border border-[var(--kv-border)] bg-[var(--kv-surface)] p-2 text-[var(--kv-brand)] cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteStep(activeRoutine, step.id)}
                                aria-label={`Delete ${step.label}`}
                                className="rounded-lg border border-red-200 bg-red-50 p-2 text-red-700 hover:bg-red-100 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => speakText(step.label, speechOpts)}
                              aria-label={`Speak ${step.label}`}
                              className="rounded-xl border border-[var(--kv-border)] bg-[var(--kv-surface)] p-2.5 text-[var(--kv-brand)] hover:bg-[var(--kv-brand-soft)] cursor-pointer"
                            >
                              <Volume2 className="w-5 h-5" />
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>

              {/* Add New Step Form (Edit Mode) */}
              {editMode && (
                <form
                  onSubmit={handleAddStep}
                  className="mt-4 rounded-2xl border-2 border-dashed border-[var(--kv-brand)]/60 bg-[var(--kv-bg)] p-3.5 flex flex-col gap-2.5"
                >
                  <p className="text-xs font-bold uppercase tracking-wide text-[var(--kv-brand-dark)]">
                    + Add Step to “{activeRoutine.title}”
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      required
                      value={newStepLabel}
                      onChange={(e) => setNewStepLabel(e.target.value)}
                      placeholder="Step label (e.g. Put on shoes)"
                      className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] px-3 py-2 text-sm font-medium"
                    />
                    <select
                      value={newStepSymbol}
                      onChange={(e) => setNewStepSymbol(e.target.value)}
                      className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] px-3 py-2 text-sm"
                    >
                      {SYMBOL_CATALOG.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                    <label className="inline-flex items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-[var(--kv-border)] bg-[var(--kv-surface)] px-3 py-2 text-xs font-semibold text-[var(--kv-ink)] cursor-pointer">
                      <Camera className="w-4 h-4 text-[var(--kv-brand)]" />
                      {uploadingPhoto
                        ? "Uploading…"
                        : newStepPhoto
                        ? "Photo added"
                        : "Add photo"}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          const p = await uploadPrivatePhoto(f);
                          if (p) setNewStepPhoto(p);
                        }}
                      />
                    </label>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white px-4 py-2 text-sm font-semibold cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Add Step
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </section>

        {/* Calm Visual Waiting Timer */}
        <section className="lg:col-span-5 rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--kv-ink)] flex items-center gap-2">
              <Timer className="w-5 h-5 text-[var(--kv-brand)]" />
              Calm Waiting Timer
            </h2>
            <p className="text-sm text-[var(--kv-ink-muted)] mt-0.5">
              Watch the calm bar shrink so waiting has a clear, gentle end.
            </p>

            {/* Preset durations */}
            <div className="grid grid-cols-4 gap-2 mt-4">
              {WAIT_PRESETS.map((p) => (
                <button
                  key={p.sec}
                  type="button"
                  onClick={() => {
                    setTimerRunning(false);
                    setTotalSec(p.sec);
                    setRemainingSec(p.sec);
                  }}
                  className={`rounded-xl border-2 py-2 text-sm font-semibold cursor-pointer ${
                    totalSec === p.sec
                      ? "border-[var(--kv-brand)] bg-[var(--kv-brand-soft)] text-[var(--kv-ink)]"
                      : "border-[var(--kv-border)] bg-[var(--kv-bg)] text-[var(--kv-ink-muted)]"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Big Visual Shrinking Bar */}
            <div className="mt-5 rounded-2xl bg-[var(--kv-bg)] border-2 border-[var(--kv-border)] p-5 text-center">
              <div className="font-[family-name:var(--font-display)] text-5xl font-bold text-[var(--kv-ink)] tabular-nums">
                {mins}:{secs.toString().padStart(2, "0")}
              </div>
              <div className="mt-4 h-7 w-full rounded-full bg-[var(--kv-surface-soft)] overflow-hidden border border-[var(--kv-border)]">
                <div
                  className="h-full rounded-full transition-all duration-700"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: pct <= 20 ? "#EAB308" : "#1F6F78",
                  }}
                />
              </div>
              <p className="text-xs font-medium text-[var(--kv-ink-muted)] mt-2">
                {remainingSec === 0
                  ? "All done waiting!"
                  : timerRunning
                  ? "Waiting calmly…"
                  : "Tap Start when ready"}
              </p>

              <div className="mt-4 flex items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    if (remainingSec === 0) setRemainingSec(totalSec);
                    setTimerRunning((r) => !r);
                  }}
                  className="inline-flex items-center gap-2 rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white px-5 py-2.5 font-semibold cursor-pointer"
                >
                  {timerRunning ? (
                    <>
                      <Pause className="w-4 h-4" /> Pause
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4" /> Start
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTimerRunning(false);
                    setRemainingSec(totalSec);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] px-4 py-2.5 font-semibold text-[var(--kv-ink)] cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" /> Reset
                </button>
              </div>
            </div>
          </div>

          <div className="mt-4 rounded-xl bg-[var(--kv-brand-soft)]/70 p-3.5 text-sm text-[var(--kv-ink)]">
            <p className="font-semibold mb-1.5">While I wait, I can:</p>
            {editMode ? (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {waitingIdeas.map((idea, i) => (
                    <span
                      key={`${idea}-${i}`}
                      className="inline-flex items-center gap-1 rounded-lg bg-[var(--kv-surface)] border border-[var(--kv-border)] px-2.5 py-1 text-xs font-medium"
                    >
                      {idea}
                      <button
                        type="button"
                        onClick={() => handleDeleteWaitingIdea(i)}
                        aria-label={`Remove ${idea}`}
                        className="text-red-600 hover:text-red-800 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
                <form onSubmit={handleAddWaitingIdea} className="flex gap-2">
                  <input
                    type="text"
                    value={newWaitIdea}
                    onChange={(e) => setNewWaitIdea(e.target.value)}
                    placeholder="Add waiting idea (e.g. Play with trains)"
                    className="flex-1 rounded-lg border border-[var(--kv-border)] bg-[var(--kv-surface)] px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[var(--kv-brand)] text-white px-3 py-1.5 text-xs font-semibold cursor-pointer"
                  >
                    Add
                  </button>
                </form>
              </div>
            ) : (
              <p className="text-[var(--kv-ink-muted)]">
                {waitingIdeas.join(" • ")}
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
