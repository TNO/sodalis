import { describe, expect, it, vi } from "vitest";
import { createSpeechApp } from "./app.js";
import { OmlxSttHttpEngine } from "./OmlxSttHttpEngine.js";

describe("oMLX speech recognition", () => {
  it("transcribes a browser recording through the speech session API", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ text: "  Goedemorgen.  " }),
    );
    const app = createSpeechApp(new OmlxSttHttpEngine({
      serverUrl: "http://omlx:8000/v1", model: "parakeet-tdt-0.6b-v3", fetch: fetcher,
    }));
    expect((await app.request("/api/speech/stt/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId: "test", language: "nl-NL" }),
    })).status).toBe(201);
    expect((await app.request("/api/speech/stt/sessions/test/audio", {
      method: "POST", headers: { "content-type": "audio/webm" }, body: new Uint8Array([1, 2]),
    })).status).toBe(200);
    const response = await app.request("/api/speech/stt/sessions/test/finish", { method: "POST" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ text: "Goedemorgen." });
    const [url, options] = fetcher.mock.calls[0] ?? [];
    expect(String(url)).toBe("http://omlx:8000/v1/audio/transcriptions");
    const form = options?.body as FormData;
    expect(form.get("model")).toBe("parakeet-tdt-0.6b-v3");
    expect(form.get("language")).toBe("nl");
    expect(form.get("response_format")).toBe("json");
    const audio = form.get("file");
    expect(audio).toBeInstanceOf(File);
    expect((audio as File).name).toBe("speech.webm");
    expect(Array.from(new Uint8Array(await (audio as File).arrayBuffer()))).toEqual([1, 2]);
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  });

  it("surfaces provider errors, invalid transcripts and unsupported languages", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ detail: "Model unavailable." }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ result: "missing" }))
      .mockResolvedValueOnce(new Response("not JSON", { status: 502 }));
    const engine = new OmlxSttHttpEngine({
      serverUrl: "http://omlx:8000/v1/", model: "parakeet-tdt-0.6b-v3", fetch: fetcher,
    });
    const request = {
      audio: new Uint8Array([1]), mimeType: "audio/wav",
      signal: new AbortController().signal,
    };
    await expect(engine.transcribe({ ...request, language: "fr-FR" })).rejects.toThrow("does not support");
    await expect(engine.transcribe({ ...request, language: "nl-NL" })).rejects.toThrow("Model unavailable");
    await expect(engine.transcribe({ ...request, language: "nl-NL" })).rejects.toThrow("invalid transcript");
    await expect(engine.transcribe({ ...request, language: "en-US" })).rejects.toThrow("HTTP 502");
    const controller = new AbortController();
    controller.abort();
    await expect(engine.transcribe({ ...request, language: "nl-NL", signal: controller.signal }))
      .rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("propagates cancellation to an in-flight request", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation((_url, options) =>
      new Promise((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () => reject(options.signal?.reason));
      }));
    const engine = new OmlxSttHttpEngine({
      serverUrl: "http://omlx:8000/v1", model: "parakeet", fetch: fetcher,
    });
    const controller = new AbortController();
    const pending = engine.transcribe({
      audio: new Uint8Array([1]), mimeType: "audio/webm", language: "nl-NL",
      signal: controller.signal,
    });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});
