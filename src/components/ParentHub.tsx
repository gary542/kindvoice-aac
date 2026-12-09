"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Camera,
  Check,
  Eye,
  EyeOff,
  FileText,
  Mic,
  Plus,
  Printer,
  Sliders,
  Square,
  Trash2,
  UserPlus,
  Volume2,
  Activity,
  Grid,
  CalendarClock,
  BookHeart,
  Sparkles,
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
import { ParentDiaryEditor } from "@/components/ParentDiaryEditor";
import { ParentVoiceLab } from "@/components/ParentVoiceLab";
import { VOICE_PERSONAS } from "@/lib/voice-config";
import {
  BOARD_METADATA,
  FITZGERALD_STYLES,
  type PartOfSpeech,
} from "@/data/aac-defaults";
import { AacSymbol, SYMBOL_CATALOG } from "@/components/AacSymbol";
import { getAvailableVoices, speakText } from "@/lib/speech";

interface ParentHubProps {
  parentName: string;
  parentEmail: string;
  childrenList: ChildProfileRow[];
  activeChild: ChildProfileRow;
  tiles: AacTileRow[];
  schedules: VisualScheduleRow[];
  phonicsProgress: PhonicsProgressRow[];
  logs: CommunicationLogRow[];
  diaryEntries: DiaryEntryRow[];
  initialTab?: ParentTab;
  onClose: () => void;
  onSelectChild: (childId: string) => void;
  onRefresh: (childId?: string) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export type ParentTab =
  | "settings"
  | "voicelab"
  | "boards"
  | "diary"
  | "routine"
  | "passport"
  | "insights";

export function ParentHub({
  parentName,
  parentEmail,
  childrenList,
  activeChild,
  tiles,
  schedules,
  phonicsProgress,
  logs,
  diaryEntries,
  initialTab = "settings",
  onClose,
  onSelectChild,
  onRefresh,
  onSignOut,
}: ParentHubProps) {
  const [tab, setTab] = useState<ParentTab>(initialTab);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);

  // Child settings form state
  const [form, setForm] = useState({
    name: activeChild.name,
    age: String(activeChild.age),
    parentPin: activeChild.parentPin,
    voiceLocale: activeChild.voiceLocale as "en-GB" | "en-US",
    voiceName: activeChild.voiceName ?? "",
    voiceEngine: (activeChild.voiceEngine as "auto" | "neural" | "device") || "auto",
    voicePersona: activeChild.voicePersona || "warm-uk-gentle",
    voiceRate: activeChild.voiceRate,
    voicePitch: activeChild.voicePitch,
    gridCols: activeChild.gridCols,
    sensoryTheme: activeChild.sensoryTheme as "calm" | "high-contrast" | "dark-calm",
    fitzgeraldKey: activeChild.fitzgeraldKey,
    motorPlanningLock: activeChild.motorPlanningLock,
    reducedMotion: activeChild.reducedMotion,
    tapDelayMs: activeChild.tapDelayMs,
    scanningEnabled: activeChild.scanningEnabled,
    scanningSpeedMs: activeChild.scanningSpeedMs,
    phonicsPhase: activeChild.phonicsPhase,
    passportAbout: activeChild.passportAbout,
    passportTriggers: activeChild.passportTriggers,
    passportCalmers: activeChild.passportCalmers,
    passportEmergency: activeChild.passportEmergency,
  });

  // Add new child state
  const [newChildName, setNewChildName] = useState("");
  const [newChildAge, setNewChildAge] = useState("8");

  // Tile customiser state
  const [editBoard, setEditBoard] = useState("core");
  const [newTileLabel, setNewTileLabel] = useState("");
  const [newTileSpoken, setNewTileSpoken] = useState("");
  const [newTilePos, setNewTilePos] = useState<PartOfSpeech>("noun");
  const [newTileSymbol, setNewTileSymbol] = useState("sparkles");
  const [uploadedImagePath, setUploadedImagePath] = useState<string | null>(null);
  const [uploadedAudioPath, setUploadedAudioPath] = useState<string | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // First-Then quick editor
  const firstThen = schedules.find((s) => s.kind === "first-then");
  const [firstLabel, setFirstLabel] = useState(
    firstThen?.stepsJson[0]?.label ?? "Phonics & Reading"
  );
  const [firstSymbol, setFirstSymbol] = useState(
    firstThen?.stepsJson[0]?.symbolKey ?? "book"
  );
  const [thenLabel, setThenLabel] = useState(
    firstThen?.stepsJson[1]?.label ?? "Tablet Time"
  );
  const [thenSymbol, setThenSymbol] = useState(
    firstThen?.stepsJson[1]?.symbolKey ?? "tablet"
  );

