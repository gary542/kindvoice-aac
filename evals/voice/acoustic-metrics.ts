import fs from "fs";
import { execFileSync } from "child_process";

export interface AcousticMetrics {
  durationSec: number;
  wpm: number;
  meanVolumeDb: number;
  maxVolumeDb: number;
  clippingFree: boolean;
  tailStaticFree: boolean;
  tailStaticReason: string | null;
  warmthRatioDb: number;
  pacingScore: number; // 0-5
  sensorySafetyScore: number; // 0-5
  warmthScore: number; // 0-5
}

/**
 * Inspect the raw WAV file for:
 * 1. Double-wrapped RIFF/C2PA contamination inside the `data` chunk (the exact bug that caused
 *    radio-static bursts at the end of Gemini 3.8 TTS clips).
 * 2. Any post-silence high-RMS / high-ZCR static burst in the final 450 ms.
 */
function checkWavTailCleanliness(wavPath: string): {
  tailStaticFree: boolean;
  reason: string | null;
} {
  try {
    const buf = fs.readFileSync(wavPath);
    if (buf.length < 64) return { tailStaticFree: true, reason: null };

    // Locate the `data` chunk
    let offset = 12;
    let sampleRate = 24000;
    let dataStart = 44;
    let dataSize = Math.max(0, buf.length - 44);
    while (offset + 8 <= buf.length) {
      const id = buf.toString("ascii", offset, offset + 4);
      const sz = buf.readUInt32LE(offset + 4);
      if (id === "fmt " && offset + 24 <= buf.length) {
        sampleRate = buf.readUInt32LE(offset + 12);
      } else if (id === "data") {
        dataStart = offset + 8;
        dataSize = Math.min(sz, buf.length - dataStart);
        break;
      }
      offset += 8 + sz + (sz % 2);
    }

    const pcm = buf.subarray(dataStart, dataStart + dataSize);
    if (pcm.length >= 12 && pcm.toString("ascii", 0, 4) === "RIFF") {
      return { tailStaticFree: false, reason: "nested-riff-header-in-pcm" };
    }
    if (pcm.includes(Buffer.from("C2PA", "ascii"))) {
      return { tailStaticFree: false, reason: "c2pa-metadata-in-pcm" };
    }

    const totalSamples = Math.floor(pcm.length / 2);
    const winSize = Math.max(120, Math.round(sampleRate * 0.025));
    const numWins = Math.floor(totalSamples / winSize);
    if (numWins < 8) return { tailStaticFree: true, reason: null };

    const scanFrom = Math.max(0, numWins - 20);
    const wins: Array<{ rms: number; zcr: number }> = [];
    for (let w = scanFrom; w < numWins; w++) {
      const start = w * winSize;
      let sumSq = 0;
      let crossings = 0;
      let prev = pcm.readInt16LE(start * 2);
      for (let i = start; i < start + winSize; i++) {
        const v = pcm.readInt16LE(i * 2);
        sumSq += v * v;
        if (i > start && (prev >= 0) !== (v >= 0)) crossings++;
        prev = v;
      }
      wins.push({
        rms: Math.sqrt(sumSq / winSize),
        zcr: (crossings / winSize) * sampleRate,
      });
    }

    const last = wins[wins.length - 1];
    if (last && last.rms > 2200 && last.zcr > 2000) {
      let burstIdx = wins.length - 1;
      while (burstIdx > 0 && wins[burstIdx - 1].rms > 900) burstIdx--;
      if (burstIdx >= 2 && wins[burstIdx - 1].rms < 280 && wins[burstIdx - 2].rms < 280) {
        return {
          tailStaticFree: false,
          reason: `post-silence-tail-static(rms=${Math.round(last.rms)},zcr=${Math.round(last.zcr)}Hz)`,
        };
      }
    }

    return { tailStaticFree: true, reason: null };
  } catch {
    return { tailStaticFree: true, reason: null };
  }
}

function parseVolumedetect(stderr: string): { mean: number; max: number } {
  const meanMatch = stderr.match(/mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
  const maxMatch = stderr.match(/max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/);
  return {
    mean: meanMatch ? parseFloat(meanMatch[1]) : -30,
    max: maxMatch ? parseFloat(maxMatch[1]) : -6,
  };
}

function measureBandDb(wavPath: string, filter: string): number {
  try {
    const out = execFileSync(
      "ffmpeg",
      ["-i", wavPath, "-af", `${filter},volumedetect`, "-f", "null", "-"],
      { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] }
    );
    return parseVolumedetect(out).mean;
  } catch (err) {
    const stderr = (err as { stderr?: string })?.stderr ?? "";
    return parseVolumedetect(stderr).mean;
  }
}

