import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { azureLlmSettings } from "../apps/server/src/assistant/azureLlmSettings.js";
import {
  validateCompanionAuditSettings,
  validateCompanionSettings,
  validateEmailSettings,
} from "../apps/server/src/assistant/harness/settings.js";
import { isLoopbackHost } from "./home-simulator/bridge.js";

export interface StackSelection {
  readonly profiles: readonly string[];
  readonly environment: Readonly<Record<string, string>>;
  readonly models: readonly string[];
  /** Present only while HOME_PROVIDER=simulator selects the Home Simulator path. */
  readonly homeSimulator?: HomeSimulatorSelection;
}

export interface HomeSimulatorSelection {
  readonly root: string;
  readonly scenario: string;
  readonly bridgePort: number;
  /** Bind address for the host bridge; blank leaves the choice to the bridge launcher. */
  readonly bridgeHost: string;
}

type Settings = Readonly<Record<string, string | undefined>>;

export const ALL_LOCAL_PROFILES = [
  "whisper", "whistle", "parakeet-tdt", "piper", "phonon", "fish-speech-eval",
  "llm", "home-simulator", "home-api",
] as const;

export function serviceNamePrefix(directory: string): string {
  const name = directory.toLowerCase().replace(/[^a-z0-9-]/g, "-");
  return name === "sodalis" || name.startsWith("sodalis-")
    ? name : `sodalis-${name}`;
}

function endpoint(value: string | undefined, name: string, preserveTrailingSlash = false): string {
  if (!value?.trim()) throw new Error(`Set ${name} to an explicit HTTP endpoint.`);
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      url.hash) {
    throw new Error(`${name} must be an HTTP(S) URL without embedded credentials.`);
  }
  return preserveTrailingSlash && value.endsWith("/")
    ? url.toString() : url.toString().replace(/\/$/, "");
}

const WILDCARD_HOSTS = new Set(["0.0.0.0", "::", "[::]", "*", "0:0:0:0:0:0:0:0"]);

function homeSimulatorSelection(settings: Settings): HomeSimulatorSelection {
  const root = settings.HOME_SIMULATOR_ROOT?.trim();
  if (!root || !isAbsolute(root)) {
    throw new Error(
      "Set HOME_SIMULATOR_ROOT in .env to the absolute path of your home_simulator checkout " +
        "(HOME_PROVIDER=simulator also selects the Home Simulator).",
    );
  }
  const scenario = settings.HOME_SIMULATOR_SCENARIO?.trim() || "avatar-support";
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(scenario)) {
    throw new Error("HOME_SIMULATOR_SCENARIO must be a scenario name such as avatar-support.");
  }
  const port = settings.HOME_SIMULATOR_BRIDGE_PORT?.trim() || "8095";
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error("HOME_SIMULATOR_BRIDGE_PORT must be a port number from 1 to 65535.");
  }
  const bridgeHost = settings.HOME_SIMULATOR_BRIDGE_HOST?.trim() || "";
  if (WILDCARD_HOSTS.has(bridgeHost) || !/^[A-Za-z0-9.:_-]*$/.test(bridgeHost)) {
    throw new Error(
      "HOME_SIMULATOR_BRIDGE_HOST must be a specific private interface address, never a wildcard such as 0.0.0.0.",
    );
  }
  if (isLoopbackHost(bridgeHost)) {
    throw new Error(
      "HOME_SIMULATOR_BRIDGE_HOST must be an address of the stack network, not loopback: " +
        "the ai container cannot reach a loopback bridge. Leave it blank or use the network gateway.",
    );
  }
  return { root, scenario, bridgePort: Number(port), bridgeHost };
}

export interface CheckoutFileSystem {
  readonly exists: (path: string) => boolean;
  readonly platform: NodeJS.Platform;
}

