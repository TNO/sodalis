import { describe, expect, it, vi } from "vitest";
import { PhononTtsHttpEngine } from "./PhononTtsHttpEngine.js";

const request = {
  sessionId: "session",
  speechId: "speech",
  text: "Stationsstraat 24",
  language: "nl-NL",
};

async function collect(engine: PhononTtsHttpEngine, signal = new AbortController().signal) {
  const chunks: Uint8Array[] = [];
  for await (const chunk of engine.synthesize(request, signal)) chunks.push(chunk);
  return chunks;
}

describe("Phonon TTS HTTP engine", () => {
  it.each(["Eva", "Thijs"])("streams 24 kHz PCM with the selected %s voice", async (voice) => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1]));
        controller.enqueue(new Uint8Array([2, 3, 4]));
        controller.close();
      },
    }), { headers: { "content-type": "audio/pcm" } }));
    const engine = new PhononTtsHttpEngine({ serverUrl: "http://phonon:8880", voice, fetch: fetcher });
    expect(await collect(engine)).toEqual([new Uint8Array([1, 2, 3, 4])]);
    expect(engine).toMatchObject({
      voiceId: voice, sampleRate: 24_000,
      mimeType: "audio/pcm;rate=24000;bits=16;channels=1;endianness=little",
    });
    expect(fetcher).toHaveBeenCalledWith(
      "http://phonon:8880/v1/audio/speech",
      expect.objectContaining({
        body: JSON.stringify({ input: "Stationsstraat 24", voice, response_format: "pcm" }),
      }),
    );
  });

  it("rejects unavailable voices, failed responses and malformed audio", async () => {
    expect(() => new PhononTtsHttpEngine({ serverUrl: "http://phonon:8880", voice: "unknown" }))
      .toThrow("voice");
    const failed = new PhononTtsHttpEngine({
      serverUrl: "http://phonon:8880", voice: "Eva",
      fetch: async () => new Response("voice unavailable", { status: 400 }),
    });
    await expect(collect(failed)).rejects.toThrow("HTTP 400");
    const malformed = new PhononTtsHttpEngine({
      serverUrl: "http://phonon:8880", voice: "Eva",
      fetch: async () => new Response(new Uint8Array([1]), { headers: { "content-type": "audio/pcm" } }),
    });
    await expect(collect(malformed)).rejects.toThrow("incomplete PCM");
    const empty = new PhononTtsHttpEngine({
      serverUrl: "http://phonon:8880", voice: "Eva",
      fetch: async () => new Response(new Uint8Array(), { headers: { "content-type": "audio/pcm" } }),
    });
    await expect(collect(empty)).rejects.toThrow("empty audio");
  });

  it("propagates cancellation and rejects a different voice before contacting the service", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const engine = new PhononTtsHttpEngine({ serverUrl: "http://phonon:8880", voice: "Eva", fetch: fetcher });
    const abort = new AbortController();
    abort.abort();
    await expect(collect(engine, abort.signal)).rejects.toThrow();
    await expect(async () => {
      for await (const _chunk of engine.synthesize({ ...request, voice: "Thijs" }, new AbortController().signal)) {}
    }).rejects.toThrow("voice");
    expect(fetcher).not.toHaveBeenCalled();
  });
});
