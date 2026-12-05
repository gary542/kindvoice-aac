"use client";

import React, { useRef, useState } from "react";
import {
  Camera,
  Check,
  Mic,
  Pencil,
  Plus,
  Square,
  Star,
  Trash2,
  X,
} from "lucide-react";
import type { ChildProfileRow, DiaryEntryRow } from "@/db/schema";
import { AacSymbol, SYMBOL_CATALOG } from "@/components/AacSymbol";
import { DIARY_CATEGORIES, DIARY_FEELINGS } from "@/components/DailyDiary";

interface ParentDiaryEditorProps {
  activeChild: ChildProfileRow;
  entries: DiaryEntryRow[];
  onRefresh: (childId?: string) => Promise<void>;
  onFlashStatus: (msg: string) => void;
}

export function ParentDiaryEditor({
  activeChild,
  entries,
  onRefresh,
  onFlashStatus,
}: ParentDiaryEditorProps) {
  const todayIso = new Date().toISOString().slice(0, 10);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [entryDate, setEntryDate] = useState(todayIso);
  const [title, setTitle] = useState("");
  const [storyText, setStoryText] = useState("");
  const [category, setCategory] = useState<
    "weekend" | "outing" | "home" | "school" | "milestone"
  >("weekend");
  const [feeling, setFeeling] = useState<
    "happy" | "excited" | "calm" | "proud" | "tired" | "tricky"
  >("happy");
  const [symbolKey, setSymbolKey] = useState("swing");
  const [photoPathname, setPhotoPathname] = useState<string | null>(null);
  const [audioPathname, setAudioPathname] = useState<string | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  function resetForm() {
    setEditingId(null);
    setEntryDate(todayIso);
    setTitle("");
    setStoryText("");
    setCategory("weekend");
    setFeeling("happy");
    setSymbolKey("swing");
    setPhotoPathname(null);
    setAudioPathname(null);
  }

  function startEditing(entry: DiaryEntryRow) {
    setEditingId(entry.id);
    setEntryDate(entry.entryDate);
    setTitle(entry.title);
    setStoryText(entry.storyText);
    setCategory(
      (entry.category as "weekend" | "outing" | "home" | "school" | "milestone") ||
        "weekend"
    );
    setFeeling(
      (entry.feeling as "happy" | "excited" | "calm" | "proud" | "tired" | "tricky") ||
        "happy"
    );
    setSymbolKey(entry.symbolKey);
    setPhotoPathname(entry.photoPathname ?? null);
    setAudioPathname(entry.audioPathname ?? null);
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
        setPhotoPathname(data.pathname);
        onFlashStatus("Weekend photo uploaded privately!");
      } else {
        onFlashStatus(data.error || "Could not upload photo (max 4 MB).");
      }
    } finally {
      setUploadingMedia(false);
      e.target.value = "";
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
        const file = new File([blob], "diary-voice.webm", { type: blob.type });
        setUploadingMedia(true);
        try {
          const fd = new FormData();
          fd.append("file", file);
          fd.append("kind", "audio");
          const res = await fetch("/api/media", { method: "POST", body: fd });
          const data = await res.json();
          if (res.ok && data.pathname) {
            setAudioPathname(data.pathname);
            onFlashStatus("Voice narration saved privately!");
          } else {
            onFlashStatus(data.error || "Could not save voice narration.");
          }
        } finally {
          setUploadingMedia(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      onFlashStatus("Microphone permission is needed to record a story narration.");
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !storyText.trim()) return;
    setSaving(true);
    try {
      const method = editingId ? "PATCH" : "POST";
      const payload = editingId
        ? {
            id: editingId,
            childId: activeChild.id,
            entryDate,
            title: title.trim(),
            storyText: storyText.trim(),
            photoPathname,
            audioPathname,
            symbolKey,
            feeling,
            category,
          }
        : {
            childId: activeChild.id,
            entryDate,
            title: title.trim(),
            storyText: storyText.trim(),
            photoPathname,
            audioPathname,
            symbolKey,
            feeling,
            category,
          };

      const res = await fetch("/api/diary", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        await onRefresh(activeChild.id);
        onFlashStatus(
          editingId
            ? `Updated "${title.trim()}" in ${activeChild.name}'s diary!`
            : `Added "${title.trim()}" to ${activeChild.name}'s diary!`
        );
        resetForm();
      } else {
        const err = await res.json();
        onFlashStatus(err.error || "Could not save diary entry.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(entry: DiaryEntryRow) {
    await fetch(
      `/api/diary?id=${encodeURIComponent(entry.id)}&childId=${encodeURIComponent(
        activeChild.id
      )}`,
      { method: "DELETE" }
    );
    if (editingId === entry.id) resetForm();
    await onRefresh(activeChild.id);
    onFlashStatus(`Deleted "${entry.title}"`);
  }

  return (
    <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* ── Create / Edit Weekend & Daily Memory Form ── */}
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-6 rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-5 flex flex-col gap-3.5 self-start"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--kv-ink)] flex items-center gap-2">
            <Plus className="w-5 h-5 text-[var(--kv-brand)]" />
            {editingId ? "Edit Diary Memory" : "Add Weekend / Daily Activity"}
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--kv-border)] px-2.5 py-1 text-xs font-semibold text-[var(--kv-ink-muted)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" /> Cancel edit
            </button>
          )}
        </div>
        <p className="text-xs text-[var(--kv-ink-muted)]">
          Upload a weekend photo and write a short story in simple, warm language. {activeChild.name} can tap the photo to hear it read aloud and share it with teachers on Monday!
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Date
            <input
              type="date"
              required
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
              className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Category
            <select
              value={category}
              onChange={(e) =>
                setCategory(
                  e.target.value as
                    | "weekend"
                    | "outing"
                    | "home"
                    | "school"
                    | "milestone"
                )
              }
              className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
            >
              {Object.entries(DIARY_CATEGORIES).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="flex flex-col gap-1 text-sm font-semibold">
          Activity Title
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            placeholder="e.g. Saturday at the Park, Baking with Grandma, Soft Play"
            className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm font-semibold">
          What We Did (Read Aloud Story)
          <textarea
            rows={4}
            required
            value={storyText}
            onChange={(e) => setStoryText(e.target.value)}
            placeholder="e.g. On Saturday morning we went to the park with Dad. I went really high on the swings and ate a banana snack!"
            className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] p-3 text-sm font-normal"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            How {activeChild.name} Felt
            <select
              value={feeling}
              onChange={(e) =>
                setFeeling(
                  e.target.value as
                    | "happy"
                    | "excited"
                    | "calm"
                    | "proud"
                    | "tired"
                    | "tricky"
                )
              }
              className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3 py-2 text-sm"
            >
              {Object.entries(DIARY_FEELINGS).map(([k, f]) => (
                <option key={k} value={k}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-sm font-semibold">
            Picture Symbol (if no photo)
            <select
              value={symbolKey}
              onChange={(e) => setSymbolKey(e.target.value)}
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

        {/* Private Photo Preview + Upload & Voice Narration */}
        {photoPathname && (
          <div className="relative rounded-2xl overflow-hidden border-2 border-[var(--kv-brand)] bg-[var(--kv-bg)]">
            <img
              src={`/api/media?pathname=${encodeURIComponent(photoPathname)}`}
              alt="Uploaded weekend preview"
              className="w-full h-44 object-cover"
            />
            <button
              type="button"
              onClick={() => setPhotoPathname(null)}
              className="absolute top-2 right-2 rounded-full bg-black/70 text-white p-1.5 cursor-pointer"
              aria-label="Remove uploaded photo"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <label className="flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[var(--kv-brand)] bg-[var(--kv-brand-soft)]/50 px-3 py-3 text-xs font-semibold text-[var(--kv-brand-dark)] cursor-pointer hover:bg-[var(--kv-brand-soft)]">
            <Camera className="w-4 h-4 shrink-0" />
            <span>
              {uploadingMedia
                ? "Uploading…"
                : photoPathname
                ? "Change Photo ✓"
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
            className={`flex items-center justify-center gap-2 rounded-xl border-2 px-3 py-3 text-xs font-semibold cursor-pointer ${
              isRecording
                ? "border-[var(--kv-sos)] bg-[var(--kv-sos)] text-white"
                : audioPathname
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
                {audioPathname ? "Voice Clip Saved ✓" : "Record Voice (Optional)"}
              </>
            )}
          </button>
        </div>

        <button
          type="submit"
          disabled={saving || uploadingMedia || !title.trim() || !storyText.trim()}
          className="mt-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] disabled:opacity-40 text-white py-3 font-semibold text-sm cursor-pointer"
        >
          <Check className="w-4 h-4" />
          {saving
            ? "Saving Memory…"
            : editingId
            ? "Save Diary Changes"
            : "Save to Child’s Diary"}
        </button>
      </form>

      {/* ── Existing Saved Diary Entries ── */}
      <div className="lg:col-span-6 rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-5">
        <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--kv-ink)] mb-1">
          Saved Diary Memories ({entries.length})
        </h2>
        <p className="text-xs text-[var(--kv-ink-muted)] mb-4">
          Edit text, swap photos, or remove old entries anytime. Photos stay strictly private to your family login.
        </p>

        {entries.length === 0 ? (
          <p className="text-sm text-[var(--kv-ink-muted)] py-6 text-center">
            No entries yet — add your first weekend activity on the left!
          </p>
        ) : (
          <div className="flex flex-col gap-3 max-h-[580px] overflow-y-auto pr-1">
            {entries.map((entry) => (
              <div
                key={entry.id}
                className="flex items-start gap-3 rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] p-3"
              >
                <div className="w-16 h-16 rounded-xl overflow-hidden bg-[var(--kv-brand-soft)] flex items-center justify-center shrink-0">
                  {entry.photoPathname ? (
                    <img
                      src={`/api/media?pathname=${encodeURIComponent(
                        entry.photoPathname
                      )}`}
                      alt={entry.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <AacSymbol symbolKey={entry.symbolKey} size={28} />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs text-[var(--kv-ink-muted)] font-semibold">
                    <span>{entry.entryDate}</span>
                    <span>•</span>
                    <span>{DIARY_CATEGORIES[entry.category] ?? "Diary"}</span>
                    {entry.isFavorite && (
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                    )}
                  </div>
                  <p className="font-bold text-sm text-[var(--kv-ink)] truncate">
                    {entry.title}
                  </p>
                  <p className="text-xs text-[var(--kv-ink-muted)] line-clamp-2 mt-0.5">
                    {entry.storyText}
                  </p>
                </div>

                <div className="flex flex-col gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEditing(entry)}
                    title="Edit memory"
                    className="rounded-lg border border-[var(--kv-border)] bg-[var(--kv-surface)] p-2 text-[var(--kv-ink)] hover:border-[var(--kv-brand)] cursor-pointer"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(entry)}
                    title="Delete memory"
                    className="rounded-lg border border-[var(--kv-border)] bg-[var(--kv-surface)] p-2 text-[var(--kv-sos)] hover:bg-[var(--kv-sos-soft)] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
