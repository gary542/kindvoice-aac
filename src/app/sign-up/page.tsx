"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, MessageSquareHeart } from "lucide-react";
import { authClient } from "@/lib/auth-client";

export default function SignUpPage() {
  const router = useRouter();
  const [parentName, setParentName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [childName, setChildName] = useState("");
  const [childAge, setChildAge] = useState("8");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const age = Number(childAge);
    if (!Number.isInteger(age) || age < 1 || age > 25) {
      setError("Please enter a whole-number age from 1 to 25.");
      return;
    }
    setLoading(true);
    try {
      const { error: authError } = await authClient.signUp.email({
        email: email.trim(),
        password,
        name: parentName.trim() || "Parent",
      });

      if (authError) {
        setError(authError.message || "Could not create account.");
        setLoading(false);
        return;
      }

      // Immediately seed the personalised child profile if the parent gave their child's name
      if (childName.trim()) {
        await fetch("/api/children", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: childName.trim(),
            age,
            voiceLocale: "en-GB",
            gridCols: 4,
            phonicsPhase: 2,
          }),
        });
      }

      router.push("/app");
      router.refresh();
    } catch {
      setError("Could not create your account right now. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--kv-ink-muted)] hover:text-[var(--kv-ink)] mb-6"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to KindVoice
        </Link>

        <div className="rounded-3xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] p-7 shadow-sm">
          <div className="flex items-center gap-2.5 mb-2">
            <div className="w-10 h-10 rounded-xl bg-[var(--kv-brand)] text-white flex items-center justify-center">
              <MessageSquareHeart className="w-5 h-5" />
            </div>
            <span className="font-[family-name:var(--font-display)] text-2xl font-bold text-[var(--kv-ink)]">
              KindVoice
            </span>
          </div>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[var(--kv-ink)] mt-3">
            Create Your Free Family Account
          </h1>
          <p className="text-sm text-[var(--kv-ink-muted)] mt-1">
            Save custom AAC boards, family photos, visual routines, and phonics progress across every tablet or phone.
          </p>

          <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-3.5">
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Your name (Parent / Carer)
              <input
                type="text"
                required
                value={parentName}
                onChange={(e) => setParentName(e.target.value)}
                placeholder="e.g. Sarah"
                className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3.5 py-2.5 text-base font-normal focus:border-[var(--kv-brand)] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1 text-sm font-semibold">
              Email address
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="sarah@example.co.uk"
                className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3.5 py-2.5 text-base font-normal focus:border-[var(--kv-brand)] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1 text-sm font-semibold">
              Password (at least 6 characters)
              <input
                type="password"
                required
                minLength={6}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create a password"
                className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3.5 py-2.5 text-base font-normal focus:border-[var(--kv-brand)] focus:outline-none"
              />
            </label>

            <div className="pt-2 border-t border-[var(--kv-border)] grid grid-cols-3 gap-3">
              <label className="col-span-2 flex flex-col gap-1 text-sm font-semibold">
                Child’s first name
                <input
                  type="text"
                  required
                  value={childName}
                  onChange={(e) => setChildName(e.target.value)}
                  placeholder="e.g. Leo"
                  className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3.5 py-2.5 text-base font-normal focus:border-[var(--kv-brand)] focus:outline-none"
                />
              </label>
              <label className="col-span-1 flex flex-col gap-1 text-sm font-semibold">
                Age
                <input
                  type="number"
                  required
                  step={1}
                  inputMode="numeric"
                  min={1}
                  max={25}
                  value={childAge}
                  onChange={(e) => setChildAge(e.target.value)}
                  className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3.5 py-2.5 text-base font-normal focus:border-[var(--kv-brand)] focus:outline-none"
                />
              </label>
            </div>

            {error && (
              <p className="rounded-xl bg-[var(--kv-sos-soft)] text-[#7F1D1D] px-3.5 py-2.5 text-sm font-semibold">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="mt-1 rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] disabled:opacity-50 text-white py-3.5 font-semibold text-base cursor-pointer"
            >
              {loading ? "Setting up your child’s board…" : "Create Family Account"}
            </button>
          </form>

          <p className="mt-5 text-center text-sm text-[var(--kv-ink-muted)]">
            Already have an account?{" "}
            <Link
              href="/sign-in"
              className="font-semibold text-[var(--kv-brand)] hover:underline"
            >
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
