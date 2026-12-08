import { execFileSync } from "child_process";

export interface AcousticMetrics {
  durationSec: number;
  wpm: number;
  meanVolumeDb: number;
  maxVolumeDb: number;
  clippingFree: boolean;
  warmthRatioDb: number;
  pacingScore: number; // 0-5
  sensorySafetyScore: number; // 0-5
  warmthScore: number; // 0-5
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

  // 5. Sensory safety score (calm consistent loudness -23..-16 dB, zero clipping)
  let sensorySafetyScore = 5.0;
  if (!clippingFree) sensorySafetyScore -= 1.8;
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
    warmthRatioDb,
    pacingScore: Number(pacingScore.toFixed(2)),
    sensorySafetyScore,
    warmthScore,
  };
}
