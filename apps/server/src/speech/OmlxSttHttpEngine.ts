import type {
  SpeechRecognitionEngine,
  SpeechRecognitionRequest,
  SpeechRecognitionResult,
} from "./WhisperCppHttpEngine.js";

export interface OmlxSttHttpEngineOptions {
  readonly serverUrl: string;
  readonly model: string;
  readonly fetch?: typeof fetch;
}

const FILENAMES: Readonly<Record<string, string>> = {
  "audio/webm": "speech.webm",
  "audio/ogg": "speech.ogg",
  "audio/wav": "speech.wav",
  "audio/mp4": "speech.m4a",
  "audio/mpeg": "speech.mp3",
  "application/octet-stream": "speech.webm",
};

export class OmlxSttHttpEngine implements SpeechRecognitionEngine {
  private readonly endpoint: URL;
  private readonly model: string;
  private readonly fetcher: typeof fetch;

  constructor(options: OmlxSttHttpEngineOptions) {
    const base = new URL(options.serverUrl);
    if (!["http:", "https:"].includes(base.protocol) || base.username || base.password ||
        base.search || base.hash) {
      throw new Error("OMLX_STT_URL must be an HTTP(S) base URL without credentials, query, or fragment.");
    }
    if (!options.model.trim()) throw new Error("Set OMLX_STT_MODEL.");
    if (!base.pathname.endsWith("/")) base.pathname += "/";
    this.endpoint = new URL("audio/transcriptions", base);
    this.model = options.model.trim();
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  async transcribe(request: SpeechRecognitionRequest): Promise<SpeechRecognitionResult> {
    request.signal.throwIfAborted();
    const language = { "nl-nl": "nl", "en-us": "en" }[request.language.toLowerCase()];
    if (!language) throw new Error(`oMLX does not support "${request.language}".`);

    const audio = new ArrayBuffer(request.audio.byteLength);
    new Uint8Array(audio).set(request.audio);
    const form = new FormData();
    form.append("file", new Blob([audio], { type: request.mimeType }),
      FILENAMES[request.mimeType] ?? "speech.webm");
    form.append("model", this.model);
    form.append("language", language);
    form.append("response_format", "json");
    const response = await this.fetcher(this.endpoint, {
      method: "POST", body: form, signal: request.signal,
    });
    const raw = await response.text();
    let payload: unknown;
    try {
      payload = JSON.parse(raw);
    } catch {
      if (!response.ok) throw new Error(`oMLX returned HTTP ${response.status}.`);
      throw new Error("oMLX returned an invalid JSON response.");
    }
    if (!response.ok) {
      const detail = typeof payload === "object" && payload !== null &&
        "detail" in payload && typeof payload.detail === "string" ? `: ${payload.detail}` : "";
      throw new Error(`oMLX returned HTTP ${response.status}${detail}`);
    }
    if (typeof payload !== "object" || payload === null ||
        !("text" in payload) || typeof payload.text !== "string") {
      throw new Error("oMLX returned an invalid transcript.");
    }
    return { text: payload.text.trim() };
  }
}
