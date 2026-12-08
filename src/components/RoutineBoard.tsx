"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Circle,
  Pause,
  Play,
  RotateCcw,
  Timer,
  Volume2,
} from "lucide-react";
import type { ChildProfileRow, ScheduleStep, VisualScheduleRow } from "@/db/schema";
import { AacSymbol } from "@/components/AacSymbol";
import { playEnvironmentalSynth, speakText } from "@/lib/speech";

interface RoutineBoardProps {
  child: ChildProfileRow;
  schedules: VisualScheduleRow[];
  onUpdateSchedule: (scheduleId: string, steps: ScheduleStep[]) => Promise<void>;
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

export function RoutineBoard({
  child,
  schedules,
  onUpdateSchedule,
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

  const activeRoutine =
    routines.find((r) => r.id === activeRoutineId) ?? routines[0];

  const speechOpts = {
    locale: child.voiceLocale,
    voiceName: child.voiceName,
    voiceEngine: child.voiceEngine,
    voicePersona: child.voicePersona,
    context: "calm" as const,
    rate: child.voiceRate,
    pitch: child.voicePitch,
  };

  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          playEnvironmentalSynth("chime-success");
          speakText("Waiting is all finished! Well done.", speechOpts);
          return 0;
        }
        if (prev === 11) {
          speakText("Ten seconds left", speechOpts);
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timerRunning]);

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
    await onUpdateSchedule(schedule.id, updated);
  }

  async function resetSchedule(schedule: VisualScheduleRow) {
    const reset = schedule.stepsJson.map((s) => ({ ...s, completed: false }));
    await onUpdateSchedule(schedule.id, reset);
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
            <div className="flex items-center gap-2">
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
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-11 gap-3 items-center">
            {/* FIRST */}
            <button
              type="button"
              onClick={() => toggleStep(firstThen, firstThen.stepsJson[0].id)}
              className={`sm:col-span-5 aac-tile rounded-2xl border-2 border-b-4 p-5 flex flex-col items-center gap-3 text-center cursor-pointer ${
                firstThen.stepsJson[0].completed
                  ? "bg-[#DCFCE7] border-[#22C55E] text-[#14532D]"
                  : "bg-[#FEF6D8] border-[#D99B16] text-[#3B2B04]"
              }`}
            >
              <span className="text-xs font-bold tracking-wider uppercase px-3 py-1 rounded-full bg-black/10">
                1. FIRST {firstThen.stepsJson[0].completed ? "— ALL DONE!" : ""}
              </span>
              <AacSymbol
                symbolKey={firstThen.stepsJson[0].symbolKey}
                imagePathname={firstThen.stepsJson[0].imagePathname}
                size={52}
              />
              <span className="font-[family-name:var(--font-display)] text-2xl font-semibold">
                {firstThen.stepsJson[0].label}
              </span>
            </button>

            <div className="sm:col-span-1 flex justify-center">
              <ArrowRight className="w-8 h-8 text-[var(--kv-brand)] rotate-90 sm:rotate-0" />
            </div>

            {/* THEN */}
            <button
              type="button"
              onClick={() => toggleStep(firstThen, firstThen.stepsJson[1].id)}
              className={`sm:col-span-5 aac-tile rounded-2xl border-2 border-b-4 p-5 flex flex-col items-center gap-3 text-center cursor-pointer ${
                firstThen.stepsJson[1].completed
                  ? "bg-[#DCFCE7] border-[#22C55E] text-[#14532D]"
                  : "bg-[#E0EFFE] border-[#3B82F6] text-[#0F2952]"
              }`}
            >
              <span className="text-xs font-bold tracking-wider uppercase px-3 py-1 rounded-full bg-black/10">
                2. THEN {firstThen.stepsJson[1].completed ? "— ALL DONE!" : ""}
              </span>
              <AacSymbol
                symbolKey={firstThen.stepsJson[1].symbolKey}
                imagePathname={firstThen.stepsJson[1].imagePathname}
                size={52}
              />
              <span className="font-[family-name:var(--font-display)] text-2xl font-semibold">
                {firstThen.stepsJson[1].label}
              </span>
            </button>
          </div>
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
                <button
                  key={r.id}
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
              ))}
            </div>
          </div>

          {activeRoutine && (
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
                    className={`flex items-center justify-between gap-3 rounded-2xl border-2 p-3.5 transition-colors ${
                      step.completed
                        ? "border-[#22C55E] bg-[#DCFCE7]/70 text-[#14532D]"
                        : "border-[var(--kv-border)] bg-[var(--kv-bg)] text-[var(--kv-ink)]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleStep(activeRoutine, step.id)}
                      className="flex items-center gap-3 flex-1 text-left cursor-pointer"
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
                    <button
                      type="button"
                      onClick={() => speakText(step.label, speechOpts)}
                      aria-label={`Speak ${step.label}`}
                      className="rounded-xl border border-[var(--kv-border)] bg-[var(--kv-surface)] p-2.5 text-[var(--kv-brand)] hover:bg-[var(--kv-brand-soft)] cursor-pointer"
                    >
                      <Volume2 className="w-5 h-5" />
                    </button>
                  </div>
                ))}
              </div>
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
            <p className="font-semibold mb-1">While I wait, I can:</p>
            <p className="text-[var(--kv-ink-muted)]">
              Squeeze a sensory toy • Look at a picture book • Count slowly to 10 • Listen to calm music
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