/** The filesystem part of the Home Simulator selection; only `stack:up` calls it. */
export function validateHomeSimulatorCheckout(
  root: string,
  fileSystem: CheckoutFileSystem = { exists: existsSync, platform: process.platform },
): void {
  const python = fileSystem.platform === "win32"
    ? join(root, ".venv", "Scripts", "python.exe") : join(root, ".venv", "bin", "python");
  const fix = "Fix HOME_SIMULATOR_ROOT in .env to point at a prepared home_simulator checkout.";
  if (!fileSystem.exists(root)) {
    throw new Error(`HOME_SIMULATOR_ROOT ${root} does not exist. ${fix}`);
  }
  for (const [path, what] of [
    [python, "its Python environment (create the checkout's .venv first)"],
    [join(root, "applications", "tool_service"), "applications/tool_service"],
  ] as const) {
    if (!fileSystem.exists(path)) {
      throw new Error(`HOME_SIMULATOR_ROOT ${root} is missing ${what}: ${path} not found. ${fix}`);
    }
  }
}

export function resolveStack(settings: Settings): StackSelection {
  const mode = settings.SODALIS_PROVIDER_MODE?.trim().toLowerCase();
  if (mode && mode !== "local" && mode !== "azure") {
    throw new Error("SODALIS_PROVIDER_MODE must be local or azure.");
  }
  if (mode) {
    settings = {
      ...settings,
      STT_PROVIDER: mode === "local"
        ? settings.STT_PROVIDER === "omlx" ? "omlx" : "parakeet-tdt" : "azure",
      TTS_PROVIDER: mode === "local" ? "phonon" : "azure",
      LLM_PROVIDER: mode === "local" ? "openai-compatible" : "azure",
      WHISPER_CPP_URL: "", WHISPER_MODEL: "", WHISTLE_URL: "", PIPER_HTTP_URL: "",
      ...(mode === "local"
        ? {
          AZURE_STT_URL: "", AZURE_STT_ENDPOINT: "", AZURE_STT_KEY: "",
          AZURE_TTS_URL: "", AZURE_TTS_KEY: "", AZURE_TTS_VOICE: "",
          AZURE_LLM_URL: "", AZURE_LLM_KEY: "", AZURE_LLM_DEPLOYMENT: "",
          AZURE_LLM_REASONING_EFFORT: "",
          LLM_BASE_URL: settings.LLM_BASE_URL ?? "http://host.docker.internal:11434/v1",
          LLM_MODEL: settings.LLM_MODEL || "llama3.2:3b",
          ...(settings.STT_PROVIDER === "omlx" ? { PARAKEET_TDT_URL: "" } : {}),
          MEMORY_EXTRACT_PROVIDER: settings.MEMORY_EXTRACT_PROVIDER === "azure"
            ? "openai-compatible" : settings.MEMORY_EXTRACT_PROVIDER,
        }
        : { PARAKEET_TDT_URL: "" }),
    };
  }
  const profiles: string[] = [];
  const models: string[] = [];
  const environment: Record<string, string> = {
    SODALIS_PORT: settings.SODALIS_PORT || "4176",
    HOME_ADMIN_FILE: settings.HOME_ADMIN_UI === "1"
      ? "Caddyfile.admin" : "Caddyfile.desktop",
    HOME_API_UPSTREAM: "home:3003",
    HOME_ASSISTANT_IMAGE: settings.HOME_ASSISTANT_IMAGE ||
      "ghcr.io/home-assistant/home-assistant:2026.9.4",
    OMLX_STT_URL: "",
    OMLX_STT_MODEL: "",
  };
  if (mode) {
    Object.assign(environment, {
      WHISPER_CPP_URL: "", WHISTLE_URL: "", PARAKEET_TDT_URL: "", PIPER_HTTP_URL: "",
    });
    if (mode === "local") {
      Object.assign(environment, {
        AZURE_STT_ENDPOINT: "", AZURE_STT_KEY: "",
        AZURE_TTS_URL: "", AZURE_TTS_KEY: "", AZURE_TTS_VOICE: "",
        MEMORY_EXTRACT_PROVIDER: settings.MEMORY_EXTRACT_PROVIDER || "openai-compatible",
      });
      if ((settings.NODE_ENV?.trim() || "development") !== "production") {
        Object.assign(environment, {
          MEMORY_ENABLED: settings.MEMORY_ENABLED?.trim() || "true",
          MEMORY_REQUIRE_CONSENT: settings.MEMORY_REQUIRE_CONSENT?.trim() || "false",
          MEMORY_EMBED_BASE_URL: settings.MEMORY_EMBED_BASE_URL?.trim() || "http://host.docker.internal:11434/v1",
          MEMORY_EMBED_MODEL: settings.MEMORY_EMBED_MODEL?.trim() || "qwen3-embedding:0.6b",
          MEMORY_GATE_PROVIDER: settings.MEMORY_GATE_PROVIDER?.trim() || "pass-through",
          MEMORY_EXTRACT_BASE_URL: settings.MEMORY_EXTRACT_BASE_URL?.trim() || "http://host.docker.internal:11434/v1",
          MEMORY_EXTRACT_MODEL: settings.MEMORY_EXTRACT_MODEL?.trim() || "qwen3:14b",
          MEMORY_EXTRACT_EXTRA_BODY: settings.MEMORY_EXTRACT_EXTRA_BODY?.trim()
            || (settings.MEMORY_EXTRACT_MODEL?.trim() ? "" : '{"reasoning_effort":"none"}'),
        });
      }
    }
  }
  validateCompanionAuditSettings(settings);
  environment.NODE_ENV = settings.NODE_ENV?.trim() || "development";
  environment.COMPANION_AUDIT = settings.COMPANION_AUDIT?.trim() || "false";
  environment.COMPANION_USER_NAME = settings.COMPANION_USER_NAME?.trim() || "";
  // While the flag is on, the Home Simulator replaces the graph and readings;
  // their settings stay accepted but are neither validated nor forwarded.
  const homeSimulator = settings.HOME_PROVIDER === "simulator"
    ? homeSimulatorSelection(settings) : undefined;
  environment.COMPANION_HARNESS = validateCompanionSettings(homeSimulator
    ? { COMPANION_HARNESS: settings.COMPANION_HARNESS } : settings);
  environment.HOME_SIMULATOR_BRIDGE_URL = homeSimulator
    ? `http://host.docker.internal:${homeSimulator.bridgePort}` : "";
  const rules = settings.COMPANION_RULES_FILE?.trim();
  if (rules && !isAbsolute(rules)) throw new Error("COMPANION_RULES_FILE must be an absolute file path on the Compose host.");
  if (rules && environment.COMPANION_HARNESS !== "pi") throw new Error("COMPANION_RULES_FILE requires COMPANION_HARNESS=pi.");
  if (rules && !homeSimulator) throw new Error("COMPANION_RULES_FILE requires HOME_PROVIDER=simulator.");
  if (settings.COMPANION_RULES_DB?.trim()) throw new Error("Compose manages COMPANION_RULES_DB in its own persistent volume; leave it unset.");
  environment.COMPANION_RULES_SOURCE = rules || "";
  environment.COMPANION_RULES_FILE = rules ? "/data/rules/config.json" : "";
  environment.COMPANION_RULES_DB = rules ? "/data/rules-state/rules.sqlite" : "";
  const recordingDir = settings.COMPANION_RECORDING_STATE_DIR?.trim();
  if (recordingDir && !rules) throw new Error("COMPANION_RECORDING_STATE_DIR requires COMPANION_RULES_FILE.");
  if (recordingDir && environment.NODE_ENV === "production") throw new Error("Recording fixture cannot be enabled in production.");
  if (recordingDir && !isAbsolute(recordingDir)) throw new Error("COMPANION_RECORDING_STATE_DIR must be an absolute path.");
  environment.COMPANION_RECORDING_STATE_SOURCE = recordingDir || "";
  environment.COMPANION_RECORDING_STATE_FILE = recordingDir ? "/data/recording/state.json" : "";
  environment.EMAIL_PROVIDER = validateEmailSettings(settings);
  for (const key of [
    "HOME_GRAPH_URL", "HOME_GRAPH_USER", "HOME_GRAPH_PASSWORD", "HOME_GRAPH_DATABASE",
    "HOME_GRAPH_SCOPE", "HOME_DATA_SQLITE_ENDPOINT",
  ] as const) {
    environment[key] = homeSimulator ? ""
      : key === "HOME_GRAPH_PASSWORD" ? settings[key] || "" : settings[key]?.trim() || "";
  }
  const readings = homeSimulator ? undefined : settings.HOME_DATA_SQLITE_FILE?.trim();
  if (readings && !isAbsolute(readings)) {
    throw new Error("HOME_DATA_SQLITE_FILE must be an absolute file path on the Compose host.");
  }
  environment.HOME_DATA_SQLITE_SOURCE = readings || "";
  environment.HOME_DATA_SQLITE_FILE = readings ? "/data/home/readings.sqlite" : "";
  if (settings.HOME_ADMIN_UI && !["0", "1"].includes(settings.HOME_ADMIN_UI)) {
    throw new Error("HOME_ADMIN_UI must be 0 or 1.");
  }
  const stt = settings.STT_PROVIDER || "parakeet-tdt";
  if (stt !== "whisper-cpp" && (settings.WHISPER_CPP_URL || settings.WHISPER_MODEL)) {
    throw new Error("WHISPER_CPP_URL and WHISPER_MODEL require STT_PROVIDER=whisper-cpp.");
  }
  if (stt !== "whistle" && settings.WHISTLE_URL) {
    throw new Error("WHISTLE_URL requires STT_PROVIDER=whistle.");
  }
  if (stt !== "parakeet-tdt" && settings.PARAKEET_TDT_URL) {
    throw new Error("PARAKEET_TDT_URL requires STT_PROVIDER=parakeet-tdt.");
  }
  if (settings.AZURE_STT_URL) {
    throw new Error("AZURE_STT_URL was replaced by AZURE_STT_ENDPOINT (the Speech resource endpoint).");
  }
  for (const name of ["AZURE_STT_ENDPOINT", "AZURE_STT_KEY"] as const) {
    if (stt !== "azure" && settings[name]) {
      throw new Error(`${name} requires STT_PROVIDER=azure.`);
    }
  }
  if (stt === "whisper-cpp") {
    environment.STT_PROVIDER = stt;
    if (settings.WHISPER_MODEL && settings.WHISPER_CPP_URL) {
      throw new Error("WHISPER_MODEL requires a local Whisper.cpp profile.");
    }
    environment.WHISPER_CPP_URL = settings.WHISPER_CPP_URL
      ? endpoint(settings.WHISPER_CPP_URL, "WHISPER_CPP_URL")
      : "http://whisper:8080";
    if (!settings.WHISPER_CPP_URL) {
      const model = settings.WHISPER_MODEL || "ggml-small.bin";
      if (!/^ggml-[A-Za-z0-9._-]+\.bin$/.test(model)) {
        throw new Error("WHISPER_MODEL must name a ggml-*.bin file in models/whisper.");
      }
      environment.WHISPER_MODEL = model;
      profiles.push("whisper");
      models.push(`models/whisper/${model}`);
    }
  } else if (stt === "whistle") {
    environment.STT_PROVIDER = stt;
    environment.WHISTLE_URL = settings.WHISTLE_URL
      ? endpoint(settings.WHISTLE_URL, "WHISTLE_URL")
      : "http://whistle:8080";
    if (!settings.WHISTLE_URL) profiles.push("whistle");
  } else if (stt === "parakeet-tdt") {
    environment.STT_PROVIDER = stt;
    environment.PARAKEET_TDT_URL = settings.PARAKEET_TDT_URL
      ? endpoint(settings.PARAKEET_TDT_URL, "PARAKEET_TDT_URL")
      : "http://parakeet-tdt:8080";
    if (!settings.PARAKEET_TDT_URL) profiles.push("parakeet-tdt");
  } else if (stt === "omlx") {
    environment.STT_PROVIDER = stt;
    environment.OMLX_STT_URL = endpoint(settings.OMLX_STT_URL, "OMLX_STT_URL");
    if (new URL(environment.OMLX_STT_URL).search) {
      throw new Error("OMLX_STT_URL must not contain a query.");
    }
    if (!settings.OMLX_STT_MODEL?.trim()) throw new Error("Set OMLX_STT_MODEL.");
    environment.OMLX_STT_MODEL = settings.OMLX_STT_MODEL.trim();
  } else if (stt === "azure") {
    const url = endpoint(settings.AZURE_STT_ENDPOINT, "AZURE_STT_ENDPOINT", true);
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.search ||
        !/\.cognitiveservices\.azure\.com$/
          .test(parsed.hostname)) {
      throw new Error(
        "AZURE_STT_ENDPOINT must be an HTTPS Azure Speech resource endpoint " +
          "(https://<resource>.cognitiveservices.azure.com/) without credentials, query, or fragment.",
      );
    }
    if (!settings.AZURE_STT_KEY?.trim()) throw new Error("Set AZURE_STT_KEY.");
    environment.STT_PROVIDER = stt;
    environment.AZURE_STT_ENDPOINT = url;
    environment.AZURE_STT_KEY = settings.AZURE_STT_KEY;
  } else if (stt === "mock") {
    environment.STT_PROVIDER = stt;
  } else throw new Error(`Unsupported STT_PROVIDER "${stt}".`);

  const tts = settings.TTS_PROVIDER || "phonon";
  for (const name of ["AZURE_TTS_URL", "AZURE_TTS_KEY", "AZURE_TTS_VOICE"] as const) {
    if (tts !== "azure" && settings[name]) {
      throw new Error(`${name} requires TTS_PROVIDER=azure.`);
    }
  }
  if (tts === "phonon") {
    if (settings.PIPER_HTTP_URL) throw new Error("PIPER_HTTP_URL requires a Piper TTS provider.");
    const voice = settings.PHONON_TTS_VOICE?.trim() || "Eva";
    if (voice !== "Eva" && voice !== "Thijs") {
      throw new Error("PHONON_TTS_VOICE must be Eva or Thijs.");
    }
    environment.TTS_PROVIDER = "phonon";
    environment.PHONON_TTS_URL = "http://phonon:8880";
    environment.PHONON_TTS_VOICE = voice;
    environment.HF_TOKEN = settings.HF_TOKEN || "";
    profiles.push("phonon");
  } else if (tts === "piper") {
    environment.TTS_PROVIDER = "piper-http";
    environment.PIPER_HTTP_URL = settings.PIPER_HTTP_URL
      ? endpoint(settings.PIPER_HTTP_URL, "PIPER_HTTP_URL", true)
      : "http://piper:5000";
    if (!settings.PIPER_HTTP_URL) {
      profiles.push("piper");
      models.push("models/piper/nl_NL-ronnie-medium.onnx");
      models.push("models/piper/nl_NL-ronnie-medium.onnx.json");
    }
  } else if (tts === "piper-http") {
    environment.TTS_PROVIDER = tts;
    environment.PIPER_HTTP_URL = endpoint(settings.PIPER_HTTP_URL, "PIPER_HTTP_URL", true);
  } else if (tts === "mock") {
    if (settings.PIPER_HTTP_URL) throw new Error("PIPER_HTTP_URL requires a Piper TTS provider.");
    environment.TTS_PROVIDER = tts;
  } else if (tts === "azure") {
    if (settings.PIPER_HTTP_URL) {
      throw new Error("PIPER_HTTP_URL requires a Piper TTS provider.");
    }
    const url = endpoint(settings.AZURE_TTS_URL, "AZURE_TTS_URL");
    const parsed = new URL(url);
    if (parsed.hostname.endsWith(".services.ai.azure.com")) {
      throw new Error("AZURE_TTS_URL is a Foundry project endpoint, which has no speech route; use the " +
        "resource endpoint https://<resource>.cognitiveservices.azure.com/ instead.");
    }
    const foundryResource = parsed.hostname.endsWith(".cognitiveservices.azure.com") &&
      ["", "/"].includes(parsed.pathname);
    if (parsed.protocol !== "https:" ||
        !(foundryResource || parsed.pathname.endsWith("/cognitiveservices/v1"))) {
      throw new Error("AZURE_TTS_URL must be an HTTPS Azure Speech resource or /cognitiveservices/v1 endpoint.");
    }
    if (!settings.AZURE_TTS_KEY?.trim()) throw new Error("Set AZURE_TTS_KEY.");
    if (!settings.AZURE_TTS_VOICE?.trim()) throw new Error("Set AZURE_TTS_VOICE.");
    environment.TTS_PROVIDER = tts;
    environment.AZURE_TTS_URL = url;
    environment.AZURE_TTS_KEY = settings.AZURE_TTS_KEY;
    environment.AZURE_TTS_VOICE = settings.AZURE_TTS_VOICE;
  } else throw new Error(`Unsupported TTS_PROVIDER "${tts}".`);

  // Compose prefers shell variables over --env-file, so blank the unselected
  // provider's settings to keep a cloud key out of a local selection.
  const localLlm = { LLM_BASE_URL: "", LLM_MODEL: "", LLM_API_KEY: "" };
  const azureLlm = {
    AZURE_LLM_URL: "", AZURE_LLM_KEY: "", AZURE_LLM_DEPLOYMENT: "", AZURE_LLM_REASONING_EFFORT: "",
  };
  switch (settings.LLM_PROVIDER) {
    case "mock":
      Object.assign(environment, localLlm, azureLlm, { LLM_PROVIDER: "mock" });
      break;
    case "openai-compatible": {
      const model = settings.LLM_MODEL;
      if (!model?.trim()) throw new Error("Set LLM_MODEL for the selected LLM provider.");
      Object.assign(environment, azureLlm);
      environment.LLM_PROVIDER = "openai-compatible";
      environment.LLM_MODEL = model;
      environment.LLM_API_KEY = settings.LLM_API_KEY || "";
      environment.LLM_BASE_URL = settings.LLM_BASE_URL
        ? endpoint(settings.LLM_BASE_URL, "LLM_BASE_URL")
        : "http://llm:8080/v1";
      if (!settings.LLM_BASE_URL) {
        if (!/^[A-Za-z0-9._-]+\.gguf$/.test(model)) {
          throw new Error("Local LLM_MODEL must name a .gguf file in models/llm.");
        }
        profiles.push("llm");
        models.push(`models/llm/${model}`);
      }
      break;
    }
    case "azure": {
      const azure = azureLlmSettings(settings);
      Object.assign(environment, localLlm, {
        LLM_PROVIDER: "azure",
        AZURE_LLM_URL: azure.url,
        AZURE_LLM_KEY: azure.key,
        AZURE_LLM_DEPLOYMENT: azure.deployment,
        AZURE_LLM_REASONING_EFFORT: azure.reasoningEffort,
      });
      break;
    }
    default:
      throw new Error(settings.LLM_PROVIDER
        ? `Unsupported LLM_PROVIDER "${settings.LLM_PROVIDER}". Set LLM_PROVIDER to mock, openai-compatible or azure.`
        : "Set LLM_PROVIDER to mock, openai-compatible or azure.");
  }

  switch (settings.HOME_PROVIDER) {
    case "simulator":
      profiles.push("home-simulator");
      environment.HOME_PROVIDER = "simulator";
      environment.HOME_ASSISTANT_URL = "http://homeassistant:8123";
      if (settings.HOME_API_URL) throw new Error("HOME_API_URL requires HOME_PROVIDER=external-api.");
      if (settings.HOME_ASSISTANT_TOKEN?.trim()) {
        environment.HOME_ASSISTANT_TOKEN = settings.HOME_ASSISTANT_TOKEN;
        profiles.push("home-api");
      } else if (settings.HOME_ADMIN_UI !== "1") {
        throw new Error("Set HOME_ASSISTANT_TOKEN after onboarding, or HOME_ADMIN_UI=1 for setup.");
      }
      break;
    case "external-api": {
      if (settings.HOME_ADMIN_UI === "1") {
        throw new Error("HOME_ADMIN_UI requires HOME_PROVIDER=simulator.");
      }
      environment.HOME_API_UPSTREAM = endpoint(settings.HOME_API_URL, "HOME_API_URL");
      const homeUrl = new URL(environment.HOME_API_UPSTREAM);
      if (homeUrl.pathname !== "/" || homeUrl.search) {
        throw new Error("HOME_API_URL must be an origin without a path or query.");
      }
      break;
    }
    default:
      throw new Error(settings.HOME_PROVIDER
        ? `Unsupported HOME_PROVIDER "${settings.HOME_PROVIDER}".`
        : "Set HOME_PROVIDER to simulator or external-api.");
  }
  return { profiles, environment, models, ...(homeSimulator ? { homeSimulator } : {}) };
}