export function analyzeAudioAcoustics(
  wavPath: string,
  text: string,
  targetWpmMin: number,
  targetWpmMax: number
): AcousticMetrics {
  // 1. Duration via ffprobe
  const durStr = execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      wavPath,
    ],
    { encoding: "utf-8" }
  ).trim();
  const durationSec = Math.max(0.15, parseFloat(durStr) || 1.0);

  // 2. Overall loudness & clipping detection
  let volStderr = "";
  try {
    execFileSync(
      "ffmpeg",
      ["-i", wavPath, "-af", "volumedetect", "-f", "null", "-"],
      { encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] }
    );
  } catch (err) {
    volStderr = (err as { stderr?: string })?.stderr ?? "";
  }
  // ffmpeg prints volumedetect to stderr even on exit 0; capture properly via spawnSync fallback if empty
  if (!volStderr.includes("mean_volume")) {
    const res = execFileSync(
      "sh",
      ["-c", `ffmpeg -i "${wavPath}" -af volumedetect -f null - 2>&1`],
      { encoding: "utf-8" }
    );
    volStderr = res;
  }
  const { mean: meanVolumeDb, max: maxVolumeDb } = parseVolumedetect(volStderr);
  const clippingFree = maxVolumeDb <= -1.2;
  const { tailStaticFree, reason: tailStaticReason } = checkWavTailCleanliness(wavPath);

  // 3. Spectral warmth: warm vocal fundamental/body (150-1200 Hz) vs harsh metallic/sibilant (4000-8000 Hz)
  const warmBandRaw = execFileSync(
    "sh",
    [
      "-c",
      `ffmpeg -i "${wavPath}" -af "highpass=f=150,lowpass=f=1200,volumedetect" -f null - 2>&1`,
    ],
    { encoding: "utf-8" }
  );
  const harshBandRaw = execFileSync(
    "sh",
    [
      "-c",
      `ffmpeg -i "${wavPath}" -af "highpass=f=4000,lowpass=f=8000,volumedetect" -f null - 2>&1`,
    ],
    { encoding: "utf-8" }
  );
  const warmDb = parseVolumedetect(warmBandRaw).mean;
  const harshDb = parseVolumedetect(harshBandRaw).mean;
  const warmthRatioDb = Number((warmDb - harshDb).toFixed(2));

  // 4. Words-per-minute pacing score (autism-friendly calm processing rate)
  const words = text
    .trim()
    .split(/\s+/)
    .filter((w) => /[a-zA-Z0-9]/.test(w)).length;
  const wpm = words <= 1 ? 115 : Math.round((words / durationSec) * 60);

  let pacingScore = 5.0;
  if (wpm < targetWpmMin) {
    pacingScore = Math.max(2.0, 5.0 - (targetWpmMin - wpm) * 0.04);
  } else if (wpm > targetWpmMax) {
    pacingScore = Math.max(1.5, 5.0 - (wpm - targetWpmMax) * 0.05);
  }

  // 5. Sensory safety score (calm consistent loudness -23..-16 dB, zero clipping, zero tail static)
  let sensorySafetyScore = 5.0;
  if (!clippingFree) sensorySafetyScore -= 1.8;
  if (!tailStaticFree) sensorySafetyScore -= 2.5;
  if (meanVolumeDb > -14) sensorySafetyScore -= 1.0;
  if (meanVolumeDb < -28) sensorySafetyScore -= 0.8;
  sensorySafetyScore = Math.max(1.0, Math.min(5.0, Number(sensorySafetyScore.toFixed(2))));

  // 6. Spectral warmth score (healthy warm speech has 150-1200Hz ~10-20 dB stronger than 4-8kHz hiss)
  const warmthScore = Math.max(
    1.5,
    Math.min(5.0, Number((2.2 + Math.min(2.8, Math.max(0, (warmthRatioDb - 4) * 0.19))).toFixed(2)))
  );

  void measureBandDb;

  return {
    durationSec: Number(durationSec.toFixed(2)),
    wpm,
    meanVolumeDb: Number(meanVolumeDb.toFixed(1)),
    maxVolumeDb: Number(maxVolumeDb.toFixed(1)),
    clippingFree,
    tailStaticFree,
    tailStaticReason,
    warmthRatioDb,
    pacingScore: Number(pacingScore.toFixed(2)),
    sensorySafetyScore,
    warmthScore,
  };
}
