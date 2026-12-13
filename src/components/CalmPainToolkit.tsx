"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Volume2,
  Wind,
} from "lucide-react";
import type {
  ChildCustomConfig,
  ChildProfileRow,
  CustomCalmItem,
} from "@/db/schema";
import { AacSymbol, SYMBOL_CATALOG } from "@/components/AacSymbol";
import {
  buildChildSpeechOptions,
  playEnvironmentalSynth,
  speakText,
  stopSpeaking,
} from "@/lib/speech";
import { prewarmPhrases } from "@/lib/speech-prewarm";

interface CalmPainToolkitProps {
  child: ChildProfileRow;
  editMode?: boolean;
  onRequestEditMode?: () => void;
  onUpdateCustomConfig: (
    updater: (prev: ChildCustomConfig) => ChildCustomConfig
  ) => Promise<void>;
  onLogEvent: (
    eventType: "zone" | "pain" | "sos",
    summary: string,
    metadata?: Record<string, unknown>
  ) => void;
}

const ZONES = [
  {
    id: "blue",
    name: "Blue Zone",
    feelings: "Tired, sad, sick, or low energy",
    spoken: "I am in the Blue Zone. I feel tired, sad, or need gentle comfort.",
    bg: "#DBEAFE",
    border: "#3B82F6",
    text: "#1E3A8A",
    strategies: [
      { label: "Rest in a cosy spot", spoken: "I need to rest in a cosy spot" },
      { label: "Have a drink of water", spoken: "Can I have a drink of water please?" },
      { label: "Gentle hug", spoken: "I would like a gentle hug" },
    ],
  },
  {
    id: "green",
    name: "Green Zone",
    feelings: "Calm, happy, safe, and ready",
    spoken: "I am in the Green Zone. I feel calm, happy, and ready.",
    bg: "#DCFCE7",
    border: "#22C55E",
    text: "#14532D",
    strategies: [
      { label: "Keep going!", spoken: "I feel good and ready to carry on" },
      { label: "Play or read", spoken: "I am ready to play or read" },
      { label: "Share a smile", spoken: "I am feeling happy right now" },
    ],
  },
  {
    id: "yellow",
    name: "Yellow Zone",
    feelings: "Frustrated, worried, wiggly, or too loud",
    spoken: "I am in the Yellow Zone. Things feel tricky or too loud. I need help to calm down.",
    bg: "#FEF3C7",
    border: "#EAB308",
    text: "#713F12",
    strategies: [
      { label: "Ear defenders", spoken: "I need my ear defenders please" },
      { label: "5 slow breaths", spoken: "Let's do five slow breaths together" },
      { label: "Quiet break", spoken: "I need a quiet break for five minutes" },
    ],
  },
  {
    id: "red",
    name: "Red Zone",
    feelings: "Overwhelmed, angry, or meltdown warning",
    spoken: "I am in the Red Zone. I feel overwhelmed. Please stay calm, lower voices, and give me safe space.",
    bg: "#FEE2E2",
    border: "#DC2626",
    text: "#7F1D1D",
    strategies: [
      { label: "Quiet safe space NOW", spoken: "Please take me to a quiet safe space right now" },
      { label: "Lower voices & lights", spoken: "Please use quiet voices and dim the lights" },
      { label: "No questions right now", spoken: "Please wait — no questions until I feel calmer" },
    ],
  },
];

const BODY_PARTS = [
  { id: "head", label: "Head", spoken: "My head hurts", x: 110, y: 36, r: 22 },
  { id: "ears", label: "Ears (Too loud)", spoken: "My ears hurt. It is too loud.", x: 75, y: 38, r: 14 },
  { id: "teeth", label: "Mouth / Teeth", spoken: "My mouth or teeth hurt", x: 145, y: 44, r: 14 },
  { id: "throat", label: "Throat", spoken: "My throat hurts", x: 110, y: 74, r: 14 },
  { id: "chest", label: "Chest", spoken: "My chest feels tight or hurts", x: 110, y: 108, r: 18 },
  { id: "tummy", label: "Tummy", spoken: "My tummy hurts", x: 110, y: 150, r: 21 },
  { id: "left-arm", label: "Arm / Hand", spoken: "My arm or hand hurts", x: 54, y: 128, r: 16 },
  { id: "right-arm", label: "Arm / Hand", spoken: "My other arm or hand hurts", x: 166, y: 128, r: 16 },
  { id: "legs", label: "Legs / Knees", spoken: "My legs hurt", x: 110, y: 218, r: 20 },
  { id: "feet", label: "Feet", spoken: "My feet hurt or my shoes feel tight", x: 110, y: 268, r: 18 },
];

