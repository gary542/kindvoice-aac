import Link from "next/link";
import {
  BookHeart,
  BookOpen,
  CalendarCheck,
  HeartPulse,
  Lock,
  MessageSquareHeart,
  Printer,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { getAuthenticatedSession } from "@/lib/api-auth";
import { LandingPreviewStrip } from "@/components/LandingPreviewStrip";

export default async function HomePage() {
  const session = await getAuthenticatedSession();

  return (
    <div className="min-h-screen flex flex-col">
      {/* ── Calm Header ── */}
      <header className="border-b border-[var(--kv-border)] bg-[var(--kv-surface)]/90 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[var(--kv-brand)] text-white flex items-center justify-center shadow-xs">
              <MessageSquareHeart className="w-5 h-5" />
            </div>
            <div>
              <span className="font-[family-name:var(--font-display)] text-2xl font-bold text-[var(--kv-ink)] leading-none block">
                KindVoice
              </span>
              <span className="text-xs text-[var(--kv-ink-muted)] font-medium">
                AAC & Non-Verbal Phonics
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2.5">
            {session ? (
              <Link
                href="/app"
                className="rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white px-5 py-2.5 text-sm font-semibold shadow-xs"
              >
                Open {session.user.name}’s Workspace
              </Link>
            ) : (
              <>
                <Link
                  href="/sign-in"
                  className="rounded-xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] hover:border-[var(--kv-brand)] px-4 py-2 text-sm font-semibold text-[var(--kv-ink)]"
                >
                  Sign in
                </Link>
                <Link
                  href="/sign-up"
                  className="rounded-xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white px-5 py-2.5 text-sm font-semibold shadow-xs"
                >
                  Create Free Account
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* ── Hero Section with Live Interactive AAC Preview ── */}
      <main className="flex-1">
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 flex flex-col gap-5">
            <h1 className="font-[family-name:var(--font-display)] text-4xl sm:text-5xl font-bold text-[var(--kv-ink)] leading-[1.12] tracking-tight">
              Give every non-verbal child a calm, reliable voice.
            </h1>
            <p className="text-base sm:text-lg text-[var(--kv-ink-muted)] leading-relaxed max-w-xl">
              Built with parents, carers, and special needs schools in mind. KindVoice brings together clinical AAC core boards, meltdown & pain communication tools, First–Then visual schedules, and UK Synthetic Phonics (Phases 1–5) in one sensory-safe platform — personalised and saved to your family account.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href={session ? "/app" : "/sign-up"}
                className="aac-tile rounded-2xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white px-6 py-3.5 text-base font-semibold"
              >
                {session ? "Go to Child Mode" : "Start Your Child’s Board Free"}
              </Link>
              {!session && (
                <Link
                  href="/sign-in"
                  className="rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-surface)] hover:border-[var(--kv-brand)] px-6 py-3.5 text-base font-semibold text-[var(--kv-ink)]"
                >
                  Parent Sign In
                </Link>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm font-medium text-[var(--kv-ink-muted)] pt-1">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[var(--kv-brand)]" />
                Private family photo & voice storage
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-[var(--kv-brand)]" />
                PIN-locked Parent Hub
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Printer className="w-4 h-4 text-[var(--kv-brand)]" />
                Printable low-tech boards & passports
              </span>
            </div>
          </div>

          <div className="lg:col-span-6">
            <LandingPreviewStrip />
          </div>
        </section>

        {/* ── Four Integrated Pillars (Evidence-Based Research Synthesis) ── */}
        <section className="border-t border-[var(--kv-border)] bg-[var(--kv-surface)] py-12 sm:py-16">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="max-w-2xl mb-10">
              <h2 className="font-[family-name:var(--font-display)] text-3xl font-bold text-[var(--kv-ink)]">
                The strongest features from leading AAC & literacy tools, unified in one calm space
              </h2>
              <p className="text-base text-[var(--kv-ink-muted)] mt-2">
                No juggling four paid iPad-only apps. Works on tablets, phones, laptops, and school whiteboards with individual parent accounts.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] p-6 flex flex-col gap-2.5">
                <div className="w-11 h-11 rounded-xl bg-[#FEF6D8] border border-[#D99B16] text-[#3B2B04] flex items-center justify-center">
                  <MessageSquareHeart className="w-6 h-6" />
                </div>
                <h3 className="font-[family-name:var(--font-display)] text-xl font-bold text-[var(--kv-ink)]">
                  Talk — Robust AAC Core + Fringe Board
                </h3>
                <p className="text-sm text-[var(--kv-ink-muted)] leading-relaxed">
                  Fitzgerald Key colour coding, LAMP-style consistent core spots for muscle memory, WordPower smart next-word suggestions, progressive grid sizes (2×2 to 6×4), 1-tap Quick Phrases, private family photos, and custom parent voice clips.
                </p>
              </div>

              <div className="rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] p-6 flex flex-col gap-2.5">
                <div className="w-11 h-11 rounded-xl bg-[#FDE2DF] border border-[#C84630] text-[#4E1108] flex items-center justify-center">
                  <HeartPulse className="w-6 h-6" />
                </div>
                <h3 className="font-[family-name:var(--font-display)] text-xl font-bold text-[var(--kv-ink)]">
                  Calm & Pain — Distress Prevention Toolkit
                </h3>
                <p className="text-sm text-[var(--kv-ink-muted)] leading-relaxed">
                  Always-visible 1-tap SOS Help button, Zones of Regulation check-in with calming strategies, guided breathing bubble, sensory requests (ear defenders, quiet corner), and an interactive Body Pain Map to reveal hidden discomfort.
                </p>
              </div>

              <div className="rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] p-6 flex flex-col gap-2.5">
                <div className="w-11 h-11 rounded-xl bg-[#DFF7E5] border border-[#2A9D58] text-[#0E331D] flex items-center justify-center">
                  <CalendarCheck className="w-6 h-6" />
                </div>
                <h3 className="font-[family-name:var(--font-display)] text-xl font-bold text-[var(--kv-ink)]">
                  Routine — First–Then & Visual Schedules
                </h3>
                <p className="text-sm text-[var(--kv-ink-muted)] leading-relaxed">
                  Choiceworks-inspired First–Then boards to ease tricky transitions, step-by-step morning and bedtime checklists, and a calm visual countdown timer with gentle chimes instead of jarring alarms.
                </p>
              </div>

              <div className="rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] p-6 flex flex-col gap-2.5">
                <div className="w-11 h-11 rounded-xl bg-[#EDE6FE] border border-[#7C52D9] text-[#261254] flex items-center justify-center">
                  <BookOpen className="w-6 h-6" />
                </div>
                <h3 className="font-[family-name:var(--font-display)] text-xl font-bold text-[var(--kv-ink)]">
                  Phonics — Non-Verbal UK Phases 1–5 Studio
                </h3>
                <p className="text-sm text-[var(--kv-ink-muted)] leading-relaxed">
                  Designed specifically for non-speaking learners: environmental sound matching, pure phoneme & fused digraph cards, interactive Elkonin sound boxes, errorless receptive games, and an Avaz-style picture-to-text symbol keyboard.
                </p>
              </div>

              <div className="md:col-span-2 rounded-2xl border-2 border-[var(--kv-border)] bg-[var(--kv-bg)] p-6 flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-[#FCE4F0] border border-[#D64E8B] text-[#4A0F2C] flex items-center justify-center shrink-0">
                  <BookHeart className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="font-[family-name:var(--font-display)] text-xl font-bold text-[var(--kv-ink)]">
                    Daily & Weekend Photo Diary — Share Weekend News at School
                  </h3>
                  <p className="text-sm text-[var(--kv-ink-muted)] leading-relaxed mt-1">
                    Parents can upload private weekend photos, add simple stories, and optionally record their voice. On Monday morning, your child can tap their photos to hear their story read aloud, tap “I loved it!” or “Do it again!”, use full-screen “Show My Teacher” mode, or print a Weekend News sheet for school.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── Sensory & School-Ready Footer Callout ── */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-12 text-center">
          <div className="rounded-3xl border-2 border-[var(--kv-brand)]/30 bg-[var(--kv-brand-soft)] p-7 sm:p-10 flex flex-col items-center gap-4">
            <Sparkles className="w-8 h-8 text-[var(--kv-brand)]" />
            <h2 className="font-[family-name:var(--font-display)] text-2xl sm:text-3xl font-bold text-[var(--kv-ink)] max-w-2xl">
              Ready to build your child’s personalised communication space?
            </h2>
            <p className="text-sm sm:text-base text-[var(--kv-ink-muted)] max-w-xl">
              Every parent gets their own secure login, multiple child profiles, custom boards, switch-scanning & dwell-delay accessibility, and printable school Communication Passports.
            </p>
            <Link
              href={session ? "/app" : "/sign-up"}
              className="aac-tile rounded-2xl bg-[var(--kv-brand)] hover:bg-[var(--kv-brand-dark)] text-white px-7 py-3.5 text-base font-semibold"
            >
              {session ? "Open Workspace" : "Create Your Family Account"}
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
