"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MessageSquareHeart, ArrowLeft } from "lucide-react";
import { authClient } from "@/lib/auth-client";

export default function SignInPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const { error: authError } = await authClient.signIn.email({
        email: email.trim(),
        password,
        callbackURL: "/app",
      });
      if (authError) {
        setError(authError.message || "Email or password did not match.");
      } else {
        router.push("/app");
        router.refresh();
      }
    } catch {
      setError("Could not sign in right now. Please try again.");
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
            Parent & Carer Sign In
          </h1>
          <p className="text-sm text-[var(--kv-ink-muted)] mt-1">
            Open your child’s saved AAC boards, routines, and phonics studio.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              Email address
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="parent@example.co.uk"
                className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3.5 py-2.5 text-base font-normal focus:border-[var(--kv-brand)] focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-semibold">
              Password
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] px-3.5 py-2.5 text-base font-normal focus:border-[var(--kv-brand)] focus:outline-none"
              />
            </label>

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
              {loading ? "Signing in…" : "Sign in to KindVoice"}
            </button>
          </form>

          <p className="mt-5 text-center text-sm text-[var(--kv-ink-muted)]">
            New to KindVoice?{" "}
            <Link
              href="/sign-up"
              className="font-semibold text-[var(--kv-brand)] hover:underline"
            >
              Create a free family account
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
