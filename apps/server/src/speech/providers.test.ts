import { describe, expect, it } from "vitest";
import { createSpeechProviders } from "./providers.js";
import { isStreamingEngine } from "./StreamingRecognition.js";

describe("speech provider selection", () => {
  it("defaults to Phonon Eva and selects the configured male voice", () => {
    expect(createSpeechProviders({ STT_PROVIDER: "mock" }).tts).toMatchObject({
      voiceId: "Eva", sampleRate: 24_000,
    });
    expect(createSpeechProviders({
      STT_PROVIDER: "mock", TTS_PROVIDER: "phonon", PHONON_TTS_VOICE: "Thijs",
    }).tts.voiceId).toBe("Thijs");
    expect(() => createSpeechProviders({
      STT_PROVIDER: "mock", TTS_PROVIDER: "phonon", PHONON_TTS_VOICE: "unknown",
    })).toThrow("voice");
  });
  it("selects STT and TTS independently and provides deterministic mocks", async () => {
    const { stt, tts } = createSpeechProviders({
      STT_PROVIDER: "mock",
      TTS_PROVIDER: "mock",
    });
    const signal = new AbortController().signal;
    if (isStreamingEngine(stt)) throw new Error("The mock STT provider must buffer audio.");
    await expect(stt.transcribe({
      audio: new Uint8Array([1]), mimeType: "audio/wav", language: "nl-NL", signal,
    })).resolves.toEqual({ text: "Dit is een test." });
    const chunks: Uint8Array[] = [];
    for await (const chunk of tts.synthesize({
      sessionId: "s", speechId: "t", language: "nl-NL", text: "Hallo",
    }, signal)) chunks.push(chunk);
    expect(chunks).toEqual([new Uint8Array([0, 0, 0, 0])]);
  });

  it("requires settings for selected providers without fallback", () => {
    expect(() => createSpeechProviders({
      STT_PROVIDER: "whisper-cpp", TTS_PROVIDER: "mock",
    })).toThrow("WHISPER_CPP_URL");
    expect(() => createSpeechProviders({
      STT_PROVIDER: "mock", TTS_PROVIDER: "piper",
    })).toThrow("PIPER_MODEL_PATH");
    expect(() => createSpeechProviders({
      STT_PROVIDER: "mock", TTS_PROVIDER: "piper-http",
    })).toThrow("PIPER_HTTP_URL");
    expect(() => createSpeechProviders({
      STT_PROVIDER: "mock", TTS_PROVIDER: "pocket-http",
    })).toThrow("POCKET_TTS_URL");
    expect(() => createSpeechProviders({
      STT_PROVIDER: "mock",
      TTS_PROVIDER: "pocket-http",
      POCKET_TTS_URL: "http://127.0.0.1:8094",
    })).toThrow("POCKET_TTS_API_KEY");
    expect(() => createSpeechProviders({
      STT_PROVIDER: "azure", TTS_PROVIDER: "mock",
    })).toThrow("AZURE_STT_ENDPOINT");
    expect(() => createSpeechProviders({
      STT_PROVIDER: "whistle", TTS_PROVIDER: "mock",
    })).toThrow("WHISTLE_URL");
    expect(() => createSpeechProviders({
      STT_PROVIDER: "parakeet-tdt", TTS_PROVIDER: "mock",
    })).toThrow("PARAKEET_TDT_URL");
    expect(() => createSpeechProviders({
      STT_PROVIDER: "omlx", TTS_PROVIDER: "mock",
    })).toThrow("OMLX_STT_URL");
    expect(() => createSpeechProviders({
      STT_PROVIDER: "omlx", OMLX_STT_URL: "http://omlx:8000/v1", TTS_PROVIDER: "mock",
    })).toThrow("OMLX_STT_MODEL");
    expect(() => createSpeechProviders({
      STT_PROVIDER: "mock", TTS_PROVIDER: "azure",
    })).toThrow("AZURE_TTS_URL");
  });

  it("selects Azure TTS only when its HTTPS endpoint, key and voice are explicit", () => {
    const { tts } = createSpeechProviders({
      STT_PROVIDER: "mock",
      TTS_PROVIDER: "azure",
      AZURE_TTS_URL: "https://westeurope.tts.speech.microsoft.com/cognitiveservices/v1",
      AZURE_TTS_KEY: "test-key",
      AZURE_TTS_VOICE: "nl-NL-ColetteNeural",
    });
    expect(tts.voiceId).toBe("nl-NL-ColetteNeural");
    expect(() => createSpeechProviders({
      STT_PROVIDER: "mock",
      TTS_PROVIDER: "azure",
      AZURE_TTS_URL: "http://westeurope.tts.speech.microsoft.com/cognitiveservices/v1",
      AZURE_TTS_KEY: "test-key",
      AZURE_TTS_VOICE: "nl-NL-ColetteNeural",
    })).toThrow("HTTPS");
  });

  it("selects Pocket TTS only with its explicit local endpoint, key, and voice", () => {
    const { tts } = createSpeechProviders({
      STT_PROVIDER: "mock",
      TTS_PROVIDER: "pocket-http",
      POCKET_TTS_URL: "http://host.docker.internal:8094",
      POCKET_TTS_API_KEY: "test-key",
      POCKET_TTS_VOICE: "piper-female-nl-reference",
    });
    expect(tts).toMatchObject({
      voiceId: "piper-female-nl-reference",
      sampleRate: 24_000,
      mimeType:
        "audio/pcm;rate=24000;bits=16;channels=1;endianness=little",
    });
  });

  it("selects Azure real-time STT only with its own explicit endpoint and key", () => {
    const azureSttEndpoint = "https://soladis-foundry.cognitiveservices.azure.com/";
    const { stt } = createSpeechProviders({
      STT_PROVIDER: "azure",
      TTS_PROVIDER: "mock",
      AZURE_STT_ENDPOINT: azureSttEndpoint,
      AZURE_STT_KEY: "stt-key",
    });
    expect(stt).toMatchObject({ provider: "azure", cloud: true });
    expect(() => createSpeechProviders({
      STT_PROVIDER: "azure",
      TTS_PROVIDER: "mock",
      AZURE_STT_ENDPOINT: azureSttEndpoint,
      AZURE_TTS_KEY: "tts-key",
    })).toThrow("AZURE_STT_KEY");
    expect(createSpeechProviders({
      PARAKEET_TDT_URL: "http://parakeet-tdt:8080",
      TTS_PROVIDER: "mock",
      AZURE_STT_ENDPOINT: azureSttEndpoint,
      AZURE_STT_KEY: "stt-key",
    }).stt).not.toHaveProperty("cloud");
  });
});