  useEffect(() => {
    setForm({
      name: activeChild.name,
      age: String(activeChild.age),
      parentPin: activeChild.parentPin,
      voiceLocale: activeChild.voiceLocale as "en-GB" | "en-US",
      voiceName: activeChild.voiceName ?? "",
      voiceEngine: (activeChild.voiceEngine as "auto" | "neural" | "device") || "auto",
      voicePersona: activeChild.voicePersona || "warm-uk-gentle",
      voiceRate: activeChild.voiceRate,
      voicePitch: activeChild.voicePitch,
      gridCols: activeChild.gridCols,
      sensoryTheme: activeChild.sensoryTheme as "calm" | "high-contrast" | "dark-calm",
      fitzgeraldKey: activeChild.fitzgeraldKey,
      motorPlanningLock: activeChild.motorPlanningLock,
      reducedMotion: activeChild.reducedMotion,
      tapDelayMs: activeChild.tapDelayMs,
      scanningEnabled: activeChild.scanningEnabled,
      scanningSpeedMs: activeChild.scanningSpeedMs,
      phonicsPhase: activeChild.phonicsPhase,
      passportAbout: activeChild.passportAbout,
      passportTriggers: activeChild.passportTriggers,
      passportCalmers: activeChild.passportCalmers,
      passportEmergency: activeChild.passportEmergency,
    });
  }, [activeChild]);

  useEffect(() => {
    const loadVoices = () => setVoices(getAvailableVoices());
    loadVoices();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
  }, []);

