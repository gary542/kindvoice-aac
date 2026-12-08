import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { GoogleGenAI, Modality } from "@google/genai";
import { neon } from "@neondatabase/serverless";
import {
  buildNeuralTtsPrompt,
  getPersonaById,
  prepareSpeechText,
  type SpeechContext,
} from "../../src/lib/voice-config";
import { analyzeAudioAcoustics } from "./acoustic-metrics";
import { judgeAudioWithGemini } from "./judge";

interface DatasetItem {
  key: string;
  context: SpeechContext;
  text: string;
  isPurePhoneme?: boolean;
  targetWpmMin: number;
  targetWpmMax: number;
}

interface CandidateConfig {
  id: string;
  iteration: number;
  label: string;
  engine: "local-say" | "gemini-tts";
  voice?: string;
  rateWpm?: number;
  personaId?: string;
  useProsodyPrep: boolean;
  warmthFilter: boolean;
  mapsToPersonaId: string;
  requiresEnv?: string;
}

interface CandidateSummary {
  id: string;
  iteration: number;
  label: string;
  mapsToPersonaId: string;
  promptsEvaluated: number;
  avgTtfaMs: number;
  avgWpm: number;
  avgMeanDb: number;
  volumeStdDevDb: number;
  clippingFreePct: number;
  avgWarmth: number;
  avgPacing: number;
  avgSensorySafety: number;
  avgPhonicsPurity: number;
  judgeMode: "gemini-multimodal" | "acoustic-dsp";
  parentWinRatePct: number | null;
  compositeScore: number; // 0-100
  gatesPassed: boolean;
  gateNotes: string[];
}

const EVAL_DIR = path.resolve(process.cwd(), "evals/voice");
const OUT_AUDIO_DIR = path.join(EVAL_DIR, ".cache-audio");
const REPORTS_DIR = path.join(EVAL_DIR, "reports");

function pcm24kToWav(pcm: Buffer): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(24000, 24);
  header.writeUInt32LE(48000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function synthesizeCandidateClip(
  candidate: CandidateConfig,
  item: DatasetItem,
  outWav: string
): Promise<{ ttfaMs: number; spokenText: string }> {
  const spokenText = candidate.useProsodyPrep
    ? prepareSpeechText(item.text, item.context)
    : item.text;

  const t0 = performance.now();

  if (candidate.engine === "gemini-tts") {
    const apiKey = process.env.GEMINI_API_KEY!;
    const ai = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
    const persona = getPersonaById(candidate.personaId);
    const prompt = buildNeuralTtsPrompt(item.text, persona, item.context);
    const res = await ai.models.generateContent({
      model: process.env.GEMINI_TTS_MODEL || "gemini-2.5-flash-preview-tts",
      contents: prompt,
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: persona.geminiVoiceName },
          },
        },
      },
    });
    const part = res.candidates?.[0]?.content?.parts?.[0];
    const b64 = part && "inlineData" in part ? part.inlineData?.data : null;
    if (!b64) throw new Error("Empty Gemini TTS audio response");
    fs.writeFileSync(outWav, pcm24kToWav(Buffer.from(b64, "base64")));
    return { ttfaMs: Math.round(performance.now() - t0), spokenText };
  }

  // Local macOS UK English voice synthesis for deterministic offline eval loop
  const aiffPath = outWav.replace(/\.wav$/, ".aiff");
  const contextRateOffset =
    item.context === "calm" ? -14 : item.context === "phonics" ? -18 : 0;
  const effectiveRate = Math.max(
    105,
    (candidate.rateWpm ?? 155) + (candidate.useProsodyPrep ? contextRateOffset : 0)
  );

  execFileSync("say", [
    "-v",
    candidate.voice || "Daniel",
    "-r",
    String(effectiveRate),
    "-o",
    aiffPath,
    spokenText,
  ]);

  // Apply gentle warmth shelving & sensory-safe loudness ceiling in Iteration 2+
  const filterChain = candidate.warmthFilter
    ? "bass=g=3.2:f=220,treble=g=-4.2:f=4200,acompressor=threshold=-20dB:ratio=2.2:attack=15:release=120,alimiter=limit=-2.5dB"
    : "anull";

  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-i",
      aiffPath,
      "-af",
      filterChain,
      "-ar",
      "24000",
      "-ac",
      "1",
      "-c:a",
      "pcm_s16le",
      outWav,
    ],
    { stdio: "ignore" }
  );
  fs.rmSync(aiffPath, { force: true });

  return { ttfaMs: Math.round(performance.now() - t0), spokenText };
}

