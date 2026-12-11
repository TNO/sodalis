import type { SpeechRequest } from "@sodalis/speech";
import { normalizeSpeechText } from "./speechTextNormalization.js";
import type { SpeechSynthesisEngine } from "./PiperTtsEngine.js";
import { PCM_24000_MIME_TYPE, readPcmStream } from "./pcmStream.js";

export const POCKET_TTS_PCM_MIME_TYPE = PCM_24000_MIME_TYPE;

export interface PocketTtsHttpEngineOptions {
  readonly serverUrl: string;
  readonly apiKey: string;
  readonly voice: string;
  readonly fetch?: typeof fetch;
}

export class PocketTtsHttpEngine implements SpeechSynthesisEngine {
  readonly mimeType = POCKET_TTS_PCM_MIME_TYPE;
  readonly sampleRate = 24_000;
  readonly voiceId: string;
  private readonly endpoint: string;
  private readonly apiKey: string;
  private readonly fetcher: typeof fetch;

  constructor(options: PocketTtsHttpEngineOptions) {
    const serverUrl = new URL(options.serverUrl);
    if (!["http:", "https:"].includes(serverUrl.protocol)) {
      throw new Error("Pocket TTS URL must use HTTP or HTTPS.");
    }
    if (!options.apiKey.trim()) {
      throw new Error("A Pocket TTS API key is required.");
    }
    if (!options.voice.trim()) {
      throw new Error("A Pocket TTS voice is required.");
    }
    this.endpoint = new URL("/v1/audio/speech", serverUrl).toString();
    this.apiKey = options.apiKey;
    this.voiceId = options.voice;
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  async *synthesize(
    request: SpeechRequest,
    signal: AbortSignal,
  ): AsyncIterable<Uint8Array> {
    signal.throwIfAborted();
    if (
      !["nl-NL", "nl-BE"].includes(request.language) ||
      (request.voice !== undefined && request.voice !== this.voiceId)
    ) {
      throw new Error("Pocket TTS does not support the requested language or voice.");
    }

    const response = await this.fetcher(this.endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        "content-type": "application/json",
        accept: "audio/pcm",
      },
      body: JSON.stringify({
        input: normalizeSpeechText(request.text, request.language),
        voice: this.voiceId,
        response_format: "pcm",
        seed: 42,
      }),
      signal,
    });
    signal.throwIfAborted();
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 500);
      throw new Error(
        `Pocket TTS returned HTTP ${response.status}${detail ? `: ${detail}` : "."}`,
      );
    }
    yield* readPcmStream(response, signal, "Pocket TTS");
  }
}