  function flashStatus(msg: string) {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 3200);
  }

  async function saveChildSettings(e?: React.FormEvent) {
    e?.preventDefault();
    const age = Number(form.age);
    if (!Number.isInteger(age) || age < 1 || age > 25) {
      flashStatus("Please enter a whole-number age from 1 to 25.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/children/${activeChild.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          age,
          voiceName: form.voiceName || null,
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        flashStatus(data.error || "Could not save settings");
      } else {
        await onRefresh(activeChild.id);
        flashStatus("Saved changes for " + form.name);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleAddChild(e: React.FormEvent) {
    e.preventDefault();
    if (!newChildName.trim()) return;
    const age = Number(newChildAge);
    if (!Number.isInteger(age) || age < 1 || age > 25) {
      flashStatus("Please enter a whole-number age from 1 to 25.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/children", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newChildName.trim(),
          age,
          voiceLocale: "en-GB",
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setNewChildName("");
        await onRefresh(data.child.id);
        flashStatus(`Created profile for ${data.child.name}`);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingMedia(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("kind", "image");
      const res = await fetch("/api/media", { method: "POST", body: fd });
      const data = await res.json();
      if (res.ok && data.pathname) {
        setUploadedImagePath(data.pathname);
        flashStatus("Private family photo uploaded securely!");
      } else {
        flashStatus(data.error || "Photo upload failed");
      }
    } finally {
      setUploadingMedia(false);
    }
  }

  async function toggleVoiceRecording() {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        const file = new File([blob], "voice-clip.webm", { type: blob.type });
        setUploadingMedia(true);
        try {
          const fd = new FormData();
          fd.append("file", file);
          fd.append("kind", "audio");
          const res = await fetch("/api/media", { method: "POST", body: fd });
          const data = await res.json();
          if (res.ok && data.pathname) {
            setUploadedAudioPath(data.pathname);
            flashStatus("Custom voice clip saved securely!");
          } else {
            flashStatus(data.error || "Voice upload failed");
          }
        } finally {
          setUploadingMedia(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      flashStatus("Microphone access is needed to record a custom voice clip.");
    }
  }

  async function handleAddTile(e: React.FormEvent) {
    e.preventDefault();
    if (!newTileLabel.trim()) return;
    setSaving(true);
    try {
      const res = await fetch("/api/tiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          childId: activeChild.id,
          boardKey: editBoard,
          label: newTileLabel.trim(),
          spokenText: newTileSpoken.trim() || newTileLabel.trim(),
          partOfSpeech: newTilePos,
          symbolKey: newTileSymbol,
          imagePathname: uploadedImagePath,
          audioPathname: uploadedAudioPath,
        }),
      });
      if (res.ok) {
        setNewTileLabel("");
        setNewTileSpoken("");
        setUploadedImagePath(null);
        setUploadedAudioPath(null);
        await onRefresh(activeChild.id);
        flashStatus("Added new AAC tile!");
      }
    } finally {
      setSaving(false);
    }
  }

  async function toggleHideTile(tile: AacTileRow) {
    await fetch("/api/tiles", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: tile.id,
        childId: activeChild.id,
        isHidden: !tile.isHidden,
      }),
    });
    await onRefresh(activeChild.id);
  }

  async function deleteTile(tile: AacTileRow) {
    await fetch(
      `/api/tiles?id=${encodeURIComponent(tile.id)}&childId=${encodeURIComponent(
        activeChild.id
      )}`,
      { method: "DELETE" }
    );
    await onRefresh(activeChild.id);
    flashStatus(`Removed "${tile.label}"`);
  }

  async function saveFirstThen(e: React.FormEvent) {
    e.preventDefault();
    if (!firstThen) return;
    setSaving(true);
    try {
      const updatedSteps: ScheduleStep[] = [
        {
          id: "ft-first",
          label: firstLabel.trim() || "Work",
          symbolKey: firstSymbol,
          completed: false,
        },
        {
          id: "ft-then",
          label: thenLabel.trim() || "Reward",
          symbolKey: thenSymbol,
          completed: false,
        },
      ];
      const res = await fetch("/api/schedules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: firstThen.id,
          childId: activeChild.id,
          stepsJson: updatedSteps,
        }),
      });
      if (res.ok) {
        await onRefresh(activeChild.id);
        flashStatus("Updated First–Then board!");
      }
    } finally {
      setSaving(false);
    }
  }

  const boardTiles = tiles
    .filter((t) => t.boardKey === editBoard)
    .sort((a, b) => a.position - b.position);

  const corePrintTiles = tiles
    .filter((t) => t.boardKey === "core" && !t.isHidden)
    .sort((a, b) => a.position - b.position);

  const englishVoices = voices.filter((v) =>
    v.lang.toLowerCase().startsWith("en")
  );

  return (
    <div className="flex flex-col gap-5">
      {/* ── Parent Hub Header ── */}
      <div className="no-print rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white px-4 py-2.5 text-sm font-semibold cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Child Mode
          </button>
          <div>
            <h1 className="font-[family-name:var(--font-display)] text-xl sm:text-2xl font-bold text-[var(--kv-ink)]">
              Parent & Carer Hub
            </h1>
            <p className="text-xs sm:text-sm text-[var(--kv-ink-muted)]">
              Signed in as {parentName} ({parentEmail})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {childrenList.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelectChild(c.id)}
              className={`rounded-xl border-2 px-3.5 py-2 text-sm font-semibold cursor-pointer ${
                c.id === activeChild.id
                  ? "border-[var(--kv-brand)] bg-[var(--kv-brand-soft)] text-[var(--kv-ink)]"
                  : "border-[var(--kv-border)] bg-[var(--kv-bg)] text-[var(--kv-ink-muted)]"
              }`}
            >
              {c.name} ({c.age}y)
            </button>
          ))}
          <button
            type="button"
            onClick={onSignOut}
            className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] hover:bg-[#FDE2DF] hover:text-[#C84630] px-3.5 py-2 text-sm font-semibold text-[var(--kv-ink)] cursor-pointer"
          >
            Sign out
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="no-print rounded-xl border border-[#22C55E] bg-[#DCFCE7] text-[#14532D] px-4 py-2.5 text-sm font-semibold flex items-center gap-2">
          <Check className="w-4 h-4" />
          {statusMsg}
        </div>
      )}

      {/* ── Sub-Navigation ── */}
      <div className="no-print grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {[
          { id: "settings" as const, label: "Sensory & Voice", icon: Sliders },
          { id: "voicelab" as const, label: "Voice Lab (A/B)", icon: Sparkles },
          { id: "boards" as const, label: "Customise Tiles", icon: Grid },
          { id: "diary" as const, label: "Daily Diary", icon: BookHeart },
          { id: "routine" as const, label: "First–Then & Routine", icon: CalendarClock },
          { id: "passport" as const, label: "Passport & Print", icon: FileText },
          { id: "insights" as const, label: "SLT Insights", icon: Activity },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center justify-center gap-2 rounded-xl border-2 py-3 px-3 text-sm font-semibold cursor-pointer ${
                active
                  ? "border-[var(--kv-brand)] bg-[var(--kv-brand)] text-white"
                  : "border-[var(--kv-border)] bg-[var(--kv-surface)] text-[var(--kv-ink)] hover:border-[var(--kv-brand)]"
              }`}
            >
              <Icon className="w-4 h-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* ── TAB 1: SENSORY, VOICE & ACCESSIBILITY SETTINGS ── */}
      {tab === "settings" && (
        <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={saveChildSettings}
            className="lg:col-span-8 rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-5 flex flex-col gap-5"
          >
            <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--kv-ink)]">
              Customise for {activeChild.name}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Child’s Name
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-base"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Age
                <input
                  type="number"
                  required
                  step={1}
                  inputMode="numeric"
                  min={1}
                  max={25}
                  value={form.age}
                  onChange={(e) =>
                    setForm({ ...form, age: e.target.value })
                  }
                  className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-base"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Parent Lock PIN (4 digits)
                <input
                  type="text"
                  maxLength={4}
                  pattern="\d{4}"
                  value={form.parentPin}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      parentPin: e.target.value.replace(/\D/g, "").slice(0, 4),
                    })
                  }
                  className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-base tracking-widest"
                />
              </label>
            </div>

            {/* Sensory & Visual Layout */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-[var(--kv-border)]">
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Sensory Palette
                <select
                  value={form.sensoryTheme}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      sensoryTheme: e.target.value as "calm" | "high-contrast" | "dark-calm",
                    })
                  }
                  className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
                >
                  <option value="calm">Calm Daylight (Low-Arousal)</option>
                  <option value="high-contrast">High Contrast (Visual Support)</option>
                  <option value="dark-calm">Dark Calm (Evening / Low Light)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1 text-sm font-semibold">
                AAC Grid Density
                <select
                  value={form.gridCols}
                  onChange={(e) =>
                    setForm({ ...form, gridCols: Number(e.target.value) })
                  }
                  className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
                >
                  <option value={2}>2 columns (Extra large beginner tiles)</option>
                  <option value={3}>3 columns (Large calm tiles)</option>
                  <option value={4}>4 columns (Standard core grid)</option>
                  <option value={5}>5 columns (Expanded vocabulary)</option>
                  <option value={6}>6 columns (Dense robust grid)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1 text-sm font-semibold">
                Tap Dwell Guard (Anti-Double-Tap)
                <select
                  value={form.tapDelayMs}
                  onChange={(e) =>
                    setForm({ ...form, tapDelayMs: Number(e.target.value) })
                  }
                  className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
                >
                  <option value={0}>Instant (0 ms)</option>
                  <option value={250}>Gentle (250 ms — recommended)</option>
                  <option value={500}>Medium (500 ms)</option>
                  <option value={800}>Strong (800 ms for tremor/stimming)</option>
                </select>
              </label>
            </div>

            {/* Clinical AAC Toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                {
                  key: "fitzgeraldKey" as const,
                  title: "Fitzgerald Key Color Coding",
                  desc: "Color-code pronouns, verbs, feelings & nouns to support grammar.",
                },
                {
                  key: "motorPlanningLock" as const,
                  title: "Consistent Core Spots (LAMP-style)",
                  desc: "Keep core words pinned in the same spots for muscle memory.",
                },
                {
                  key: "reducedMotion" as const,
                  title: "Reduced Motion",
                  desc: "Disable breathing animations and transitions for motion sensitivity.",
                },
                {
                  key: "scanningEnabled" as const,
                  title: "Switch / Keyboard Auto-Scanning",
                  desc: "Automatically highlight tiles; press Space or Enter to select.",
                },
              ].map((toggle) => (
                <label
                  key={toggle.key}
                  className="flex items-start gap-3 rounded-xl border border-[var(--kv-border)] bg-[var(--kv-bg)] p-3 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={form[toggle.key]}
                    onChange={(e) =>
                      setForm({ ...form, [toggle.key]: e.target.checked })
                    }
                    className="mt-1 w-5 h-5 accent-[var(--kv-brand)]"
                  />
                  <div>
                    <p className="font-semibold text-sm text-[var(--kv-ink)]">
                      {toggle.title}
                    </p>
                    <p className="text-xs text-[var(--kv-ink-muted)]">
                      {toggle.desc}
                    </p>
                  </div>
                </label>
              ))}
            </div>

            {/* Voice & Accent Studio */}
            <div className="pt-3 border-t border-[var(--kv-border)] flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-base text-[var(--kv-ink)]">
                  Voice & Accent Settings
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    speakText(
                      `Hello! My name is ${form.name}, and this is my KindVoice board.`,
                      {
                        locale: form.voiceLocale,
                        voiceName: form.voiceName || null,
                        voiceEngine: form.voiceEngine,
                        voicePersona: form.voicePersona,
                        context: "diary",
                        rate: form.voiceRate,
                        pitch: form.voicePitch,
                      }
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--kv-brand-soft)] text-[var(--kv-brand-dark)] px-3.5 py-1.5 text-sm font-semibold cursor-pointer"
                >
                  <Volume2 className="w-4 h-4" />
                  Test Voice
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Voice Engine Mode
                  <select
                    value={form.voiceEngine}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        voiceEngine: e.target.value as "auto" | "neural" | "device",
                      })
                    }
                    className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
                  >
                    <option value="auto">Warm Natural Voice (Auto + Offline Fallback)</option>
                    <option value="neural">Prefer Cloud Neural Voice (Cached)</option>
                    <option value="device">Device Voice Only (100% Offline)</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Warm Voice Persona
                  <select
                    value={form.voicePersona}
                    onChange={(e) =>
                      setForm({ ...form, voicePersona: e.target.value })
                    }
                    className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
                  >
                    {VOICE_PERSONAS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Default Accent & Phonics
                  <select
                    value={form.voiceLocale}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        voiceLocale: e.target.value as "en-GB" | "en-US",
                      })
                    }
                    className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
                  >
                    <option value="en-GB">UK English (en-GB)</option>
                    <option value="en-US">US English (en-US)</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Device Voice Override (Optional)
                  <select
                    value={form.voiceName}
                    onChange={(e) =>
                      setForm({ ...form, voiceName: e.target.value })
                    }
                    className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
                  >
                    <option value="">Auto-pick warmest {form.voiceLocale} voice</option>
                    {englishVoices.map((v) => (
                      <option key={v.name} value={v.name}>
                        {v.name} ({v.lang})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Speaking Speed: {form.voiceRate.toFixed(2)}×
                  <input
                    type="range"
                    min={0.6}
                    max={1.3}
                    step={0.05}
                    value={form.voiceRate}
                    onChange={(e) =>
                      setForm({ ...form, voiceRate: Number(e.target.value) })
                    }
                    className="accent-[var(--kv-brand)]"
                  />
                </label>

                <label className="flex flex-col gap-1 text-sm font-semibold">
                  Voice Pitch: {form.voicePitch.toFixed(2)}
                  <input
                    type="range"
                    min={0.75}
                    max={1.35}
                    step={0.05}
                    value={form.voicePitch}
                    onChange={(e) =>
                      setForm({ ...form, voicePitch: Number(e.target.value) })
                    }
                    className="accent-[var(--kv-brand)]"
                  />
                </label>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white px-6 py-3 font-semibold cursor-pointer disabled:opacity-50"
              >
                {saving ? "Saving…" : "Save Changes"}
              </button>
            </div>
          </form>

          {/* Add Another Child Profile Card */}
          <form
            onSubmit={handleAddChild}
            className="lg:col-span-4 rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-5 flex flex-col gap-4 self-start"
          >
            <div className="flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-[var(--kv-brand)]" />
              <h3 className="font-[family-name:var(--font-display)] text-lg font-semibold text-[var(--kv-ink)]">
                Add Another Child Profile
              </h3>
            </div>
            <p className="text-sm text-[var(--kv-ink-muted)]">
              Great for families with siblings or teachers/carers supporting multiple children — each child gets their own saved AAC boards, schedules, and phonics progress.
            </p>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Child’s Name
              <input
                value={newChildName}
                onChange={(e) => setNewChildName(e.target.value)}
                placeholder="e.g. Noah"
                className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Age
              <input
                type="number"
                required
                step={1}
                inputMode="numeric"
                min={1}
                max={25}
                value={newChildAge}
                onChange={(e) => setNewChildAge(e.target.value)}
                className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
              />
            </label>
            <button
              type="submit"
              disabled={saving || !newChildName.trim()}
              className="rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] disabled:opacity-40 text-white py-2.5 font-semibold text-sm cursor-pointer"
            >
              Create Child Profile
            </button>
          </form>
        </div>
      )}

      {/* ── TAB 1B: BLIND A/B VOICE EVALUATION LAB ── */}
      {tab === "voicelab" && (
        <ParentVoiceLab
          activeChild={activeChild}
          onPromotePersona={async (personaId) => {
            const res = await fetch(`/api/children/${activeChild.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                voicePersona: personaId,
                voiceName: null,
              }),
            });
            if (res.ok) {
              await onRefresh(activeChild.id);
              flashStatus(`Promoted new warm voice for ${activeChild.name}!`);
            }
          }}
          onFlashStatus={flashStatus}
        />
      )}

      {/* ── TAB 2: CUSTOMISE AAC BOARDS (Private Photo Upload + Voice Clip Recorder!) ── */}
      {tab === "boards" && (
        <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Add Custom Tile Form */}
          <form
            onSubmit={handleAddTile}
            className="lg:col-span-5 rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-5 flex flex-col gap-3.5 self-start"
          >
            <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--kv-ink)] flex items-center gap-2">
              <Plus className="w-5 h-5 text-[var(--kv-brand)]" />
              Add Custom Picture Tile
            </h2>
            <p className="text-xs text-[var(--kv-ink-muted)]">
              Add your child’s favourite snacks, beloved toys, family photos, or teacher’s name. Uploaded photos and voice clips are stored privately in encrypted cloud storage.
            </p>

            <label className="flex flex-col gap-1 text-sm font-semibold">
              Board Folder
              <select
                value={editBoard}
                onChange={(e) => setEditBoard(e.target.value)}
                className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
              >
                {BOARD_METADATA.map((b) => (
                  <option key={b.key} value={b.key}>
                    {b.title}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-sm font-semibold">
              Button Label (short)
              <input
                value={newTileLabel}
                onChange={(e) => setNewTileLabel(e.target.value)}
                placeholder="e.g. Lego, Nana, Sensory Tent"
                required
                className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
              />
            </label>

            <label className="flex flex-col gap-1 text-sm font-semibold">
              Spoken Phrase (optional)
              <input
                value={newTileSpoken}
                onChange={(e) => setNewTileSpoken(e.target.value)}
                placeholder="Defaults to label — or e.g. I want to play with Lego"
                className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Fitzgerald Color
                <select
                  value={newTilePos}
                  onChange={(e) => setNewTilePos(e.target.value as PartOfSpeech)}
                  className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
                >
                  {(Object.keys(FITZGERALD_STYLES) as PartOfSpeech[])
                    .filter((k) => k !== "folder")
                    .map((k) => (
                      <option key={k} value={k}>
                        {FITZGERALD_STYLES[k].name}
                      </option>
                    ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-sm font-semibold">
                AAC Symbol
                <select
                  value={newTileSymbol}
                  onChange={(e) => setNewTileSymbol(e.target.value)}
                  className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
                >
                  {SYMBOL_CATALOG.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Private Photo Upload & Custom Voice Recorder */}
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <label className="flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[var(--kv-brand)] bg-[var(--kv-brand-soft)]/50 px-3 py-2.5 text-xs font-semibold text-[var(--kv-brand-dark)] cursor-pointer hover:bg-[var(--kv-brand-soft)]">
                <Camera className="w-4 h-4 shrink-0" />
                <span>
                  {uploadingMedia
                    ? "Uploading…"
                    : uploadedImagePath
                    ? "Photo Ready ✓"
                    : "Upload Photo"}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={toggleVoiceRecording}
                className={`flex items-center justify-center gap-2 rounded-xl border-2 px-3 py-2.5 text-xs font-semibold cursor-pointer ${
                  isRecording
                    ? "border-[var(--kv-sos)] bg-[var(--kv-sos)] text-white"
                    : uploadedAudioPath
                    ? "border-[#22C55E] bg-[#DCFCE7] text-[#14532D]"
                    : "border-[var(--kv-border)] bg-[var(--kv-bg)] text-[var(--kv-ink)]"
                }`}
              >
                {isRecording ? (
                  <>
                    <Square className="w-4 h-4" /> Stop Recording
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4" />{" "}
                    {uploadedAudioPath ? "Voice Saved ✓" : "Record Voice"}
                  </>
                )}
              </button>
            </div>

            <button
              type="submit"
              disabled={saving || uploadingMedia || !newTileLabel.trim()}
              className="mt-1 rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] disabled:opacity-40 text-white py-3 font-semibold text-sm cursor-pointer"
            >
              Add Tile to Board
            </button>
          </form>

          {/* Existing Board Tiles (Progressive Disclosure Hide/Show & Delete) */}
          <div className="lg:col-span-7 rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--kv-ink)]">
                  Manage Tiles ({BOARD_METADATA.find((b) => b.key === editBoard)?.title})
                </h2>
                <p className="text-xs text-[var(--kv-ink-muted)]">
                  Use the eye icon for Progressive Disclosure — hide words your child isn’t using yet and reveal them as their vocabulary grows.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[540px] overflow-y-auto pr-1">
              {boardTiles.map((tile) => (
                <div
                  key={tile.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border-2 p-3 ${
                    tile.isHidden
                      ? "border-dashed border-[var(--kv-border)] bg-[var(--kv-bg)] opacity-55"
                      : "border-[var(--kv-border)] bg-[var(--kv-bg)]"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <AacSymbol
                      symbolKey={tile.symbolKey}
                      imagePathname={tile.imagePathname}
                      size={28}
                    />
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-[var(--kv-ink)] truncate">
                        {tile.label}
                      </p>
                      <p className="text-xs text-[var(--kv-ink-muted)] truncate">
                        “{tile.spokenText}”
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleHideTile(tile)}
                      title={tile.isHidden ? "Show tile" : "Hide tile"}
                      className="rounded-lg border border-[var(--kv-border)] bg-[var(--kv-surface)] p-2 text-[var(--kv-ink)] hover:border-[var(--kv-brand)] cursor-pointer"
                    >
                      {tile.isHidden ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteTile(tile)}
                      title="Delete tile"
                      className="rounded-lg border border-[var(--kv-border)] bg-[var(--kv-surface)] p-2 text-[var(--kv-sos)] hover:bg-[var(--kv-sos-soft)] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── TAB 2B: DAILY & WEEKEND PHOTO DIARY EDITOR ── */}
      {tab === "diary" && (
        <ParentDiaryEditor
          activeChild={activeChild}
          entries={diaryEntries}
          onRefresh={onRefresh}
          onFlashStatus={flashStatus}
        />
      )}

      {/* ── TAB 3: FIRST–THEN QUICK EDITOR ── */}
      {tab === "routine" && (
        <form
          onSubmit={saveFirstThen}
          className="no-print rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-5 max-w-2xl flex flex-col gap-4"
        >
          <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--kv-ink)]">
            Update First – Then Board
          </h2>
          <p className="text-sm text-[var(--kv-ink-muted)]">
            Quickly set what is happening now and the motivating reward right after to ease tricky transitions.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl bg-[#FEF6D8] border-2 border-[#D99B16] p-4 flex flex-col gap-3">
              <span className="text-xs font-bold uppercase text-[#3B2B04]">
                1. FIRST (Now)
              </span>
              <input
                value={firstLabel}
                onChange={(e) => setFirstLabel(e.target.value)}
                className="rounded-xl border border-[#D99B16] bg-white px-3 py-2 text-sm text-[#16242B]"
              />
              <select
                value={firstSymbol}
                onChange={(e) => setFirstSymbol(e.target.value)}
                className="rounded-xl border border-[#D99B16] bg-white px-3 py-2 text-sm text-[#16242B]"
              >
                {SYMBOL_CATALOG.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="rounded-xl bg-[#E0EFFE] border-2 border-[#3B82F6] p-4 flex flex-col gap-3">
              <span className="text-xs font-bold uppercase text-[#0F2952]">
                2. THEN (Reward / Next)
              </span>
              <input
                value={thenLabel}
                onChange={(e) => setThenLabel(e.target.value)}
                className="rounded-xl border border-[#3B82F6] bg-white px-3 py-2 text-sm text-[#16242B]"
              />
              <select
                value={thenSymbol}
                onChange={(e) => setThenSymbol(e.target.value)}
                className="rounded-xl border border-[#3B82F6] bg-white px-3 py-2 text-sm text-[#16242B]"
              >
                {SYMBOL_CATALOG.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="self-start rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white px-6 py-2.5 font-semibold text-sm cursor-pointer"
          >
            Save First–Then Board
          </button>
        </form>
      )}

      {/* ── TAB 4: COMMUNICATION PASSPORT & PRINTABLE LAMINATED BOARD ── */}
      {tab === "passport" && (
        <div className="flex flex-col gap-5">
          <form
            onSubmit={saveChildSettings}
            className="no-print rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-5 flex flex-col gap-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--kv-ink)]">
                  “All About Me” Communication Passport & Low-Tech Printout
                </h2>
                <p className="text-sm text-[var(--kv-ink-muted)]">
                  Print for school teachers, respite carers, hospital staff, or laminate as a waterproof bath/swimming core board!
                </p>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white px-5 py-2.5 font-semibold text-sm cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                Print Passport & Core Board
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1 text-sm font-semibold">
                How I Communicate Best
                <textarea
                  rows={3}
                  value={form.passportAbout}
                  onChange={(e) =>
                    setForm({ ...form, passportAbout: e.target.value })
                  }
                  className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] p-3 text-sm font-normal"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                What Can Cause Me Distress
                <textarea
                  rows={3}
                  value={form.passportTriggers}
                  onChange={(e) =>
                    setForm({ ...form, passportTriggers: e.target.value })
                  }
                  className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] p-3 text-sm font-normal"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                What Helps Me Calm Down
                <textarea
                  rows={3}
                  value={form.passportCalmers}
                  onChange={(e) =>
                    setForm({ ...form, passportCalmers: e.target.value })
                  }
                  className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] p-3 text-sm font-normal"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Medical / School / Carer Notes
                <textarea
                  rows={3}
                  value={form.passportEmergency}
                  onChange={(e) =>
                    setForm({ ...form, passportEmergency: e.target.value })
                  }
                  placeholder="Allergies, safe foods, emergency contact…"
                  className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] p-3 text-sm font-normal"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="self-start rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white px-5 py-2.5 font-semibold text-sm cursor-pointer"
            >
              Save Passport Notes
            </button>
          </form>

          {/* Printable Sheet Preview (Always visible & crisp in @media print) */}
          <div className="rounded-2xl border-2 border-[var(--kv-border)] bg-white text-[#16242B] p-6">
            <div className="border-b-2 border-[#1F6F78] pb-3 mb-4 flex items-center justify-between">
              <div>
                <h3 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#1F6F78]">
                  Communication Passport: {form.name} (Age {form.age})
                </h3>
                <p className="text-xs text-[#4C626C]">
                  Created with KindVoice AAC • Please read before supporting me
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div className="rounded-xl border border-[#D4E0DC] p-3.5">
                <h4 className="font-bold text-[#1F6F78] mb-1">How I Communicate Best</h4>
                <p>{form.passportAbout || "—"}</p>
              </div>
              <div className="rounded-xl border border-[#D4E0DC] p-3.5">
                <h4 className="font-bold text-[#C84630] mb-1">What Causes Me Distress</h4>
                <p>{form.passportTriggers || "—"}</p>
              </div>
              <div className="rounded-xl border border-[#D4E0DC] p-3.5">
                <h4 className="font-bold text-[#257A4B] mb-1">What Helps Me Feel Calm</h4>
                <p>{form.passportCalmers || "—"}</p>
              </div>
              <div className="rounded-xl border border-[#D4E0DC] p-3.5">
                <h4 className="font-bold text-[#16242B] mb-1">Important School / Carer Notes</h4>
                <p>{form.passportEmergency || "—"}</p>
              </div>
            </div>

            {/* Printable Low-Tech Core Board (Page 2 when printed!) */}
            <div className="print-break-before mt-6 pt-5 border-t-2 border-dashed border-[#D4E0DC]">
              <h4 className="font-[family-name:var(--font-display)] text-xl font-bold text-[#16242B] mb-3">
                {form.name}’s Printable Low-Tech Core Board (Laminate Ready)
              </h4>
              <div className="grid grid-cols-4 gap-2.5">
                {corePrintTiles.slice(0, 20).map((t) => {
                  const pos =
                    (t.partOfSpeech as PartOfSpeech) in FITZGERALD_STYLES
                      ? (t.partOfSpeech as PartOfSpeech)
                      : "noun";
                  const style = FITZGERALD_STYLES[pos].calm;
                  return (
                    <div
                      key={t.id}
                      style={{
                        backgroundColor: style.bg,
                        borderColor: style.border,
                        color: style.text,
                      }}
                      className="rounded-xl border-2 p-3 flex flex-col items-center justify-center gap-1.5 text-center"
                    >
                      <AacSymbol
                        symbolKey={t.symbolKey}
                        imagePathname={t.imagePathname}
                        size={28}
                      />
                      <span className="font-bold text-sm">{t.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── TAB 5: SLT & PARENT INSIGHTS LOG ── */}
      {tab === "insights" && (
        <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-5 flex flex-col gap-4">
            <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--kv-ink)]">
              Progress Summary for Teachers & SLTs
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-[var(--kv-bg)] border border-[var(--kv-border)] p-4">
                <p className="text-xs font-semibold text-[var(--kv-ink-muted)]">
                  Recent Communications
                </p>
                <p className="font-[family-name:var(--font-display)] text-3xl font-bold text-[var(--kv-brand)] mt-1">
                  {logs.length}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--kv-bg)] border border-[var(--kv-border)] p-4">
                <p className="text-xs font-semibold text-[var(--kv-ink-muted)]">
                  Phonics Sounds Mastered
                </p>
                <p className="font-[family-name:var(--font-display)] text-3xl font-bold text-[#257A4B] mt-1">
                  {phonicsProgress.filter((p) => p.mastered).length}
                </p>
              </div>
              <div className="rounded-xl bg-[var(--kv-bg)] border border-[var(--kv-border)] p-4">
                <p className="text-xs font-semibold text-[var(--kv-ink-muted)]">
                  Calm & Pain Check-Ins
                </p>
                <p className="font-[family-name:var(--font-display)] text-3xl font-bold text-[#D97706] mt-1">
                  {
                    logs.filter(
                      (l) =>
                        l.eventType === "zone" ||
                        l.eventType === "pain" ||
                        l.eventType === "sos"
                    ).length
                  }
                </p>
              </div>
              <div className="rounded-xl bg-[var(--kv-bg)] border border-[var(--kv-border)] p-4">
                <p className="text-xs font-semibold text-[var(--kv-ink-muted)]">
                  Active AAC Tiles
                </p>
                <p className="font-[family-name:var(--font-display)] text-3xl font-bold text-[var(--kv-ink)] mt-1">
                  {tiles.filter((t) => !t.isHidden).length}
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-5">
            <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--kv-ink)] mb-3">
              Recent Activity & Trigger Log
            </h2>
            {logs.length === 0 ? (
              <p className="text-sm text-[var(--kv-ink-muted)]">
                No logged events yet. As {activeChild.name} builds sentences, taps Zones of Regulation, reports pain, or practises phonics, entries appear here automatically.
              </p>
            ) : (
              <ul className="flex flex-col gap-2 max-h-[420px] overflow-y-auto pr-1">
                {logs.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--kv-border)] bg-[var(--kv-bg)] px-3.5 py-2.5 text-sm"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="rounded-lg bg-[var(--kv-brand-soft)] text-[var(--kv-brand-dark)] px-2 py-0.5 text-xs font-bold uppercase shrink-0">
                        {entry.eventType}
                      </span>
                      <span className="font-medium text-[var(--kv-ink)] truncate">
                        {entry.summary}
                      </span>
                    </div>
                    <span className="text-xs text-[var(--kv-ink-muted)] shrink-0">
                      {new Date(entry.createdAt).toLocaleString("en-GB", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
