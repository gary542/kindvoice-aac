/**
 * Clean Gemini TTS audio extraction & sensory-safe PCM conditioning.
 *
 * Why this exists:
 * - `gemini-2.5-flash-preview-tts` returns raw 24 kHz 16-bit mono PCM (`audio/L16`).
 * - `gemini-3.8-flash-tts` returns a complete RIFF/WAVE container that includes a
 *   trailing `C2PA` metadata chunk (~7.7 KB) after the `data` chunk.
 * - Wrapping a RIFF+C2PA buffer inside a second WAV header caused browsers to play
 *   the 7.7 KB C2PA metadata as ~160–200 ms of loud "out-of-tune radio" static at
 *   the end of every spoken word.
 *
 * This module cleanly parses RIFF chunks (extracting ONLY the `data` PCM payload),
 * applies a defensive trailing-static guard, caps peaks at -2.5 dBFS (zero clipping),
 * and adds silky cosine fade-in/fade-out ramps so every word sounds warm and clean.
 */

export interface ExtractedPcm {
  pcm: Buffer;
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
  wasRiffContainer: boolean;
  strippedMetadataChunks: string[];
}

export interface NormalizedAudioResult {
  buffer: Buffer;
  contentType: string;
  sampleRate: number;
  strippedMetadataChunks: string[];
  clippedPeaksTamed: boolean;
  tailStaticTrimmed: boolean;
}

/**
 * Detect whether raw bytes are a RIFF/WAVE container and extract ONLY the `data` PCM chunk,
 * discarding non-audio metadata chunks such as `C2PA`, `JUMB`, `LIST`, or `INFO`.
 */
export function extractPcmFromGeminiAudio(
  rawBytes: Buffer,
  mimeType?: string
): ExtractedPcm {
  const isRiffWave =
    rawBytes.length >= 12 &&
    rawBytes.toString("ascii", 0, 4) === "RIFF" &&
    rawBytes.toString("ascii", 8, 12) === "WAVE";

  if (isRiffWave) {
    let sampleRate = 24000;
    let numChannels = 1;
    let bitsPerSample = 16;
    let dataChunk: Buffer | null = null;
    const strippedMetadataChunks: string[] = [];

    let offset = 12;
    while (offset + 8 <= rawBytes.length) {
      const chunkId = rawBytes.toString("ascii", offset, offset + 4);
      const chunkSize = rawBytes.readUInt32LE(offset + 4);
      const payloadStart = offset + 8;
      const payloadEnd = Math.min(rawBytes.length, payloadStart + chunkSize);

      if (chunkId === "fmt " && payloadEnd - payloadStart >= 16) {
        numChannels = rawBytes.readUInt16LE(payloadStart + 2);
        sampleRate = rawBytes.readUInt32LE(payloadStart + 4);
        bitsPerSample = rawBytes.readUInt16LE(payloadStart + 14);
      } else if (chunkId === "data") {
        dataChunk = rawBytes.subarray(payloadStart, payloadEnd);
      } else {
        strippedMetadataChunks.push(chunkId.trim() || "unknown");
      }

      // RIFF chunks are padded to even byte boundaries
      const paddedSize = chunkSize + (chunkSize % 2);
      const nextOffset = payloadStart + paddedSize;
      if (nextOffset <= offset) break;
      offset = nextOffset;
    }

    if (dataChunk && dataChunk.length >= 2) {
      const evenLen = dataChunk.length - (dataChunk.length % 2);
      return {
        pcm: Buffer.from(dataChunk.subarray(0, evenLen)),
        sampleRate,
        numChannels,
        bitsPerSample,
        wasRiffContainer: true,
        strippedMetadataChunks,
      };
    }
  }

  // Raw PCM path (e.g. audio/L16;codec=pcm;rate=24000)
  const rateMatch = mimeType?.match(/rate=(\d+)/i);
  const sampleRate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;
  const evenLen = rawBytes.length - (rawBytes.length % 2);

  return {
    pcm: Buffer.from(rawBytes.subarray(0, evenLen)),
    sampleRate,
    numChannels: 1,
    bitsPerSample: 16,
    wasRiffContainer: false,
    strippedMetadataChunks: [],
  };
}