const DEFAULT_SENSORY_COMFORTS: CustomCalmItem[] = [
  { id: "sc-ear", label: "Ear defenders", spoken: "I need my ear defenders please", symbolKey: "headphones" },
  { id: "sc-quiet", label: "Quiet corner", spoken: "I want to go to the quiet corner", symbolKey: "leaf-calm" },
  { id: "sc-water", label: "Drink of water", spoken: "Can I have a cold drink of water please?", symbolKey: "water" },
  { id: "sc-lights", label: "Dim the lights", spoken: "The lights are too bright. Please dim the lights.", symbolKey: "moon-sleep" },
  { id: "sc-hug", label: "Deep pressure / hug", spoken: "I would like a firm hug or weighted blanket", symbolKey: "hug" },
  { id: "sc-itchy", label: "Clothes feel itchy", spoken: "My clothes or label feel itchy and uncomfortable", symbolKey: "bandage" },
];

export function CalmPainToolkit({
  child,
  editMode = false,
  onRequestEditMode,
  onUpdateCustomConfig,
  onLogEvent,
}: CalmPainToolkitProps) {
  const [selectedZone, setSelectedZone] = useState<string>("yellow");
  const [selectedPart, setSelectedPart] = useState<string | null>(null);
  const [painLevel, setPainLevel] = useState<"a little" | "a lot">("a little");
  const [breathingActive, setBreathingActive] = useState(false);
  const [breathPhase, setBreathPhase] = useState<"Breathe in slowly…" | "Breathe out gently…">(
    "Breathe in slowly…"
  );

  // Inline Edit Mode forms for Calm page
  const [newStrategyLabel, setNewStrategyLabel] = useState("");
  const [newStrategySpoken, setNewStrategySpoken] = useState("");
  const [newComfortLabel, setNewComfortLabel] = useState("");
  const [newComfortSpoken, setNewComfortSpoken] = useState("");
  const [newComfortSymbol, setNewComfortSymbol] = useState("leaf-calm");

  const sensoryComforts = useMemo<CustomCalmItem[]>(() => {
    const custom = child.customConfigJson?.sensoryComforts;
    return custom && custom.length > 0 ? custom : DEFAULT_SENSORY_COMFORTS;
  }, [child.customConfigJson?.sensoryComforts]);

  const activeZone = ZONES.find((z) => z.id === selectedZone) ?? ZONES[1];

  const activeZoneStrategies = useMemo<CustomCalmItem[]>(() => {
    const custom = child.customConfigJson?.zoneStrategies?.[activeZone.id];
    if (custom) return custom;
    return activeZone.strategies.map((s, idx) => ({
      id: `${activeZone.id}-default-${idx}`,
      label: s.label,
      spoken: s.spoken,
    }));
  }, [child.customConfigJson?.zoneStrategies, activeZone]);

  async function handleAddZoneStrategy(e: React.FormEvent) {
    e.preventDefault();
    const label = newStrategyLabel.trim();
    if (!label) return;
    const spoken = newStrategySpoken.trim() || label;
    const nextItem: CustomCalmItem = {
      id: `zs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label,
      spoken,
    };
    await onUpdateCustomConfig((prev) => ({
      ...prev,
      zoneStrategies: {
        ...(prev.zoneStrategies ?? {}),
        [activeZone.id]: [...activeZoneStrategies, nextItem],
      },
    }));
    setNewStrategyLabel("");
    setNewStrategySpoken("");
  }

  async function handleDeleteZoneStrategy(id: string) {
    const next = activeZoneStrategies.filter((s) => s.id !== id);
    await onUpdateCustomConfig((prev) => ({
      ...prev,
      zoneStrategies: {
        ...(prev.zoneStrategies ?? {}),
        [activeZone.id]: next,
      },
    }));
  }

  async function handleResetZoneStrategies() {
    await onUpdateCustomConfig((prev) => {
      const nextZones = { ...(prev.zoneStrategies ?? {}) };
      delete nextZones[activeZone.id];
      return { ...prev, zoneStrategies: nextZones };
    });
  }

  async function handleAddSensoryComfort(e: React.FormEvent) {
    e.preventDefault();
    const label = newComfortLabel.trim();
    if (!label) return;
    const spoken = newComfortSpoken.trim() || `I would like ${label.toLowerCase()} please`;
    const nextItem: CustomCalmItem = {
      id: `sc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label,
      spoken,
      symbolKey: newComfortSymbol,
    };
    await onUpdateCustomConfig((prev) => ({
      ...prev,
      sensoryComforts: [...sensoryComforts, nextItem],
    }));
    setNewComfortLabel("");
    setNewComfortSpoken("");
    setNewComfortSymbol("leaf-calm");
  }

  async function handleDeleteSensoryComfort(id: string) {
    const next = sensoryComforts.filter((c) => c.id !== id);
    await onUpdateCustomConfig((prev) => ({
      ...prev,
      sensoryComforts: next,
    }));
  }

  async function handleResetSensoryComforts() {
    await onUpdateCustomConfig((prev) => ({
      ...prev,
      sensoryComforts: undefined,
    }));
  }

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

  // Pre-warm calm zone cards, breathing prompts & sensory comforts for instant <5ms playback
  useEffect(() => {
    const controller = new AbortController();
    const items = [
      { text: "Breathe in slowly", context: "calm" as const },
      { text: "Breathe out gently", context: "calm" as const },
      ...ZONES.map((z) => ({ text: z.spoken, context: "calm" as const })),
      ...ZONES.flatMap((z) =>
        z.strategies.map((s) => ({ text: s.spoken, context: "calm" as const }))
      ),
      ...sensoryComforts.map((c) => ({ text: c.spoken, context: "calm" as const })),
      ...BODY_PARTS.slice(0, 8).map((p) => ({
        text: `${p.spoken}.`,
        context: "calm" as const,
      })),
    ];
    void prewarmPhrases(items, speechOpts, {
      concurrency: 2,
      synthesizeMissing: 2,
      signal: controller.signal,
    });
    return () => controller.abort();
  }, [speechOpts, sensoryComforts]);

  useEffect(() => {
    if (!breathingActive) return;
    let inhale = true;
    setBreathPhase("Breathe in slowly…");
    speakText("Breathe in slowly", speechOpts);

    const timer = setInterval(() => {
      inhale = !inhale;
      const msg = inhale ? "Breathe in slowly…" : "Breathe out gently…";
      setBreathPhase(msg);
      speakText(inhale ? "Breathe in slowly" : "Breathe out gently", speechOpts);
    }, 4000);

    return () => {
      clearInterval(timer);
      stopSpeaking();
    };
  }, [breathingActive, speechOpts]);

  function handleSelectZone(zone: (typeof ZONES)[number]) {
    setSelectedZone(zone.id);
    speakText(zone.spoken, speechOpts);
    onLogEvent(
      zone.id === "red" ? "sos" : "zone",
      `${zone.name}: ${zone.feelings}`,
      { zone: zone.id }
    );
  }

  function handleTapBodyPart(part: (typeof BODY_PARTS)[number]) {
    setSelectedPart(part.id);
    const fullPhrase =
      painLevel === "a lot"
        ? `${part.spoken}. It hurts a lot.`
        : `${part.spoken}.`;
    speakText(fullPhrase, speechOpts);
    onLogEvent("pain", `Body check-in: ${part.label} (${painLevel})`, {
      bodyPart: part.id,
      painLevel,
    });
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* ── Left Column: Zones of Regulation + Guided Breathing ── */}
      <div className="lg:col-span-7 flex flex-col gap-5">
        <section className="rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--kv-ink)]">
                How does my body feel right now?
              </h2>
              <p className="text-sm text-[var(--kv-ink-muted)]">
                Tap a colour zone to tell mum, dad, or teacher how you feel.
              </p>
            </div>
            {!editMode && onRequestEditMode && (
              <button
                type="button"
                onClick={onRequestEditMode}
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--kv-brand)]/40 bg-[var(--kv-brand-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--kv-brand-dark)] cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                Edit Calmers
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            {ZONES.map((zone) => {
              const isSelected = selectedZone === zone.id;
              return (
                <button
                  key={zone.id}
                  type="button"
                  onClick={() => handleSelectZone(zone)}
                  style={{
                    backgroundColor: zone.bg,
                    borderColor: zone.border,
                    color: zone.text,
                  }}
                  className={`aac-tile rounded-2xl border-2 border-b-4 p-4 text-left cursor-pointer ${
                    isSelected ? "ring-4 ring-[var(--kv-brand)]/40" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-[family-name:var(--font-display)] text-lg font-bold">
                      {zone.name}
                    </span>
                    <Volume2 className="w-4 h-4 opacity-75 shrink-0" />
                  </div>
                  <p className="text-sm mt-1 leading-snug opacity-90">
                    {zone.feelings}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Tailored Calming Strategies for Active Zone */}
          <div className="mt-4 pt-4 border-t border-[var(--kv-border)]">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <p className="text-sm font-semibold text-[var(--kv-ink)]">
                Helpful choices for the {activeZone.name}:
              </p>
              {editMode && child.customConfigJson?.zoneStrategies?.[activeZone.id] && (
                <button
                  type="button"
                  onClick={handleResetZoneStrategies}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--kv-brand)] hover:underline cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Restore defaults
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {activeZoneStrategies.map((s) => (
                <div key={s.id} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      speakText(s.spoken, speechOpts);
                      onLogEvent("zone", `Strategy chosen: ${s.label}`, {
                        zone: activeZone.id,
                      });
                    }}
                    className="w-full aac-tile rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] hover:border-[var(--kv-brand)] px-3.5 py-3 text-left font-semibold text-sm text-[var(--kv-ink)] flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="pr-5">{s.label}</span>
                    {!editMode && (
                      <Volume2 className="w-4 h-4 text-[var(--kv-brand)] shrink-0" />
                    )}
                  </button>
                  {editMode && (
                    <button
                      type="button"
                      onClick={() => handleDeleteZoneStrategy(s.id)}
                      aria-label={`Delete ${s.label}`}
                      className="absolute top-2 right-2 rounded-lg bg-red-50 border border-red-200 p-1 text-red-700 hover:bg-red-100 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {editMode && (
              <form
                onSubmit={handleAddZoneStrategy}
                className="mt-3 rounded-xl border-2 border-dashed border-[var(--kv-brand)]/50 bg-[var(--kv-bg)] p-3 grid grid-cols-1 sm:grid-cols-3 gap-2"
              >
                <input
                  type="text"
                  required
                  value={newStrategyLabel}
                  onChange={(e) => setNewStrategyLabel(e.target.value)}
                  placeholder={`Add ${activeZone.name} choice`}
                  className="rounded-lg border border-[var(--kv-border)] bg-[var(--kv-surface)] px-2.5 py-1.5 text-xs font-medium"
                />
                <input
                  type="text"
                  value={newStrategySpoken}
                  onChange={(e) => setNewStrategySpoken(e.target.value)}
                  placeholder="Spoken phrase (optional)"
                  className="rounded-lg border border-[var(--kv-border)] bg-[var(--kv-surface)] px-2.5 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-[var(--kv-brand)] text-white px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Choice
                </button>
              </form>
            )}
          </div>
        </section>

        {/* ── Calm Breathing Bubble + Instant Sensory Comforts ── */}
        <section className="rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-4 sm:p-5">
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-4 items-center">
            <div className="sm:col-span-2 flex flex-col items-center justify-center rounded-2xl bg-[var(--kv-brand-soft)] p-5 text-center">
              <div
                className={`w-28 h-28 rounded-full bg-[var(--kv-brand)]/20 border-4 border-[var(--kv-brand)] flex items-center justify-center ${
                  breathingActive ? "animate-calm-breathe" : ""
                }`}
              >
                <Wind className="w-10 h-10 text-[var(--kv-brand)]" />
              </div>
              <p className="mt-3 font-semibold text-sm text-[var(--kv-ink)]">
                {breathingActive ? breathPhase : "Calm Breathing Bubble"}
              </p>
              <button
                type="button"
                onClick={() => {
                  const next = !breathingActive;
                  setBreathingActive(next);
                  if (next) {
                    playEnvironmentalSynth("waves");
                  }
                }}
                className="mt-2.5 rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white px-4 py-2 text-sm font-semibold cursor-pointer"
              >
                {breathingActive ? "Pause Breathing" : "Start Breathing"}
              </button>
            </div>

            <div className="sm:col-span-3">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <h3 className="font-[family-name:var(--font-display)] text-lg font-semibold text-[var(--kv-ink)]">
                  What will help me feel calmer?
                </h3>
                {editMode && child.customConfigJson?.sensoryComforts && (
                  <button
                    type="button"
                    onClick={handleResetSensoryComforts}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--kv-brand)] hover:underline cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Restore defaults
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {sensoryComforts.map((item) => (
                  <div key={item.id} className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        speakText(item.spoken, speechOpts);
                        onLogEvent("zone", `Sensory request: ${item.label}`);
                      }}
                      className="w-full aac-tile flex items-center gap-2.5 rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] hover:border-[var(--kv-brand)] p-3 text-left text-sm font-semibold text-[var(--kv-ink)] cursor-pointer"
                    >
                      <AacSymbol
                        symbolKey={item.symbolKey || "leaf-calm"}
                        size={20}
                      />
                      <span className="leading-tight pr-5">{item.label}</span>
                    </button>
                    {editMode && (
                      <button
                        type="button"
                        onClick={() => handleDeleteSensoryComfort(item.id)}
                        aria-label={`Delete ${item.label}`}
                        className="absolute top-2 right-2 rounded-lg bg-red-50 border border-red-200 p-1 text-red-700 hover:bg-red-100 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {editMode && (
                <form
                  onSubmit={handleAddSensoryComfort}
                  className="mt-3 rounded-xl border-2 border-dashed border-[var(--kv-brand)]/50 bg-[var(--kv-bg)] p-3 flex flex-col gap-2"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      value={newComfortLabel}
                      onChange={(e) => setNewComfortLabel(e.target.value)}
                      placeholder="Comfort item (e.g. Weighted blanket, Chewelry)"
                      className="rounded-lg border border-[var(--kv-border)] bg-[var(--kv-surface)] px-2.5 py-1.5 text-xs font-medium"
                    />
                    <select
                      value={newComfortSymbol}
                      onChange={(e) => setNewComfortSymbol(e.target.value)}
                      className="rounded-lg border border-[var(--kv-border)] bg-[var(--kv-surface)] px-2.5 py-1.5 text-xs"
                    >
                      {SYMBOL_CATALOG.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newComfortSpoken}
                      onChange={(e) => setNewComfortSpoken(e.target.value)}
                      placeholder="Spoken sentence (optional)"
                      className="flex-1 rounded-lg border border-[var(--kv-border)] bg-[var(--kv-surface)] px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-lg bg-[var(--kv-brand)] text-white px-3 py-1.5 text-xs font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* ── Right Column: Interactive Body / Pain Map ── */}
      <section className="lg:col-span-5 rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-4 sm:p-5 flex flex-col">
        <div className="flex items-start justify-between gap-2 mb-3">
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--kv-ink)] flex items-center gap-2">
              <Activity className="w-5 h-5 text-[var(--kv-sos)]" />
              Where does it hurt?
            </h2>
            <p className="text-sm text-[var(--kv-ink-muted)]">
              Tap the body picture to show hidden pain or discomfort.
            </p>
          </div>
        </div>

        {/* Pain Intensity Toggle */}
        <div className="flex items-center gap-2 mb-3">
          <button
            type="button"
            onClick={() => setPainLevel("a little")}
            className={`flex-1 rounded-xl border-2 py-2 text-sm font-semibold cursor-pointer ${
              painLevel === "a little"
                ? "border-amber-500 bg-amber-50 text-amber-900"
                : "border-[var(--kv-border)] bg-[var(--kv-bg)] text-[var(--kv-ink-muted)]"
            }`}
          >
            Hurts a little
          </button>
          <button
            type="button"
            onClick={() => setPainLevel("a lot")}
            className={`flex-1 rounded-xl border-2 py-2 text-sm font-semibold cursor-pointer ${
              painLevel === "a lot"
                ? "border-[var(--kv-sos)] bg-[var(--kv-sos-soft)] text-[#7F1D1D]"
                : "border-[var(--kv-border)] bg-[var(--kv-bg)] text-[var(--kv-ink-muted)]"
            }`}
          >
            Hurts a lot
          </button>
        </div>

        {/* Interactive SVG Body Diagram */}
        <div className="flex-1 flex flex-col items-center justify-center rounded-2xl bg-[var(--kv-bg)] border border-[var(--kv-border)] p-3">
          <svg
            viewBox="0 0 220 300"
            className="w-full max-w-[240px] h-auto"
            role="img"
            aria-label="Interactive body pain map"
          >
            {/* Friendly calm body silhouette */}
            <circle cx="110" cy="38" r="24" fill="#DCEAE7" stroke="#1F6F78" strokeWidth="2.5" />
            <rect x="98" y="62" width="24" height="16" rx="6" fill="#DCEAE7" stroke="#1F6F78" strokeWidth="2" />
            <rect x="76" y="78" width="68" height="96" rx="22" fill="#DCEAE7" stroke="#1F6F78" strokeWidth="2.5" />
            {/* Arms */}
            <rect x="44" y="84" width="24" height="82" rx="12" fill="#DCEAE7" stroke="#1F6F78" strokeWidth="2.5" />
            <rect x="152" y="84" width="24" height="82" rx="12" fill="#DCEAE7" stroke="#1F6F78" strokeWidth="2.5" />
            {/* Legs */}
            <rect x="80" y="172" width="26" height="92" rx="12" fill="#DCEAE7" stroke="#1F6F78" strokeWidth="2.5" />
            <rect x="114" y="172" width="26" height="92" rx="12" fill="#DCEAE7" stroke="#1F6F78" strokeWidth="2.5" />
            {/* Feet */}
            <ellipse cx="92" cy="272" rx="18" ry="10" fill="#DCEAE7" stroke="#1F6F78" strokeWidth="2.5" />
            <ellipse cx="128" cy="272" rx="18" ry="10" fill="#DCEAE7" stroke="#1F6F78" strokeWidth="2.5" />

            {/* Tap Hotspots */}
            {BODY_PARTS.map((part) => {
              const isSelected = selectedPart === part.id;
              return (
                <g
                  key={part.id}
                  onClick={() => handleTapBodyPart(part)}
                  className="cursor-pointer"
                  role="button"
                  tabIndex={0}
                  aria-label={part.label}
                >
                  <circle
                    cx={part.x}
                    cy={part.y}
                    r={part.r}
                    fill={isSelected ? "rgba(200, 70, 48, 0.35)" : "rgba(31, 111, 120, 0.14)"}
                    stroke={isSelected ? "#C84630" : "#1F6F78"}
                    strokeWidth={isSelected ? "3" : "1.8"}
                    strokeDasharray={isSelected ? undefined : "3 3"}
                  />
                  <circle
                    cx={part.x}
                    cy={part.y}
                    r="5"
                    fill={isSelected ? "#C84630" : "#1F6F78"}
                  />
                </g>
              );
            })}
          </svg>

          {/* Accessible Quick-Tap Body Labels below diagram */}
          <div className="mt-3 w-full grid grid-cols-2 gap-2">
            {BODY_PARTS.slice(0, 8).map((part) => (
              <button
                key={part.id}
                type="button"
                onClick={() => handleTapBodyPart(part)}
                className={`rounded-xl border-2 px-3 py-2 text-xs sm:text-sm font-semibold text-left transition-colors cursor-pointer ${
                  selectedPart === part.id
                    ? "border-[var(--kv-sos)] bg-[var(--kv-sos-soft)] text-[#7F1D1D]"
                    : "border-[var(--kv-border)] bg-[var(--kv-surface)] text-[var(--kv-ink)] hover:border-[var(--kv-sos)]"
                }`}
              >
                {part.label}
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
