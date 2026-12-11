import type { SpeechRequest } from "@sodalis/speech";
import type { SpeechSynthesisEngine } from "./PiperTtsEngine.js";
import { PCM_24000_MIME_TYPE, readPcmStream } from "./pcmStream.js";

export class PhononTtsHttpEngine implements SpeechSynthesisEngine {
  readonly mimeType = PCM_24000_MIME_TYPE;
  readonly sampleRate = 24_000;
  readonly voiceId: string;
  private readonly endpoint: string;
  private readonly fetcher: typeof fetch;

  constructor(options: { serverUrl: string; voice: string; fetch?: typeof fetch }) {
    const url = new URL(options.serverUrl);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
      throw new Error("Phonon TTS URL must be an HTTP(S) URL without credentials.");
    }
    if (options.voice !== "Eva" && options.voice !== "Thijs") {
      throw new Error("Phonon TTS voice must be Eva or Thijs.");
    }
    this.endpoint = new URL("/v1/audio/speech", url).toString();
    this.voiceId = options.voice;
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  async *synthesize(request: SpeechRequest, signal: AbortSignal): AsyncIterable<Uint8Array> {
    signal.throwIfAborted();
    if (!["nl-NL", "nl-BE"].includes(request.language) ||
        (request.voice !== undefined && request.voice !== this.voiceId)) {
      throw new Error("Phonon TTS does not support the requested language or voice.");
    }
    const response = await this.fetcher(this.endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "audio/pcm" },
      body: JSON.stringify({ input: request.text, voice: this.voiceId, response_format: "pcm" }),
      signal,
    });
    signal.throwIfAborted();
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 500);
      throw new Error(`Phonon TTS returned HTTP ${response.status}${detail ? `: ${detail}` : "."}`);
    }
    yield* readPcmStream(response, signal, "Phonon TTS");
  }
}
