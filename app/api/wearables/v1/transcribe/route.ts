import type { NextRequest } from "next/server";
import OpenAI from "openai";
import { isRateLimited } from "@/lib/adams-harness/rate-limit";
import { HttpError } from "@/lib/adams-harness/server-store";
import { getOpenAIApiKey } from "@/lib/openai-config";
import { preflight, respond } from "@/lib/wearables/http";
import { logEvent, requireDevice } from "@/lib/wearables/store";

export const OPTIONS = preflight;
export const runtime = "nodejs";

// 60 s of 16 kHz mono 16-bit PCM plus the WAV header.
const MAX_BYTES = 60 * 16_000 * 2 + 44;

/** POST /api/wearables/v1/transcribe — body is a WAV file; returns its text. */
export function POST(request: NextRequest) {
  return respond(request, async () => {
    const { device } = await requireDevice(request);
    if (isRateLimited(`wearable-stt:${device.id}`, 20, 60_000)) throw new HttpError(429, "Too many requests");
    if (Number(request.headers.get("content-length") || 0) > MAX_BYTES) throw new HttpError(413, "Recording too long");
    const audio = Buffer.from(await request.arrayBuffer());
    if (audio.length > MAX_BYTES) throw new HttpError(413, "Recording too long");
    if (audio.length < 44 || audio.toString("latin1", 0, 4) !== "RIFF" || audio.toString("latin1", 8, 12) !== "WAVE") {
      throw new HttpError(400, "Expected a WAV recording");
    }
    const apiKey = await getOpenAIApiKey();
    if (!apiKey) throw new HttpError(503, "Speech service is not configured");

    let text: string;
    try {
      const result = await new OpenAI({ apiKey }).audio.transcriptions.create({
        file: new File([audio], "dictation.wav", { type: "audio/wav" }),
        model: "whisper-1",
        language: "en",
      });
      text = result.text.trim();
    } catch (error) {
      console.error("Wearables transcription failed", { errorType: error instanceof Error ? error.name : "unknown" });
      throw new HttpError(502, "Speech service is unavailable");
    }
    await logEvent(device, "transcribe", { bytes: audio.length, chars: text.length });
    return { text };
  });
}