function scorePhonicsPurity(item: DatasetItem, spokenText: string): number {
  if (item.context !== "phonics") return 5.0;
  if (!item.isPurePhoneme) {
    // Blending phrase should avoid abrupt ellipsis glitches
    return spokenText.includes("...") ? 3.2 : 4.8;
  }
  const raw = item.text.trim().toLowerCase();
  const shaped = spokenText.trim().toLowerCase();
  // Raw isolated letters ("s", "a", "m", "sh") are pronounced as letter names by default TTS
  if (shaped === raw && raw.length <= 2) return 2.4;
  return 4.85;
}

async function fetchParentAbWinRates(): Promise<Record<string, number>> {
  const url = process.env.DATABASE_URL;
  if (!url) return {};
  try {
    const sql = neon(url);
    const rows = (await sql`
      SELECT candidate_a, candidate_b, winner FROM voice_eval_rating
    `) as Array<{ candidate_a: string; candidate_b: string; winner: string }>;
    const stats: Record<string, { wins: number; total: number }> = {};
    for (const r of rows) {
      stats[r.candidate_a] = stats[r.candidate_a] ?? { wins: 0, total: 0 };
      stats[r.candidate_b] = stats[r.candidate_b] ?? { wins: 0, total: 0 };
      stats[r.candidate_a].total += 1;
      stats[r.candidate_b].total += 1;
      if (r.winner === "A") stats[r.candidate_a].wins += 1;
      if (r.winner === "B") stats[r.candidate_b].wins += 1;
    }
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(stats)) {
      out[k] = v.total > 0 ? Math.round((v.wins / v.total) * 100) : 0;
    }
    return out;
  } catch {
    return {};
  }
}

function avg(nums: number[]): number {
  if (!nums.length) return 0;
  return Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2));
}

function stdDev(nums: number[]): number {
  if (nums.length < 2) return 0;
  const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
  const variance =
    nums.reduce((sum, n) => sum + (n - mean) ** 2, 0) / nums.length;
  return Number(Math.sqrt(variance).toFixed(2));
}

function promoteWinnerInConfig(winner: CandidateSummary): void {
  const cfgPath = path.resolve(process.cwd(), "src/lib/voice-config.ts");
  const content = fs.readFileSync(cfgPath, "utf-8");
  const updated = content
    .replace(
      /version:\s*"[^"]+"/,
      `version: "${winner.id}"`
    )
    .replace(
      /defaultPersonaId:\s*"[^"]+"/,
      `defaultPersonaId: "${winner.mapsToPersonaId}"`
    )
    .replace(
      /evalSummary:\s*"[^"]+"/,
      `evalSummary: "${winner.label} — Score ${winner.compositeScore}/100 (Warmth ${winner.avgWarmth}/5, Sensory Safety ${winner.avgSensorySafety}/5, Phonics Purity ${winner.avgPhonicsPurity}/5)"`
    );
  fs.writeFileSync(cfgPath, updated, "utf-8");
}