/**
 * Inspect 25 ms windows at the tail of mono 16-bit PCM to strip any accidental
 * post-silence static/codec burst, normalize peak headroom to -2.5 dBFS (24500),
 * and apply smooth anti-click cosine fade-in (10 ms) & fade-out (25 ms).
 */
export function sanitizePcm16Mono(
  pcm: Buffer,
  sampleRate = 24000
): {
  pcm: Buffer;
  clippedPeaksTamed: boolean;
  tailStaticTrimmed: boolean;
} {
  const totalSamples = Math.floor(pcm.length / 2);
  if (totalSamples < 64) {
    return { pcm, clippedPeaksTamed: false, tailStaticTrimmed: false };
  }

  const samples = new Float64Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) {
    samples[i] = pcm.readInt16LE(i * 2);
  }

  let endSample = totalSamples;
  let tailStaticTrimmed = false;

  // 1. Defensive trailing-static guard (in case any model appends non-RIFF tail noise)
  const winSize = Math.max(120, Math.round(sampleRate * 0.025)); // 25 ms
  const numWins = Math.floor(totalSamples / winSize);
  if (numWins >= 8) {
    const winStats: Array<{ rms: number; zcr: number; start: number }> = [];
    const scanFromWin = Math.max(0, numWins - 24); // inspect final 600 ms
    for (let w = scanFromWin; w < numWins; w++) {
      const start = w * winSize;
      let sumSq = 0;
      let crossings = 0;
      for (let i = start; i < start + winSize; i++) {
        const v = samples[i];
        sumSq += v * v;
        if (i > start && (samples[i - 1] >= 0) !== (v >= 0)) {
          crossings++;
        }
      }
      const rms = Math.sqrt(sumSq / winSize);
      const zcr = (crossings / winSize) * sampleRate;
      winStats.push({ rms, zcr, start });
    }

    // Look for a high-energy harsh burst at the very end sitting after >= 50 ms of silence
    const lastWin = winStats[winStats.length - 1];
    if (lastWin && lastWin.rms > 2400 && lastWin.zcr > 2000) {
      let burstStartIdx = winStats.length - 1;
      while (burstStartIdx > 0 && winStats[burstStartIdx - 1].rms > 1000) {
        burstStartIdx--;
      }
      // Verify at least 2 quiet windows (~50 ms) precede the burst
      if (
        burstStartIdx >= 2 &&
        winStats[burstStartIdx - 1].rms < 260 &&
        winStats[burstStartIdx - 2].rms < 260
      ) {
        endSample = winStats[burstStartIdx].start;
        tailStaticTrimmed = true;
      }
    }
  }

  // 2. Trim excess trailing silence down to a gentle 55 ms tail (and leading silence to 25 ms)
  const silenceThreshold = 140;
  let firstSpeech = 0;
  while (firstSpeech < endSample && Math.abs(samples[firstSpeech]) < silenceThreshold) {
    firstSpeech++;
  }
  let lastSpeech = endSample - 1;
  while (lastSpeech > firstSpeech && Math.abs(samples[lastSpeech]) < silenceThreshold) {
    lastSpeech--;
  }

  const leadPad = Math.round(sampleRate * 0.025);
  const tailPad = Math.round(sampleRate * 0.055);
  const sliceStart = Math.max(0, firstSpeech - leadPad);
  const sliceEnd = Math.min(endSample, Math.max(sliceStart + Math.round(sampleRate * 0.12), lastSpeech + tailPad));

  const outLen = Math.max(64, sliceEnd - sliceStart);
  const trimmed = samples.subarray(sliceStart, sliceStart + outLen);

  // 3. Sensory-safe peak ceiling (-2.5 dBFS => 24500 / 32768) to guarantee 0 digital clipping
  let peak = 0;
  for (let i = 0; i < outLen; i++) {
    const a = Math.abs(trimmed[i]);
    if (a > peak) peak = a;
  }

  const MAX_SAFE_PEAK = 24500; // ~ -2.52 dBFS
  const scale = peak > MAX_SAFE_PEAK ? MAX_SAFE_PEAK / peak : 1.0;
  const clippedPeaksTamed = scale < 1.0;

  // 4. Silky cosine fade-in (10 ms) & fade-out (25 ms) to eliminate clicks/pops at boundaries
  const fadeInSamples = Math.min(Math.floor(outLen / 4), Math.round(sampleRate * 0.01));
  const fadeOutSamples = Math.min(Math.floor(outLen / 3), Math.round(sampleRate * 0.025));

  const outBuf = Buffer.allocUnsafe(outLen * 2);
  for (let i = 0; i < outLen; i++) {
    let v = trimmed[i] * scale;

    if (i < fadeInSamples) {
      const t = i / fadeInSamples;
      v *= 0.5 * (1 - Math.cos(Math.PI * t));
    } else if (i >= outLen - fadeOutSamples) {
      const t = (outLen - 1 - i) / fadeOutSamples;
      v *= 0.5 * (1 - Math.cos(Math.PI * t));
    }

    const clamped = Math.max(-32768, Math.min(32767, Math.round(v)));
    outBuf.writeInt16LE(clamped, i * 2);
  }

  return { pcm: outBuf, clippedPeaksTamed, tailStaticTrimmed };
}

