import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseEnv } from "node:util";
import { describe, expect, it } from "vitest";
import {
  resolveStack, serviceNamePrefix, validateHomeSimulatorCheckout,
} from "./stack-config.js";

const simulatorRoot = "/srv/home_simulator";
const base = {
  STT_PROVIDER: "whisper-cpp",
  TTS_PROVIDER: "piper",
  LLM_PROVIDER: "mock",
  HOME_PROVIDER: "simulator",
  HOME_ADMIN_UI: "1",
  HOME_SIMULATOR_ROOT: simulatorRoot,
};
// The flag off: the Home Assistant simulator is not selected, so Neo4j and SQLite apply.
const flagOff = {
  STT_PROVIDER: "whisper-cpp",
  TTS_PROVIDER: "piper",
  LLM_PROVIDER: "mock",
  HOME_PROVIDER: "external-api",
  HOME_API_URL: "http://home.test",
};

describe("development stack selection", () => {
  it("configures an explicit simulator rule file without exposing it to other services", () => {
    const selected = resolveStack({
      ...base, COMPANION_HARNESS: "pi", COMPANION_RULES_FILE: "/srv/demo/rules.json",
    });

    expect(selected.environment).toMatchObject({
      COMPANION_RULES_SOURCE: "/srv/demo/rules.json",
      COMPANION_RULES_FILE: "/data/rules/config.json",
      COMPANION_RULES_DB: "/data/rules-state/rules.sqlite",
    });
    expect(() => resolveStack({ ...base, COMPANION_RULES_FILE: "rules.json" })).toThrow(/absolute/);
    expect(() => resolveStack({ ...base, COMPANION_RULES_FILE: "/srv/demo/rules.json" })).toThrow(/COMPANION_HARNESS/);
    expect(() => resolveStack({
      ...flagOff, COMPANION_HARNESS: "pi", COMPANION_RULES_FILE: "/srv/demo/rules.json",
    })).toThrow(/HOME_PROVIDER/);
    expect(resolveStack(base).environment.COMPANION_RULES_SOURCE).toBe("");
  });

  it("only enables a synthetic recording fixture explicitly outside production", () => {
    const settings = { ...base, COMPANION_HARNESS: "pi", COMPANION_RULES_FILE: "/srv/demo/rules.json" };
    const selected = resolveStack({ ...settings, COMPANION_RECORDING_STATE_DIR: "/srv/demo/state" });
    expect(selected.environment).toMatchObject({
      COMPANION_RECORDING_STATE_SOURCE: "/srv/demo/state",
      COMPANION_RECORDING_STATE_FILE: "/data/recording/state.json",
    });
    expect(() => resolveStack({ ...settings, NODE_ENV: "production", COMPANION_RECORDING_STATE_DIR: "/srv/demo/state" }))
      .toThrow(/production/);
    expect(() => resolveStack({ ...base, COMPANION_RECORDING_STATE_DIR: "/srv/demo/state" }))
      .toThrow(/COMPANION_RULES_FILE/);
    expect(() => resolveStack({ ...settings, COMPANION_RECORDING_STATE_DIR: "relative" })).toThrow(/absolute/);
  });

  it("enables local development memory without consent while respecting explicit settings", () => {
    const local = resolveStack({ ...base, SODALIS_PROVIDER_MODE: "local" }).environment;
    expect(local).toMatchObject({
      MEMORY_ENABLED: "true",
      MEMORY_REQUIRE_CONSENT: "false",
      MEMORY_EMBED_BASE_URL: "http://host.docker.internal:11434/v1",
      MEMORY_EMBED_MODEL: "qwen3-embedding:0.6b",
      MEMORY_GATE_PROVIDER: "pass-through",
      MEMORY_EXTRACT_BASE_URL: "http://host.docker.internal:11434/v1",
      MEMORY_EXTRACT_MODEL: "qwen3:14b",
      MEMORY_EXTRACT_EXTRA_BODY: '{"reasoning_effort":"none"}',
    });
    const overridden = resolveStack({
      ...base, SODALIS_PROVIDER_MODE: "local",
      MEMORY_ENABLED: "false", MEMORY_REQUIRE_CONSENT: "true",
      MEMORY_EMBED_MODEL: "custom-embed", MEMORY_GATE_PROVIDER: "openai-compatible",
      MEMORY_EXTRACT_MODEL: "custom-extract",
    }).environment;
    expect(overridden).toMatchObject({
      MEMORY_ENABLED: "false", MEMORY_REQUIRE_CONSENT: "true",
      MEMORY_EMBED_MODEL: "custom-embed", MEMORY_GATE_PROVIDER: "openai-compatible",
      MEMORY_EXTRACT_MODEL: "custom-extract",
    });
    expect(resolveStack({ ...base, SODALIS_PROVIDER_MODE: "local", NODE_ENV: "production" })
      .environment.MEMORY_ENABLED).toBeUndefined();
    expect(resolveStack(base).environment.MEMORY_ENABLED).toBeUndefined();
  });

  it("passes the configured preferred name through to the AI service", () => {
    const selected = resolveStack({ ...base, COMPANION_HARNESS: "pi", COMPANION_USER_NAME: "Alex" });
    expect(selected.environment.COMPANION_USER_NAME).toBe("Alex");
  });

  it("loads stack configuration without initializing SQLite", () => {
    const result = spawnSync(process.execPath, [
      "--import", "tsx", "--input-type=module", "-e", "await import('./scripts/stack-config.ts')",
    ], { cwd: resolve(import.meta.dirname, ".."), encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(result.stderr).not.toContain("SQLite is an experimental feature");
  });

  it("selects oMLX STT without starting a Parakeet container, including in local mode", () => {
    const settings = {
      ...base, STT_PROVIDER: "omlx", OMLX_STT_URL: "http://host.docker.internal:8000/v1",
      OMLX_STT_MODEL: "parakeet-tdt-0.6b-v3",
    };
    for (const mode of ["", "local"]) {
      const selected = resolveStack({ ...settings, SODALIS_PROVIDER_MODE: mode });
      expect(selected.profiles).not.toContain("parakeet-tdt");
      expect(selected.environment).toMatchObject({
        STT_PROVIDER: "omlx",
        OMLX_STT_URL: "http://host.docker.internal:8000/v1",
        OMLX_STT_MODEL: "parakeet-tdt-0.6b-v3",
      });
    }
    const localWithPreviousParakeet = resolveStack({
      ...settings, SODALIS_PROVIDER_MODE: "local", PARAKEET_TDT_URL: "http://old-parakeet:8080",
    });
    expect(localWithPreviousParakeet.environment.PARAKEET_TDT_URL).toBe("");
    expect(() => resolveStack({ ...settings, OMLX_STT_URL: "" })).toThrow("OMLX_STT_URL");
    expect(() => resolveStack({ ...settings, OMLX_STT_MODEL: "" })).toThrow("OMLX_STT_MODEL");
    expect(() => resolveStack({ ...settings, OMLX_STT_URL: "http://user:pass@example.com" }))
      .toThrow("OMLX_STT_URL");
    expect(() => resolveStack({ ...settings, OMLX_STT_URL: "http://omlx:8000/v1?query=1" }))
      .toThrow("OMLX_STT_URL");
    expect(resolveStack({ ...base, OMLX_STT_URL: "http://omlx:8000/v1" })
      .environment.OMLX_STT_URL).toBe("");
  });

  it("switches between local and Azure providers without forwarding inactive settings", () => {
    const shared = {
      ...base,
      STT_PROVIDER: "azure",
      TTS_PROVIDER: "azure",
      LLM_PROVIDER: "azure",
      LLM_BASE_URL: "http://host.docker.internal:8000/v1",
      LLM_MODEL: "local-model",
      AZURE_STT_ENDPOINT: "https://example.cognitiveservices.azure.com/",
      AZURE_STT_KEY: "stt-secret",
      AZURE_TTS_URL: "https://example.cognitiveservices.azure.com/",
      AZURE_TTS_KEY: "tts-secret",
      AZURE_TTS_VOICE: "nl-NL-ColetteNeural",
      AZURE_LLM_URL: "https://example.openai.azure.com/openai/v1",
      AZURE_LLM_KEY: "llm-secret",
      AZURE_LLM_DEPLOYMENT: "deployment",
      MEMORY_EXTRACT_PROVIDER: "azure",
      OMLX_STT_URL: "http://omlx:8000/v1",
      OMLX_STT_MODEL: "parakeet",
      WHISPER_CPP_URL: "http://whisper.test",
      PIPER_HTTP_URL: "http://piper.test",
    };
    const local = resolveStack({ ...shared, SODALIS_PROVIDER_MODE: "LOCAL" });
    expect(local.profiles).toEqual(["parakeet-tdt", "phonon", "home-simulator"]);
    expect(local.environment).toMatchObject({
      STT_PROVIDER: "parakeet-tdt", TTS_PROVIDER: "phonon",
      LLM_PROVIDER: "openai-compatible", LLM_MODEL: "local-model",
      LLM_BASE_URL: "http://host.docker.internal:8000/v1",
      MEMORY_EXTRACT_PROVIDER: "openai-compatible",
      AZURE_STT_ENDPOINT: "", AZURE_STT_KEY: "",
      AZURE_TTS_URL: "", AZURE_TTS_KEY: "", AZURE_TTS_VOICE: "",
      AZURE_LLM_URL: "", AZURE_LLM_KEY: "", AZURE_LLM_DEPLOYMENT: "",
      WHISPER_CPP_URL: "", PIPER_HTTP_URL: "",
      OMLX_STT_URL: "", OMLX_STT_MODEL: "",
    });

    const azure = resolveStack({ ...shared, SODALIS_PROVIDER_MODE: "azure" });
    expect(azure.profiles).toEqual(["home-simulator"]);
    expect(azure.environment).toMatchObject({
      STT_PROVIDER: "azure", TTS_PROVIDER: "azure", LLM_PROVIDER: "azure",
      AZURE_STT_KEY: "stt-secret", AZURE_TTS_KEY: "tts-secret", AZURE_LLM_KEY: "llm-secret",
      WHISPER_CPP_URL: "", PIPER_HTTP_URL: "",
      LLM_BASE_URL: "", LLM_MODEL: "",
      OMLX_STT_URL: "", OMLX_STT_MODEL: "",
    });
    expect(() => resolveStack({ ...shared, SODALIS_PROVIDER_MODE: "azure", AZURE_TTS_KEY: "" }))
      .toThrow("AZURE_TTS_KEY");
    expect(() => resolveStack({ ...base, SODALIS_PROVIDER_MODE: "typo" }))
      .toThrow("SODALIS_PROVIDER_MODE");
  });

  it("maps explicit companion data settings to the AI container without copying its source", () => {
    const selected = resolveStack({
      ...flagOff, COMPANION_HARNESS: "pi",
      HOME_GRAPH_URL: "bolt://host.docker.internal:7687",
      HOME_GRAPH_PASSWORD: "test", HOME_GRAPH_SCOPE: "test-scope",
      HOME_DATA_SQLITE_FILE: "/srv/simulator/timeseries.sqlite",
      HOME_DATA_SQLITE_ENDPOINT: "local://simulation/timeseries.sqlite",
    });
    expect(selected.environment).toMatchObject({
      COMPANION_HARNESS: "pi",
      HOME_GRAPH_URL: "bolt://host.docker.internal:7687",
      HOME_GRAPH_PASSWORD: "test",
      HOME_GRAPH_SCOPE: "test-scope",
      HOME_DATA_SQLITE_SOURCE: "/srv/simulator/timeseries.sqlite",
      HOME_DATA_SQLITE_FILE: "/data/home/readings.sqlite",
      HOME_DATA_SQLITE_ENDPOINT: "local://simulation/timeseries.sqlite",
    });
    expect(selected.profiles).toEqual(resolveStack(flagOff).profiles);
  });

  it("leaves companion settings and the optional data mount off by default", () => {
    expect(resolveStack(base).environment).toMatchObject({
      COMPANION_HARNESS: "off", HOME_GRAPH_URL: "", HOME_GRAPH_PASSWORD: "",
      HOME_DATA_SQLITE_FILE: "", HOME_DATA_SQLITE_SOURCE: "",
      NODE_ENV: "development", COMPANION_AUDIT: "false",
    });
    expect(resolveStack({ ...base, COMPANION_HARNESS: "pi" }).environment.HOME_DATA_SQLITE_SOURCE).toBe("");
  });

  it("allows explicit audit only outside production", () => {
    expect(resolveStack({ ...base, COMPANION_AUDIT: "true" }).environment.COMPANION_AUDIT).toBe("true");
    expect(() => resolveStack({ ...base, COMPANION_AUDIT: "true", NODE_ENV: "production" }))
      .toThrow(/audit.*production/i);
    expect(() => resolveStack({ ...base, COMPANION_AUDIT: "maybe" })).toThrow(/COMPANION_AUDIT/);
  });

  it("wires only the off/mock email selection and rejects old provider values", () => {
    const mock = resolveStack({
      ...base,
      COMPANION_HARNESS: "pi",
      EMAIL_PROVIDER: "mock",
    });
    expect(mock.environment).toMatchObject({
      EMAIL_PROVIDER: "mock",
    });
    expect(mock.environment).not.toHaveProperty("EMAIL_OAUTH_CLIENT_ID");
    expect(mock.environment).not.toHaveProperty("EMAIL_OAUTH_CLIENT_SECRET_REF");
    expect(() => resolveStack({ ...base, EMAIL_PROVIDER: "graph" })).toThrow(/EMAIL_PROVIDER/);
    expect(() => resolveStack({ ...base, EMAIL_PROVIDER: "gmail" })).toThrow(/EMAIL_PROVIDER/);
  });

  it.each([
    { COMPANION_HARNESS: "typo" },
    { COMPANION_HARNESS: "off", HOME_GRAPH_PASSWORD: "unused" },
    { COMPANION_HARNESS: "pi", HOME_GRAPH_URL: "bolt://graph:7687" },
    { COMPANION_HARNESS: "pi", HOME_DATA_SQLITE_FILE: "/data/test.sqlite" },
    { COMPANION_HARNESS: "pi", HOME_GRAPH_URL: "https://graph", HOME_GRAPH_PASSWORD: "test" },
    { COMPANION_HARNESS: "pi", HOME_GRAPH_URL: "bolt://user:pass@graph:7687", HOME_GRAPH_PASSWORD: "test" },
    { COMPANION_HARNESS: "pi", HOME_GRAPH_URL: "bolt://graph:7687/path", HOME_GRAPH_PASSWORD: "test" },
    { COMPANION_HARNESS: "pi", HOME_GRAPH_URL: "bolt://graph:7687?secret=x", HOME_GRAPH_PASSWORD: "test" },
    { COMPANION_HARNESS: "pi", HOME_GRAPH_URL: "bolt://graph:7687", HOME_GRAPH_PASSWORD: "test", HOME_DATA_SQLITE_FILE: "relative.sqlite" },
    { COMPANION_HARNESS: "pi", HOME_GRAPH_URL: "bolt://graph:7687", HOME_GRAPH_PASSWORD: "test", HOME_DATA_SQLITE_ENDPOINT: "local://unused" },
  ])("rejects inconsistent companion settings %j", (settings) => {
    expect(() => resolveStack({ ...flagOff, ...settings })).toThrow();
  });

  it("enables Pi in the example and selects the Home Simulator without a graph password", () => {
    const example = parseEnv(
      readFileSync(resolve(import.meta.dirname, "../.env.example"), "utf8"),
    );
    expect(example.HOME_GRAPH_PASSWORD).toBe("");
    expect(example.HOME_SIMULATOR_ROOT).toMatch(/^\//);
    const selected = resolveStack(example);
    expect(selected.profiles).toEqual(["parakeet-tdt", "phonon", "home-simulator"]);
    expect(selected.models).not.toContain("models/piper/nl_NL-ronnie-medium.onnx");
    expect(selected.environment).toMatchObject({
      COMPANION_HARNESS: "pi",
      HOME_GRAPH_URL: "",
      HOME_GRAPH_SCOPE: "",
      HOME_SIMULATOR_BRIDGE_URL: "http://host.docker.internal:8095",
      STT_PROVIDER: "parakeet-tdt",
      PARAKEET_TDT_URL: "http://parakeet-tdt:8080",
      TTS_PROVIDER: "phonon",
      PHONON_TTS_VOICE: "Eva",
      LLM_PROVIDER: "openai-compatible",
      LLM_BASE_URL: "http://host.docker.internal:11434/v1",
      LLM_MODEL: "llama3.2:3b",
    });
  });

  it("defaults to Phonon with Eva and allows selecting Thijs without Piper", () => {
    const defaults = resolveStack({ ...base, TTS_PROVIDER: "" });
    expect(defaults.profiles).toContain("phonon");
    expect(defaults.profiles).not.toContain("piper");
    expect(defaults.environment).toMatchObject({
      TTS_PROVIDER: "phonon", PHONON_TTS_URL: "http://phonon:8880", PHONON_TTS_VOICE: "Eva",
    });
    expect(resolveStack({ ...base, TTS_PROVIDER: "phonon", PHONON_TTS_VOICE: "Thijs" })
      .environment.PHONON_TTS_VOICE).toBe("Thijs");
    expect(() => resolveStack({ ...base, TTS_PROVIDER: "phonon", PHONON_TTS_VOICE: "unknown" }))
      .toThrow("PHONON_TTS_VOICE");
  });

  it("still requires an explicit graph password in the example once the flag is off", () => {
    const example = parseEnv(
      readFileSync(resolve(import.meta.dirname, "../.env.example"), "utf8"),
    );
    const off = { ...example, HOME_PROVIDER: "external-api", HOME_API_URL: "http://home.test", HOME_ADMIN_UI: "0" };
    expect(() => resolveStack(off)).toThrow("Set HOME_GRAPH_PASSWORD");
    expect(resolveStack({ ...off, HOME_GRAPH_PASSWORD: "synthetic-test-password" }).environment)
      .toMatchObject({
        HOME_GRAPH_URL: "bolt://neo4j:7687",
        HOME_GRAPH_SCOPE: "cphs:simulation:couple-apartment",
        HOME_SIMULATOR_BRIDGE_URL: "",
      });
  });

  it("names root-checkout services without a repeated prefix while keeping worktrees distinct", () => {
    expect(serviceNamePrefix("sodalis")).toBe("sodalis");
    expect(serviceNamePrefix("silver-giggle")).toBe("sodalis-silver-giggle");
    expect(serviceNamePrefix("sodalis-feature")).toBe("sodalis-feature");
  });

  it("starts only selected local profiles with stable internal APIs", () => {
    const selected = resolveStack(base);
    expect(selected.profiles).toEqual(["whisper", "piper", "home-simulator"]);
    expect(selected.environment).toMatchObject({
      STT_PROVIDER: "whisper-cpp",
      WHISPER_CPP_URL: "http://whisper:8080",
      WHISPER_MODEL: "ggml-small.bin",
      TTS_PROVIDER: "piper-http",
      PIPER_HTTP_URL: "http://piper:5000",
      LLM_PROVIDER: "mock",
      HOME_ADMIN_FILE: "Caddyfile.admin",
    });
  });

  it("defaults to Parakeet while retaining an explicit Whisper selection", () => {
    const selected = resolveStack({
      TTS_PROVIDER: "piper",
      LLM_PROVIDER: "mock",
      HOME_PROVIDER: "simulator",
      HOME_ADMIN_UI: "1",
      HOME_SIMULATOR_ROOT: simulatorRoot,
    });
    expect(selected.profiles).toEqual(["parakeet-tdt", "piper", "home-simulator"]);
    expect(selected.environment.STT_PROVIDER).toBe("parakeet-tdt");
  });

  it("selects a downloaded Whisper model without accepting path traversal or unused settings", () => {
    const selected = resolveStack({ ...base, WHISPER_MODEL: "ggml-small.bin" });
    expect(selected.models).toContain("models/whisper/ggml-small.bin");
    expect(selected.environment.WHISPER_MODEL).toBe("ggml-small.bin");
    expect(() => resolveStack({ ...base, WHISPER_MODEL: "../outside.bin" }))
      .toThrow("WHISPER_MODEL");
    expect(() => resolveStack({
      ...base, WHISPER_MODEL: "ggml-small.bin",
      WHISPER_CPP_URL: "http://host.docker.internal:4301",
    })).toThrow("WHISPER_MODEL");
  });

  it("selects Whistle locally or by explicit endpoint without activating Whisper", () => {
    const local = resolveStack({ ...base, STT_PROVIDER: "whistle" });
    expect(local.profiles).toEqual(["whistle", "piper", "home-simulator"]);
    expect(local.environment).toMatchObject({
      STT_PROVIDER: "whistle",
      WHISTLE_URL: "http://whistle:8080",
    });

    const external = resolveStack({
      ...base, STT_PROVIDER: "whistle",
      WHISTLE_URL: "http://host.docker.internal:4307",
    });
    expect(external.profiles).not.toContain("whistle");
    expect(external.environment.WHISTLE_URL)
      .toBe("http://host.docker.internal:4307");
    expect(() => resolveStack({
      ...base, STT_PROVIDER: "whistle", WHISPER_MODEL: "ggml-base.bin",
    })).toThrow("WHISPER_MODEL");
    expect(() => resolveStack({
      ...base, STT_PROVIDER: "whisper-cpp", WHISTLE_URL: "http://whistle:8080",
    })).toThrow("WHISTLE_URL");
  });

  it("selects original Parakeet TDT v3 with its own service, never Redux", () => {
    const local = resolveStack({ ...base, STT_PROVIDER: "parakeet-tdt" });
    expect(local.profiles).toEqual(["parakeet-tdt", "piper", "home-simulator"]);
    expect(local.environment).toMatchObject({
      STT_PROVIDER: "parakeet-tdt",
      PARAKEET_TDT_URL: "http://parakeet-tdt:8080",
    });
    const external = resolveStack({
      ...base, STT_PROVIDER: "parakeet-tdt",
      PARAKEET_TDT_URL: "http://host.docker.internal:4309",
    });
    expect(external.profiles).not.toContain("parakeet-tdt");
    expect(() => resolveStack({
      ...base, STT_PROVIDER: "whistle",
      PARAKEET_TDT_URL: "http://parakeet-tdt:8080",
    })).toThrow("PARAKEET_TDT_URL");
    expect(() => resolveStack({ ...base, STT_PROVIDER: "parakeet-redux" }))
      .toThrow("Unsupported STT_PROVIDER");
  });

  it("uses explicitly configured endpoints without starting matching engines", () => {
    const selected = resolveStack({
      ...base,
      WHISPER_CPP_URL: "http://host.docker.internal:8081",
      PIPER_HTTP_URL: "https://tts.example.test",
      LLM_PROVIDER: "openai-compatible",
      LLM_BASE_URL: "https://ai.example.test/v1",
      LLM_MODEL: "model-1",
      HOME_PROVIDER: "external-api",
      HOME_API_URL: "https://home.example.test",
      HOME_ADMIN_UI: "0",
    });
    expect(selected.profiles).toEqual([]);
    expect(selected.environment).toMatchObject({
      WHISPER_CPP_URL: "http://host.docker.internal:8081",
      PIPER_HTTP_URL: "https://tts.example.test",
      LLM_BASE_URL: "https://ai.example.test/v1",
      HOME_API_UPSTREAM: "https://home.example.test",
      HOME_ADMIN_FILE: "Caddyfile.desktop",
    });
  });

  it("preserves an explicit Piper root URL and rejects Home upstream paths", () => {
    const selected = resolveStack({
      ...base, TTS_PROVIDER: "piper-http",
      PIPER_HTTP_URL: "https://tts.example.test/",
      HOME_PROVIDER: "external-api", HOME_ADMIN_UI: "0",
      HOME_API_URL: "https://home.example.test",
    });
    expect(selected.environment.PIPER_HTTP_URL).toBe("https://tts.example.test/");
    expect(() => resolveStack({
      ...base, HOME_PROVIDER: "external-api", HOME_ADMIN_UI: "0",
      HOME_API_URL: "https://home.example.test/sodalis",
    })).toThrow("HOME_API_URL must be an origin");
  });

  it("selects Azure real-time STT only with explicit credentials and no local STT profile", () => {
    const azureSttEndpoint = "https://soladis-foundry.cognitiveservices.azure.com/";
    const selected = resolveStack({
      ...base,
      STT_PROVIDER: "azure",
      AZURE_STT_ENDPOINT: azureSttEndpoint,
      AZURE_STT_KEY: "test-key",
    });
    expect(selected.profiles).toEqual(["piper", "home-simulator"]);
    expect(selected.environment).toMatchObject({
      STT_PROVIDER: "azure",
      AZURE_STT_ENDPOINT: azureSttEndpoint,
      AZURE_STT_KEY: "test-key",
    });
    expect(() => resolveStack({ ...base, STT_PROVIDER: "azure" })).toThrow("AZURE_STT_ENDPOINT");
    expect(() => resolveStack({
      ...base, STT_PROVIDER: "azure", AZURE_STT_ENDPOINT: azureSttEndpoint,
    })).toThrow("AZURE_STT_KEY");
    expect(() => resolveStack({
      ...base, STT_PROVIDER: "azure", AZURE_STT_KEY: "test-key",
      AZURE_STT_ENDPOINT: "https://example.com/",
    })).toThrow("AZURE_STT_ENDPOINT must be");
    expect(() => resolveStack({
      ...base, STT_PROVIDER: "parakeet-tdt", AZURE_STT_KEY: "unused",
    })).toThrow("AZURE_STT_KEY requires STT_PROVIDER=azure");
    expect(() => resolveStack({
      ...base, STT_PROVIDER: "azure", AZURE_STT_KEY: "test-key",
      AZURE_STT_URL: "https://example.cognitiveservices.azure.com/speechtotext/transcriptions:transcribe?api-version=2025-10-15",
    })).toThrow("AZURE_STT_URL was replaced by AZURE_STT_ENDPOINT");
  });

  it("selects Azure TTS only with explicit credentials and no local Piper profile", () => {
    const selected = resolveStack({
      ...base,
      TTS_PROVIDER: "azure",
      AZURE_TTS_URL: "https://westeurope.tts.speech.microsoft.com/cognitiveservices/v1",
      AZURE_TTS_KEY: "test-key",
      AZURE_TTS_VOICE: "nl-NL-ColetteNeural",
    });
    expect(selected.profiles).toEqual(["whisper", "home-simulator"]);
    expect(selected.environment).toMatchObject({
      TTS_PROVIDER: "azure",
      AZURE_TTS_VOICE: "nl-NL-ColetteNeural",
    });
    expect(() => resolveStack({
      ...base, TTS_PROVIDER: "azure",
    })).toThrow("AZURE_TTS_URL");
    expect(() => resolveStack({
      ...base, AZURE_TTS_KEY: "unused",
    })).toThrow("AZURE_TTS_KEY");
  });

  it("selects an Azure voice from a Foundry resource, but not from a Foundry project endpoint", () => {
    const foundry = {
      ...base,
      TTS_PROVIDER: "azure",
      AZURE_TTS_URL: "https://soladis-foundry.cognitiveservices.azure.com/",
      AZURE_TTS_KEY: "test-key",
      AZURE_TTS_VOICE: "en-US-Adam:DragonHDLatestNeural",
    };
    expect(resolveStack(foundry).environment).toMatchObject({
      AZURE_TTS_URL: "https://soladis-foundry.cognitiveservices.azure.com",
      AZURE_TTS_VOICE: "en-US-Adam:DragonHDLatestNeural",
    });
    expect(() => resolveStack({
      ...foundry, AZURE_TTS_URL: "https://soladis-foundry.services.ai.azure.com/api/projects/sodalis",
    })).toThrow(/project endpoint/);
  });

  it("requires explicit LLM and Home providers and rejects incomplete or invalid selections", () => {
    expect(() => resolveStack({ STT_PROVIDER: "mock", TTS_PROVIDER: "mock" }))
      .toThrow("LLM_PROVIDER");
    expect(() => resolveStack({ ...base, HOME_PROVIDER: "" })).toThrow("HOME_PROVIDER");
    expect(() => resolveStack({ ...base, LLM_PROVIDER: "azure" })).toThrow("AZURE_LLM_URL");
    expect(() => resolveStack({ ...base, STT_PROVIDER: "azure-speech" })).toThrow("STT_PROVIDER");
    expect(() => resolveStack({ ...base, TTS_PROVIDER: "piper-http" })).toThrow("PIPER_HTTP_URL");
    expect(() => resolveStack({ ...base, TTS_PROVIDER: "fish-speech-1.5" }))
      .toThrow("Unsupported TTS_PROVIDER");
    expect(() => resolveStack({ ...base, HOME_ADMIN_UI: "0" })).toThrow("HOME_ASSISTANT_TOKEN");
  });

  it("activates CPU LLM and authenticated Home profiles only when selected", () => {
    const selected = resolveStack({
      ...base,
      STT_PROVIDER: "mock",
      TTS_PROVIDER: "mock",
      LLM_PROVIDER: "openai-compatible",
      LLM_MODEL: "local.gguf",
      HOME_ADMIN_UI: "0",
      HOME_ASSISTANT_TOKEN: "local-test-token",
    });
    expect(selected.profiles).toEqual(["llm", "home-simulator", "home-api"]);
    expect(selected.environment.LLM_BASE_URL).toBe("http://llm:8080/v1");
    expect(selected.environment.HOME_ASSISTANT_TOKEN).toBe("local-test-token");
  });
});

describe("Home Simulator selection", () => {
  it("is enabled by the existing simulator flag and passes the bridge address to ai", () => {
    const selected = resolveStack(base);
    expect(selected.profiles).toEqual(["whisper", "piper", "home-simulator"]);
    expect(selected.environment.HOME_SIMULATOR_BRIDGE_URL).toBe("http://host.docker.internal:8095");
    expect(selected.homeSimulator).toEqual({
      root: simulatorRoot, scenario: "avatar-support", bridgePort: 8095, bridgeHost: "",
    });
  });

  it("applies the configured scenario, port and bind address", () => {
    const selected = resolveStack({
      ...base, HOME_SIMULATOR_SCENARIO: " custom-1 ", HOME_SIMULATOR_BRIDGE_PORT: "9100",
      HOME_SIMULATOR_BRIDGE_HOST: "172.17.0.1", HOME_SIMULATOR_ROOT: ` ${simulatorRoot} `,
    });
    expect(selected.homeSimulator).toEqual({
      root: simulatorRoot, scenario: "custom-1", bridgePort: 9100, bridgeHost: "172.17.0.1",
    });
    expect(selected.environment.HOME_SIMULATOR_BRIDGE_URL).toBe("http://host.docker.internal:9100");
  });

  it("does not pass the checkout path or the bind settings to ai", () => {
    const { environment } = resolveStack({
      ...base, HOME_SIMULATOR_BRIDGE_HOST: "172.17.0.1", HOME_SIMULATOR_SCENARIO: "avatar-support",
    });
    for (const key of [
      "HOME_SIMULATOR_ROOT", "HOME_SIMULATOR_SCENARIO",
      "HOME_SIMULATOR_BRIDGE_PORT", "HOME_SIMULATOR_BRIDGE_HOST",
    ]) {
      expect(environment, key).not.toHaveProperty(key);
    }
  });

  it.each([undefined, "", "   ", "home_simulator", "./home_simulator"])(
    "fails fast, naming the setting and .env, for root %j", (root) => {
      expect(() => resolveStack({ ...base, HOME_SIMULATOR_ROOT: root }))
        .toThrow(/HOME_SIMULATOR_ROOT.*\.env/);
    });

  it.each([
    { HOME_SIMULATOR_BRIDGE_PORT: "0" },
    { HOME_SIMULATOR_BRIDGE_PORT: "65536" },
    { HOME_SIMULATOR_BRIDGE_PORT: "80a" },
    { HOME_SIMULATOR_BRIDGE_HOST: "0.0.0.0" },
    { HOME_SIMULATOR_BRIDGE_HOST: "::" },
    { HOME_SIMULATOR_BRIDGE_HOST: "[::]" },
    { HOME_SIMULATOR_BRIDGE_HOST: "bad host" },
    { HOME_SIMULATOR_BRIDGE_HOST: "127.0.0.1" },
    { HOME_SIMULATOR_BRIDGE_HOST: "::1" },
    { HOME_SIMULATOR_SCENARIO: "../escape" },
  ])("rejects invalid bridge or scenario settings %j", (settings) => {
    expect(() => resolveStack({ ...base, ...settings })).toThrow(/HOME_SIMULATOR_/);
  });

  it("ignores Neo4j and SQLite settings: blanked, unvalidated, no readings mount", () => {
    const selected = resolveStack({
      ...base, COMPANION_HARNESS: "pi",
      HOME_GRAPH_URL: "https://not-a-bolt-url", HOME_GRAPH_PASSWORD: "unused",
      HOME_GRAPH_USER: "neo4j", HOME_GRAPH_DATABASE: "neo4j", HOME_GRAPH_SCOPE: "scope",
      HOME_DATA_SQLITE_FILE: "relative.sqlite", HOME_DATA_SQLITE_ENDPOINT: "local://x",
    });
    expect(selected.environment).toMatchObject({
      COMPANION_HARNESS: "pi",
      HOME_GRAPH_URL: "", HOME_GRAPH_USER: "", HOME_GRAPH_PASSWORD: "",
      HOME_GRAPH_DATABASE: "", HOME_GRAPH_SCOPE: "",
      HOME_DATA_SQLITE_FILE: "", HOME_DATA_SQLITE_SOURCE: "", HOME_DATA_SQLITE_ENDPOINT: "",
    });
  });

  it("still validates the harness mode while the flag is on", () => {
    expect(() => resolveStack({ ...base, COMPANION_HARNESS: "typo" })).toThrow("COMPANION_HARNESS");
  });

  it("leaves the stack unchanged and the bridge address blank when the flag is off", () => {
    const selected = resolveStack({
      ...flagOff, HOME_SIMULATOR_ROOT: "relative", HOME_SIMULATOR_BRIDGE_PORT: "bad",
    });
    expect(selected.homeSimulator).toBeUndefined();
    expect(selected.profiles).toEqual(["whisper", "piper"]);
    expect(selected.environment.HOME_SIMULATOR_BRIDGE_URL).toBe("");
    expect(Object.keys(selected.environment).filter((key) => key.startsWith("HOME_SIMULATOR")))
      .toEqual(["HOME_SIMULATOR_BRIDGE_URL"]);
  });
});

describe("Home Simulator checkout usability check", () => {
  const python = join(simulatorRoot, ".venv", "bin", "python");
  const service = join(simulatorRoot, "applications", "tool_service");
  const checkout = (present: readonly string[], platform: NodeJS.Platform = "linux") =>
    () => validateHomeSimulatorCheckout(simulatorRoot, {
      exists: (path) => present.includes(path), platform,
    });

  it("accepts a checkout with its interpreter and tool service", () => {
    expect(checkout([simulatorRoot, python, service])).not.toThrow();
  });

  it.each([
    { present: [], fix: /does not exist/ },
    { present: [simulatorRoot, service], fix: /\.venv\/bin\/python/ },
    { present: [simulatorRoot, python], fix: /applications\/tool_service/ },
  ])("names what to fix for a broken checkout %#", ({ present, fix }) => {
    expect(checkout(present)).toThrow(fix);
    expect(checkout(present)).toThrow(/HOME_SIMULATOR_ROOT/);
  });

  it("looks for the Windows interpreter on Windows", () => {
    const winPython = join(simulatorRoot, ".venv", "Scripts", "python.exe");
    expect(checkout([simulatorRoot, winPython, service], "win32")).not.toThrow();
    expect(checkout([simulatorRoot, python, service], "win32")).toThrow(/python\.exe/);
  });
});
