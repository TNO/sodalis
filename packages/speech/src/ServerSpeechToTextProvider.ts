import type {
  SpeechAudioChunk,
  SpeechSessionId,
  SpeechToTextCapabilities,
  SpeechToTextEvent,
  SpeechToTextProvider,
  SpeechToTextSession,
  SpeechToTextSessionConfig,
  SpeechWordTimestamp,
} from "./index.js";

const SERVER_STT_CAPABILITIES: SpeechToTextCapabilities = {
  runtime: "server",
  languages: ["nl-NL", "en-US"],
  partialResults: true,
  inputAudioMimeTypes: [
    "audio/webm",
    "audio/ogg",
    "audio/wav",
    "audio/mp4",
    "audio/mpeg",
    "application/octet-stream",
  ],
};

type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

const PARTIAL_INTERVAL_MS = 1500;

interface EventQueue<T> {
  readonly iterable: AsyncIterable<T>;
  push(value: T): void;
  close(error?: unknown): void;
}

function createEventQueue<T>(): EventQueue<T> {
  const values: T[] = [];
  const waiters: Array<{
    resolve: (value: IteratorResult<T>) => void;
    reject: (error: unknown) => void;
  }> = [];
  let closed = false;
  let failure: unknown;

  return {
    iterable: {
      [Symbol.asyncIterator]() {
        return {
          next(): Promise<IteratorResult<T>> {
            if (values.length) {
              return Promise.resolve({
                value: values.shift() as T,
                done: false,
              });
            }
            if (failure !== undefined) return Promise.reject(failure);
            if (closed) return Promise.resolve({ value: undefined, done: true });
            return new Promise((resolve, reject) => {
              waiters.push({ resolve, reject });
            });
          },
          return(): Promise<IteratorResult<T>> {
            closed = true;
            return Promise.resolve({ value: undefined, done: true });
          },
        };
      },
    },
    push(value) {
      if (closed || failure !== undefined) return;
      const waiter = waiters.shift();
      if (waiter) waiter.resolve({ value, done: false });
      else values.push(value);
    },
    close(error) {
      if (closed || failure !== undefined) return;
      if (error !== undefined) {
        failure = error;
        for (const waiter of waiters.splice(0)) waiter.reject(error);
        return;
      }
      closed = true;
      for (const waiter of waiters.splice(0)) {
        waiter.resolve({ value: undefined, done: true });
      }
    },
  };
}

function errorFromResponse(response: Response, details: unknown): Error {
  const message =
    typeof details === "object" &&
    details !== null &&
    "error" in details &&
    typeof details.error === "string"
      ? details.error
      : `Speech server returned HTTP ${response.status}.`;
  return new Error(message);
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch (error) {
    throw new Error("Speech server returned an invalid JSON response.", {
      cause: error,
    });
  }
}

function readTranscript(value: unknown): string {
  if (
    typeof value !== "object" ||
    value === null ||
    !("text" in value) ||
    typeof value.text !== "string"
  ) {
    throw new Error("Speech server returned an invalid transcript.");
  }
  return value.text.trim();
}

function verifySessionResponse(
  value: unknown,
  expectedSessionId: SpeechSessionId,
): void {
  if (
    typeof value !== "object" ||
    value === null ||
    !("sessionId" in value) ||
    value.sessionId !== expectedSessionId
  ) {
    throw new Error("Speech server returned a mismatched session ID.");
  }
}

function copyToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function readWordAlignment(value: unknown): readonly SpeechWordTimestamp[] {
  if (
    typeof value !== "object" ||
    value === null ||
    !("wordTimestamps" in value) ||
    !Array.isArray(value.wordTimestamps)
  ) {
    throw new Error("Speech server returned invalid word alignment.");
  }
  const timestamps: SpeechWordTimestamp[] = [];
  let previousStart = -1;
  for (const timestamp of value.wordTimestamps) {
    if (
      typeof timestamp !== "object" ||
      timestamp === null ||
      !("word" in timestamp) ||
      typeof timestamp.word !== "string" ||
      !timestamp.word.trim() ||
      !("start" in timestamp) ||
      typeof timestamp.start !== "number" ||
      !("end" in timestamp) ||
      typeof timestamp.end !== "number" ||
      !Number.isFinite(timestamp.start) ||
      !Number.isFinite(timestamp.end) ||
      timestamp.start < 0 ||
      timestamp.end < timestamp.start ||
      timestamp.start < previousStart
    ) {
      throw new Error("Speech server returned invalid word alignment.");
    }
    previousStart = timestamp.start;
    timestamps.push({
      word: timestamp.word,
      start: timestamp.start,
      end: timestamp.end,
    });
  }
  return timestamps;
}