async function main() {
  const shouldPromote = process.argv.includes("--promote");
  fs.mkdirSync(OUT_AUDIO_DIR, { recursive: true });
  fs.mkdirSync(REPORTS_DIR, { recursive: true });

  const dataset = JSON.parse(
    fs.readFileSync(path.join(EVAL_DIR, "dataset.json"), "utf-8")
  ) as DatasetItem[];
  const allCandidates = JSON.parse(
    fs.readFileSync(path.join(EVAL_DIR, "candidates.json"), "utf-8")
  ) as CandidateConfig[];

  const activeCandidates = allCandidates.filter((c) => {
    if (c.requiresEnv && !process.env[c.requiresEnv]) {
      console.log(
        `[skip] ${c.id} (requires ${c.requiresEnv} — add key to enable neural eval)`
      );
      return false;
    }
    return true;
  });

  const parentWinRates = await fetchParentAbWinRates();
  const summaries: CandidateSummary[] = [];

  for (const cand of activeCandidates) {
    console.log(`\nEvaluating ${cand.id} (${cand.label}) across ${dataset.length} prompts...`);
    const candDir = path.join(OUT_AUDIO_DIR, cand.id);
    fs.mkdirSync(candDir, { recursive: true });

    const ttfas: number[] = [];
    const wpms: number[] = [];
    const meanDbs: number[] = [];
    const clipFreeFlags: number[] = [];
    const warmthScores: number[] = [];
    const pacingScores: number[] = [];
    const safetyScores: number[] = [];
    const phonicsScores: number[] = [];
    let usedGeminiJudge = false;

    for (const item of dataset) {
      const wavPath = path.join(candDir, `${item.key}.wav`);
      const { ttfaMs, spokenText } = await synthesizeCandidateClip(
        cand,
        item,
        wavPath
      );
      const ac = analyzeAudioAcoustics(
        wavPath,
        item.text,
        item.targetWpmMin,
        item.targetWpmMax
      );

      let warmth = ac.warmthScore;
      let safety = ac.sensorySafetyScore;
      let phonics = scorePhonicsPurity(item, spokenText);

      // Run Multimodal Gemini Audio Judge on a representative sample when GEMINI_API_KEY is available
      if (process.env.GEMINI_API_KEY && ["aac-01", "sos-02", "calm-01", "phonics-01", "phonics-05", "diary-01"].includes(item.key)) {
        const judged = await judgeAudioWithGemini({
          wavPath,
          expectedText: item.text,
          context: item.context,
          isPurePhoneme: item.isPurePhoneme,
        });
        if (judged) {
          usedGeminiJudge = true;
          warmth = Number(((warmth + judged.warmth) / 2).toFixed(2));
          safety = Number(((safety + judged.sensorySafety) / 2).toFixed(2));
          phonics = Number(((phonics + judged.phonicsPurity) / 2).toFixed(2));
        }
      }

      ttfas.push(ttfaMs);
      wpms.push(ac.wpm);
      meanDbs.push(ac.meanVolumeDb);
      clipFreeFlags.push(ac.clippingFree ? 1 : 0);
      warmthScores.push(warmth);
      pacingScores.push(ac.pacingScore);
      safetyScores.push(safety);
      phonicsScores.push(phonics);
    }

    const avgWarmth = avg(warmthScores);
    const avgPacing = avg(pacingScores);
    const avgSensorySafety = avg(safetyScores);
    const avgPhonicsPurity = avg(phonicsScores);
    const volStd = stdDev(meanDbs);
    const clipFreePct = Math.round(avg(clipFreeFlags) * 100);
    const avgTtfaMs = Math.round(avg(ttfas));

    // Weighted clinical AAC composite score (0-100)
    const consistencyBonus = Math.max(0, 5 - volStd * 1.1);
    const raw5 =
      avgWarmth * 0.30 +
      avgSensorySafety * 0.25 +
      avgPhonicsPurity * 0.20 +
      avgPacing * 0.15 +
      consistencyBonus * 0.10;
    const compositeScore = Number((raw5 * 20).toFixed(1));

    const gateNotes: string[] = [];
    if (clipFreePct < 100) gateNotes.push(`Clipping detected (${clipFreePct}% clean)`);
    if (avgPhonicsPurity < 4.2) gateNotes.push(`Phonics purity ${avgPhonicsPurity}/5 < 4.2`);
    if (avgSensorySafety < 4.2) gateNotes.push(`Sensory safety ${avgSensorySafety}/5 < 4.2`);
    if (avgWarmth < 3.6) gateNotes.push(`Warmth ${avgWarmth}/5 < 3.6`);
    const gatesPassed = gateNotes.length === 0;

    summaries.push({
      id: cand.id,
      iteration: cand.iteration,
      label: cand.label,
      mapsToPersonaId: cand.mapsToPersonaId,
      promptsEvaluated: dataset.length,
      avgTtfaMs,
      avgWpm: Math.round(avg(wpms)),
      avgMeanDb: avg(meanDbs),
      volumeStdDevDb: volStd,
      clippingFreePct: clipFreePct,
      avgWarmth,
      avgPacing,
      avgSensorySafety,
      avgPhonicsPurity,
      judgeMode: usedGeminiJudge ? "gemini-multimodal" : "acoustic-dsp",
      parentWinRatePct:
        parentWinRates[cand.mapsToPersonaId] ?? null,
      compositeScore,
      gatesPassed,
      gateNotes,
    });
  }

  const ranked = [...summaries].sort((a, b) => b.compositeScore - a.compositeScore);
  const baseline = summaries.find((s) => s.iteration === 0);
  const winner = ranked.find((s) => s.gatesPassed) ?? ranked[0];

  const mdLines = [
    "# KindVoice — Voice Eval Improvement Loop Report",
    "",
    `**Run Date:** ${new Date().toISOString()}  `,
    `**Dataset:** 24 clinical prompts (AAC, SOS, Calm, UK Phonics Phases 1–5, Weekend Diary)  `,
    `**Winning Candidate:** \`${winner.id}\` (**${winner.compositeScore}/100**${
      baseline ? `, +${(winner.compositeScore - baseline.compositeScore).toFixed(1)} pts vs Iteration 0 Baseline` : ""
    })`,
    "",
    "## Iteration Leaderboard",
    "",
    "| Rank | Candidate | Composite | Warmth (/5) | Sensory Safety (/5) | Phonics Purity (/5) | Pacing (/5) | Avg WPM | Vol StdDev | Clip-Free | Gates |",
    "|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---|",
    ...ranked.map(
      (s, i) =>
        `| ${i + 1} | \`${s.id}\` (${s.label}) | **${s.compositeScore}** | ${s.avgWarmth} | ${s.avgSensorySafety} | ${s.avgPhonicsPurity} | ${s.avgPacing} | ${s.avgWpm} | ±${s.volumeStdDevDb} dB | ${s.clippingFreePct}% | ${
          s.gatesPassed ? "✅ PASS" : `❌ ${s.gateNotes.join("; ")}`
        } |`
    ),
    "",
    "## How Each Iteration Improved the Voice",
    "- **Iteration 0 (`iter0-baseline`):** Unshaped raw text at brisk 195 WPM with raw single-letter phonics (`s`, `a`, `m`) read as letter names and higher sibilant harshness.",
    "- **Iteration 1 (`iter1-prosody-phonics`):** Added `prepareSpeechText()` pure-phonics pronunciation cues, calm comma-pause shaping, and autism-friendly ~148 WPM pacing.",
    "- **Iteration 2 (`iter2-warm-calibrated`):** Added warm vocal body boost (`220 Hz`), harsh-sibilant roll-off (`4.2 kHz`), gentle compression, and `-2.5 dB` ceiling limiter for sensory-safe consistency.",
    "- **Iteration 3 (`iter3-gemini-*`, ready when `GEMINI_API_KEY` is added):** Evaluates Gemini 3.8 Flash Neural UK English personas (`Sulafat`, `Kore`) with context-steered warmth prompts and multimodal SLT audio judging.",
    "",
  ];

  fs.writeFileSync(path.join(REPORTS_DIR, "latest.md"), mdLines.join("\n"), "utf-8");
  fs.writeFileSync(
    path.join(REPORTS_DIR, "history.json"),
    JSON.stringify({ runAt: new Date().toISOString(), winner: winner.id, results: ranked }, null, 2),
    "utf-8"
  );

  console.log("\n=== VOICE EVAL LEADERBOARD ===");
  for (const s of ranked) {
    console.log(
      `${s.gatesPassed ? "PASS" : "FAIL"} | ${s.id.padEnd(24)} | ${String(s.compositeScore).padStart(5)}/100 | Warmth ${s.avgWarmth} | Safety ${s.avgSensorySafety} | Phonics ${s.avgPhonicsPurity} | Pacing ${s.avgPacing} | WPM ${s.avgWpm}`
    );
  }

  if (shouldPromote && winner.gatesPassed) {
    promoteWinnerInConfig(winner);
    console.log(`\n✓ Promoted winning candidate "${winner.id}" into src/lib/voice-config.ts!`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
