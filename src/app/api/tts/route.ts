import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI, Modality } from "@google/genai";
import { get, put } from "@vercel/blob";
import { z } from "zod";
import { getAuthenticatedSession } from "@/lib/api-auth";
import { normalizeGeminiAudioToWav } from "@/lib/audio-pcm";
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

// Audio extraction & sensory-safe WAV normalization lives in `@/lib/audio-pcm`.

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
    let audioMimeType: string | undefined;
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
        const inlineData =
          part && "inlineData" in part ? part.inlineData : undefined;
        if (inlineData?.data) {
          base64Audio = inlineData.data;
          audioMimeType = inlineData.mimeType;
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

    const rawBytes = Buffer.from(base64Audio, "base64");
    const normalized = normalizeGeminiAudioToWav(rawBytes, audioMimeType);
    const wavBytes = normalized.buffer;

    // 3. Persist permanently to Vercel Blob cache so repeat taps cost $0
    if (process.env.BLOB_READ_WRITE_TOKEN) {
      put(cachePath, wavBytes, {
        access: "private",
        contentType: normalized.contentType,
        addRandomSuffix: false,
      }).catch(() => {
        // Non-blocking cache write
      });
    }

    return new NextResponse(new Uint8Array(wavBytes), {
      status: 200,
      headers: {
        "Content-Type": normalized.contentType,
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-TTS-Cache": "MISS",
        "X-TTS-Model": usedModel,
        "X-TTS-Persona": persona.id,
        "X-TTS-Stripped-Chunks": normalized.strippedMetadataChunks.join(",") || "none",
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
