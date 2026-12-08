import fs from "fs";
import { GoogleGenAI } from "@google/genai";

export interface MultimodalJudgeResult {
  warmth: number;
  ukNaturalness: number;
  sensorySafety: number;
  phonicsPurity: number;
  childClarity: number;
  rationale: string;
}

/**
 * Optional Multimodal Audio Judge: when GEMINI_API_KEY is configured, sends the
 * actual synthesized WAV clip to Gemini for a 5-axis clinical AAC evaluation.
 */
export async function judgeAudioWithGemini(params: {
  wavPath: string;
  expectedText: string;
  context: string;
  isPurePhoneme?: boolean;
}): Promise<MultimodalJudgeResult | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const wavBase64 = fs.readFileSync(params.wavPath).toString("base64");
    const prompt = `You are a UK Speech and Language Therapist (SLT) evaluating an AAC communication & phonics voice for an 8-year-old non-verbal autistic child.
Listen carefully to the attached audio clip.
Expected text: "${params.expectedText}"
Context: "${params.context}" (pure phoneme mode: ${Boolean(params.isPurePhoneme)})

Score each axis from 1.0 to 5.0 (decimals allowed):
- warmth: How warm, human, empathetic, and non-robotic does the voice sound?
- ukNaturalness: How natural and authentic is the British English cadence?
- sensorySafety: Is the pacing calm, gentle, and free of startling volume spikes or harshness?
- phonicsPurity: If pure phoneme/phonics, does it avoid letter-names ("ess"/"see") and harsh schwa ("buh")? (Score 5.0 if non-phonics and clearly articulated.)
- childClarity: How easy is it for an 8-year-old child and caregivers to understand immediately?

Return ONLY valid JSON: {"warmth": number, "ukNaturalness": number, "sensorySafety": number, "phonicsPurity": number, "childClarity": number, "rationale": "short 1-sentence SLT observation"}`;

    const response = await ai.models.generateContent({
      model: process.env.GEMINI_JUDGE_MODEL || "gemini-4-hydrogen",
      contents: [
        {
          role: "user",
          parts: [
            { text: prompt },
            { inlineData: { mimeType: "audio/wav", data: wavBase64 } },
          ],
        },
      ],
      config: {
        responseMimeType: "application/json",
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) return null;
    const parsed = JSON.parse(rawText) as MultimodalJudgeResult;
    return parsed;
  } catch {
    return null;
  }
}
