import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI, Modality } from "@google/genai";
import { get, put } from "@vercel/blob";
import { z } from "zod";
import { getAuthenticatedSession } from "@/lib/api-auth";
import {
  ACTIVE_VOICE_CONFIG,
  VOICE_PERSONAS,
  buildNeuralTtsPrompt,
  getPersonaById,
  prepareSpeechText,
  type SpeechContext,
} from "@/lib/voice-config";

const ttsRequestSchema = z.object({
  text: z.string().min(1).max(600),
  personaId: z.string().max(60).optional(),
  context: z.enum(["aac", "sos", "calm", "phonics", "diary"]).default("aac"),
  locale: z.enum(["en-GB", "en-US"]).default("en-GB"),
});

// Landing-page demo phrases allowed without authentication (keeps public demo warm too!)
const PUBLIC_PREVIEW_PHRASES = new Set([
  "i",
  "want",
  "need",
  "help please",
  "my ear defenders",
  "a quiet break",
  "water",
  "please",
  "i want a quiet break",
  "i want help please",
  "i need my ear defenders",
  "i want water please",
]);

/**
 * Wrap raw 24 kHz 16-bit mono PCM bytes from Gemini TTS in a standard 44-byte RIFF WAV header
 * so iPad Safari, Android Chrome, and desktop browsers play it natively.
 */
function pcm24kMonoToWav(pcmBuffer: Buffer, sampleRate = 24000): Buffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // Subchunk1Size (PCM)
  header.writeUInt16LE(1, 20); // AudioFormat = 1 (PCM)
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

export async function GET() {
  const neuralAvailable = Boolean(process.env.GEMINI_API_KEY);
  return NextResponse.json({
    neuralAvailable,
    model: process.env.GEMINI_TTS_MODEL || "gemini-3.8-flash-tts",
    version: ACTIVE_VOICE_CONFIG.version,
    defaultPersonaId: ACTIVE_VOICE_CONFIG.defaultPersonaId,
    personas: VOICE_PERSONAS.map((p) => ({
      id: p.id,
      label: p.label,
      tagline: p.tagline,
      accent: p.accent,
    })),
  });
}

export async function POST(request: NextRequest) {
  const parsed = ttsRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid TTS request", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { text, personaId, context, locale } = parsed.data;
  const normalizedLower = text.trim().toLowerCase();

  // Require authenticated parent/child session except for the exact landing-page demo chips
  if (!PUBLIC_PREVIEW_PHRASES.has(normalizedLower)) {
    const session = await getAuthenticatedSession();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      {
        fallback: true,
        reason: "no_api_key",
        message: "GEMINI_API_KEY is not configured; using enhanced device voice.",
      },
      { status: 503 }
    );
  }

  const persona = getPersonaById(personaId);
  const preparedText = prepareSpeechText(text, context as SpeechContext);
  const hash = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        v: ACTIVE_VOICE_CONFIG.version,
        model: process.env.GEMINI_TTS_MODEL || "gemini-3.8-flash-tts",
        persona: persona.id,
        voice: persona.geminiVoiceName,
        context,
        locale,
        text: preparedText.toLowerCase(),
      })
    )
    .digest("hex")
    .slice(0, 32);

  const cachePath = `tts-cache/${ACTIVE_VOICE_CONFIG.version}/${persona.id}/${hash}.wav`;

  // 1. Check permanent Vercel Blob audio cache first (< 30 ms warm hit, $0 synthesis cost!)
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    try {
      const cached = await get(cachePath, { access: "private" });
      if (cached && cached.statusCode === 200 && cached.stream) {
        return new NextResponse(cached.stream, {
          status: 200,
          headers: {
            "Content-Type": "audio/wav",
            "Cache-Control": "private, max-age=31536000, immutable",
            "X-TTS-Cache": "HIT",
            "X-TTS-Persona": persona.id,
          },
        });
      }
    } catch {
      // Cache miss or transient blob error — proceed to synthesis
    }
  }

  // 2. Synthesize warm UK/US neural voice via Gemini TTS (v1beta required for speechConfig)
  try {
    const ai = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
    const candidateModels = Array.from(
      new Set([
        process.env.GEMINI_TTS_MODEL || "gemini-3.8-flash-tts",
        "gemini-2.5-flash-preview-tts",
      ])
    );
    const prompt = buildNeuralTtsPrompt(text, persona, context as SpeechContext);

    let base64Audio: string | undefined;
    let usedModel = candidateModels[0];
    let lastErr: unknown = null;

    for (const model of candidateModels) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: persona.geminiVoiceName,
                },
              },
            },
          },
        });
        const part = response.candidates?.[0]?.content?.parts?.[0];
        const data =
          part && "inlineData" in part ? part.inlineData?.data : undefined;
        if (data) {
          base64Audio = data;
          usedModel = model;
          break;
        }
      } catch (err) {
        lastErr = err;
      }
    }

    if (!base64Audio) {
      const msg =
        lastErr instanceof Error ? lastErr.message : "Empty audio response";
      return NextResponse.json(
        { fallback: true, reason: "provider_error", message: msg },
        { status: 503 }
      );
    }

    const pcmBytes = Buffer.from(base64Audio, "base64");
    const wavBytes = pcm24kMonoToWav(pcmBytes, 24000);

    // 3. Persist permanently to Vercel Blob cache so repeat taps cost $0
    if (process.env.BLOB_READ_WRITE_TOKEN) {
      put(cachePath, wavBytes, {
        access: "private",
        contentType: "audio/wav",
        addRandomSuffix: false,
      }).catch(() => {
        // Non-blocking cache write
      });
    }

    return new NextResponse(new Uint8Array(wavBytes), {
      status: 200,
      headers: {
        "Content-Type": "audio/wav",
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-TTS-Cache": "MISS",
        "X-TTS-Model": usedModel,
        "X-TTS-Persona": persona.id,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "TTS provider error";
    return NextResponse.json(
      { fallback: true, reason: "provider_error", message: msg },
      { status: 503 }
    );
  }
}