export interface ServerSpeechToTextProviderOptions {
  readonly baseUrl?: string;
  readonly fetch?: FetchLike;
  readonly now?: () => number;
  readonly onLatency?: (metric: SpeechToTextLatency) => void;
  readonly onPartialError?: (error: Error) => void;
}

export interface SpeechToTextLatency {
  readonly sessionId: SpeechSessionId;
  readonly type: "first-partial" | "final";
  readonly latencyMs: number;
}

export class ServerSpeechToTextProvider implements SpeechToTextProvider {
  readonly id = "server-whisper-cpp";
  readonly capabilities = SERVER_STT_CAPABILITIES;

  private readonly baseUrl: string;
  private readonly fetcher: FetchLike;
  private readonly now: () => number;
  private readonly onLatency: ServerSpeechToTextProviderOptions["onLatency"];
  private readonly onPartialError: ServerSpeechToTextProviderOptions["onPartialError"];

  constructor(options: ServerSpeechToTextProviderOptions = {}) {
    this.baseUrl = (options.baseUrl ?? "/api").replace(/\/+$/, "");
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.now = options.now ?? (() => performance.now());
    this.onLatency = options.onLatency;
    this.onPartialError = options.onPartialError;
  }

  async alignAudio(
    sourceText: string,
    language: string,
    audio: Blob,
    signal: AbortSignal,
  ): Promise<readonly SpeechWordTimestamp[]> {
    signal.throwIfAborted();
    const form = new FormData();
    form.append("sourceText", sourceText);
    form.append("language", language);
    form.append("audio", audio, "speech.wav");
    const response = await this.fetcher(`${this.baseUrl}/speech/stt/align`, {
      method: "POST",
      body: form,
      signal,
    });
    let details: unknown;
    try {
      details = await readJson(response);
    } catch (error) {
      if (response.ok) throw error;
      details = undefined;
    }
    signal.throwIfAborted();
    if (!response.ok) throw errorFromResponse(response, details);
    return readWordAlignment(details);
  }