/**
 * Wrap clean PCM bytes in a single, spec-compliant 44-byte RIFF/WAVE header.
 */
export function encodePcmToWav(
  pcmBuffer: Buffer,
  sampleRate = 24000,
  numChannels = 1,
  bitsPerSample = 16
): Buffer {
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

/**
 * End-to-end sanitizer for any Gemini TTS inlineData audio payload.
 * Returns a clean, click-free, C2PA-free, sensory-safe WAV ready for caching & playback.
 */
export function normalizeGeminiAudioToWav(
  rawBytes: Buffer,
  mimeType?: string
): NormalizedAudioResult {
  // Pass through non-PCM compressed containers if a future model ever returns MP3/OGG
  if (
    mimeType &&
    !mimeType.includes("wav") &&
    !mimeType.includes("pcm") &&
    !mimeType.includes("L16") &&
    (mimeType.includes("mpeg") || mimeType.includes("mp3") || mimeType.includes("ogg"))
  ) {
    return {
      buffer: rawBytes,
      contentType: mimeType,
      sampleRate: 24000,
      strippedMetadataChunks: [],
      clippedPeaksTamed: false,
      tailStaticTrimmed: false,
    };
  }

  const extracted = extractPcmFromGeminiAudio(rawBytes, mimeType);

  let cleanPcm = extracted.pcm;
  let clippedPeaksTamed = false;
  let tailStaticTrimmed = false;

  if (extracted.numChannels === 1 && extracted.bitsPerSample === 16) {
    const sanitized = sanitizePcm16Mono(extracted.pcm, extracted.sampleRate);
    cleanPcm = sanitized.pcm;
    clippedPeaksTamed = sanitized.clippedPeaksTamed;
    tailStaticTrimmed = sanitized.tailStaticTrimmed;
  }

  const wavBuffer = encodePcmToWav(
    cleanPcm,
    extracted.sampleRate,
    extracted.numChannels,
    extracted.bitsPerSample
  );

  return {
    buffer: wavBuffer,
    contentType: "audio/wav",
    sampleRate: extracted.sampleRate,
    strippedMetadataChunks: extracted.strippedMetadataChunks,
    clippedPeaksTamed,
    tailStaticTrimmed,
  };
}