  async createSession(
    config: SpeechToTextSessionConfig,
  ): Promise<SpeechToTextSession> {
    config.signal.throwIfAborted();
    const path = `${this.baseUrl}/speech/stt/sessions`;
    const fetcher = this.fetcher;
    const now = this.now;
    const onLatency = this.onLatency;
    const onPartialError = this.onPartialError;
    const sessionEndpoint = `${path}/${encodeURIComponent(config.sessionId)}`;
    const cancelRemote = async () => {
      try {
        const response = await fetcher(sessionEndpoint, { method: "DELETE" });
        if (!response.ok) {
          const details = await readJson(response);
          throw errorFromResponse(response, details);
        }
      } catch (error) {
        console.error(
          `Unable to cancel speech session "${config.sessionId}":`,
          error,
        );
      }
    };
    let response: Response;
    try {
      response = await fetcher(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sessionId: config.sessionId,
          language: config.language,
        }),
        signal: config.signal,
      });
    } catch (error) {
      await cancelRemote();
      throw error;
    }
    let details: unknown;
    try {
      details = await readJson(response);
      if (response.ok) verifySessionResponse(details, config.sessionId);
    } catch (error) {
      if (response.ok || config.signal.aborted) await cancelRemote();
      throw error;
    }
    if (!response.ok) throw errorFromResponse(response, details);
    const created = (typeof details === "object" && details !== null
      ? details : {}) as Record<string, unknown>;
    // Streaming servers advertise how often to poll; poll them on a timer.
    const streamingPollMs = typeof created.partialIntervalMs === "number" &&
        created.partialIntervalMs > 0
      ? created.partialIntervalMs : undefined;
    const recognizer = typeof created.provider === "string" &&
        typeof created.cloud === "boolean"
      ? { provider: created.provider, cloud: created.cloud } : undefined;
    if (config.signal.aborted) {
      await cancelRemote();
      config.signal.throwIfAborted();
    }

    const queue = createEventQueue<SpeechToTextEvent>();
    let finished = false;
    let cancelled = false;
    let firstAudioAt: number | undefined;
    let lastPartialAt: number | undefined;
    let partialPromise: Promise<void> | undefined;
    let partialController: AbortController | undefined;
    let reportedFirstPartial = false;
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    const stopPolling = () => {
      if (pollTimer !== undefined) clearInterval(pollTimer);
      pollTimer = undefined;
    };
    const requestPartial = () => {
      if (partialPromise || finished || cancelled) return;
      lastPartialAt = now();
      const controller = new AbortController();
      partialController = controller;
      partialPromise = (async () => {
        const response = await fetcher(`${sessionEndpoint}/partial`, {
          method: "POST", signal: controller.signal,
        });
        const result = await readJson(response);
        if (!response.ok) throw errorFromResponse(response, result);
        const text = readTranscript(result);
        if (!finished && !cancelled && text) {
          queue.push({ type: "partial", text, sessionId: config.sessionId });
          if (!reportedFirstPartial) {
            reportedFirstPartial = true;
            onLatency?.({
              sessionId: config.sessionId,
              type: "first-partial",
              latencyMs: Math.max(0, now() - firstAudioAt!),
            });
          }
        }
      })().catch((error: unknown) => {
        if (!controller.signal.aborted && !cancelled) {
          const normalized = error instanceof Error ? error : new Error(String(error));
          if (onPartialError) onPartialError(normalized);
          else console.error("Interim speech recognition failed:", normalized);
        }
      }).finally(() => {
        partialPromise = undefined;
        if (partialController === controller) partialController = undefined;
      });
    };
    const cancelOnAbort = () => {
      if (cancelled) return;
      cancelled = true;
      partialController?.abort(config.signal.reason);
      stopPolling();
      queue.close(
        config.signal.reason ??
          new DOMException("Speech session was cancelled.", "AbortError"),
      );
      void cancelRemote();
    };
    config.signal.addEventListener("abort", cancelOnAbort, { once: true });
    if (config.signal.aborted) {
      cancelOnAbort();
      config.signal.throwIfAborted();
    }

    const ensureNotAborted = () => {
      config.signal.throwIfAborted();
    };
    const ensureActive = () => {
      ensureNotAborted();
      if (finished) throw new Error("Speech input has already finished.");
    };

    return {
      id: config.sessionId,
      ...(recognizer ? { recognizer } : {}),
      events: queue.iterable,
      async writeAudio(chunk: SpeechAudioChunk) {
        ensureActive();
        if (!chunk.data.byteLength) return;
        const audioResponse = await fetcher(
          `${path}/${encodeURIComponent(config.sessionId)}/audio`,
          {
            method: "POST",
            headers: { "content-type": chunk.mimeType },
            body: new Blob([copyToArrayBuffer(chunk.data)], {
              type: chunk.mimeType,
            }),
            signal: config.signal,
          },
        );
        const details = await readJson(audioResponse);
        if (!audioResponse.ok) throw errorFromResponse(audioResponse, details);
        ensureActive();
        const uploadedAt = now();
        firstAudioAt ??= uploadedAt;
        if (streamingPollMs !== undefined) {
          pollTimer ??= setInterval(requestPartial, streamingPollMs);
        } else if (uploadedAt - (lastPartialAt ?? firstAudioAt) >= PARTIAL_INTERVAL_MS) {
          requestPartial();
        }
      },
      async finish(speechEndTimestampMs) {
        ensureActive();
        finished = true;
        stopPolling();
        partialController?.abort();
        const speechEndedAtMs = speechEndTimestampMs ?? now();
        try {
          ensureNotAborted();
          const finishResponse = await fetcher(
            `${path}/${encodeURIComponent(config.sessionId)}/finish`,
            { method: "POST", signal: config.signal },
          );
          const details = await readJson(finishResponse);
          if (!finishResponse.ok) {
            throw errorFromResponse(finishResponse, details);
          }
          ensureNotAborted();
          const event: SpeechToTextEvent = {
            type: "final",
            text: readTranscript(details),
            sessionId: config.sessionId,
          };
          if (!config.signal.aborted && !cancelled) {
            queue.push(event);
            onLatency?.({
              sessionId: config.sessionId,
              type: "final",
              latencyMs: Math.max(0, now() - speechEndedAtMs),
            });
          }
          queue.close();
        } catch (error) {
          queue.close(error);
          throw error;
        } finally {
          config.signal.removeEventListener("abort", cancelOnAbort);
        }
      },
    };
  }
}
