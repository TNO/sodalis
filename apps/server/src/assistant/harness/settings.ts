import { accessSync, constants, statSync } from "node:fs";
import { isAbsolute } from "node:path";

export interface CompanionDataSettings {
  readonly COMPANION_HARNESS?: string;
  readonly COMPANION_USER_NAME?: string;
  readonly HOME_SIMULATOR_BRIDGE_URL?: string;
  readonly HOUSEHOLD_TIME_ZONE?: string;
  readonly HOME_GRAPH_URL?: string;
  readonly HOME_GRAPH_USER?: string;
  readonly HOME_GRAPH_PASSWORD?: string;
  readonly HOME_GRAPH_DATABASE?: string;
  readonly HOME_GRAPH_SCOPE?: string;
  readonly HOME_DATA_SQLITE_FILE?: string;
  readonly HOME_DATA_SQLITE_ENDPOINT?: string;
}

export interface CompanionAuditSettings {
  readonly COMPANION_AUDIT?: string;
  readonly NODE_ENV?: string;
}

export interface EmailSettings {
  readonly COMPANION_HARNESS?: string;
  readonly EMAIL_PROVIDER?: string;
}

export type EmailProviderSetting = "off" | "mock";

function emailProvider(value: string | undefined): EmailProviderSetting {
  const provider = value === undefined ? "off" : value.trim();
  if (provider !== "off" && provider !== "mock") {
    throw new Error("EMAIL_PROVIDER must be off or mock.");
  }
  return provider;
}

/** Validate the only delivered email modes before constructing a reader. */
export function validateEmailSettings(settings: EmailSettings): EmailProviderSetting {
  const provider = emailProvider(settings.EMAIL_PROVIDER);
  if (provider === "off") return provider;
  if (settings.COMPANION_HARNESS?.trim() !== "pi") {
    throw new Error("EMAIL_PROVIDER requires COMPANION_HARNESS=pi.");
  }
  return provider;
}

export function validateCompanionAuditSettings(settings: CompanionAuditSettings): boolean {
  const value = settings.COMPANION_AUDIT?.trim() || "false";
  if (value !== "true" && value !== "false") {
    throw new Error("COMPANION_AUDIT must be true or false.");
  }
  const nodeEnv = settings.NODE_ENV?.trim() || process.env.NODE_ENV;
  if (value === "true" && nodeEnv === "production") {
    throw new Error("COMPANION_AUDIT cannot be enabled in production.");
  }
  return value === "true";
}

function companionHarnessMode(value: string | undefined): "off" | "pi" {
  const mode = value?.trim() || "off";
  if (mode !== "off" && mode !== "pi") {
    throw new Error("COMPANION_HARNESS must be off or pi.");
  }
  return mode;
}

/** Shared by native startup and Compose selection; never resolves graph-provided paths. */
export function validateCompanionSettings(settings: CompanionDataSettings): "off" | "pi" {
  const mode = companionHarnessMode(settings.COMPANION_HARNESS);
  const bridgeUrl = settings.HOME_SIMULATOR_BRIDGE_URL?.trim();
  if (bridgeUrl) {
    if (mode === "off") return mode;
    let url: URL;
    try {
      url = new URL(bridgeUrl);
    } catch {
      throw new Error("HOME_SIMULATOR_BRIDGE_URL must be an HTTP(S) origin.");
    }
    if (
      !["http:", "https:"].includes(url.protocol) || !url.hostname ||
      url.username || url.password || url.search || url.hash ||
      (url.pathname !== "" && url.pathname !== "/")
    ) {
      throw new Error("HOME_SIMULATOR_BRIDGE_URL must be an HTTP(S) origin without credentials, path, query or fragment.");
    }
    return mode;
  }
  const configured = ([
    "HOME_GRAPH_URL", "HOME_GRAPH_USER", "HOME_GRAPH_PASSWORD", "HOME_GRAPH_DATABASE",
    "HOME_GRAPH_SCOPE", "HOME_DATA_SQLITE_FILE", "HOME_DATA_SQLITE_ENDPOINT",
  ] as const).filter((key) => settings[key]?.trim());
  if (mode === "off") {
    if (configured.length) throw new Error(`${configured[0]} requires COMPANION_HARNESS=pi.`);
    return mode;
  }
  const graphUrl = settings.HOME_GRAPH_URL?.trim();
  if (graphUrl) {
    const url = new URL(graphUrl);
    if (
      !["bolt:", "bolt+s:", "neo4j:", "neo4j+s:"].includes(url.protocol) ||
      !url.hostname || url.username || url.password || url.search || url.hash ||
      (url.pathname !== "" && url.pathname !== "/")
    ) {
      throw new Error("HOME_GRAPH_URL must be a bolt:// or neo4j:// origin without credentials, path, query or fragment.");
    }
    if (!settings.HOME_GRAPH_PASSWORD?.trim()) throw new Error("Set HOME_GRAPH_PASSWORD for HOME_GRAPH_URL.");
  } else if (configured.length) {
    throw new Error(`${configured[0]} requires HOME_GRAPH_URL.`);
  }
  if (settings.HOME_DATA_SQLITE_ENDPOINT?.trim() && !settings.HOME_DATA_SQLITE_FILE?.trim()) {
    throw new Error("HOME_DATA_SQLITE_ENDPOINT requires HOME_DATA_SQLITE_FILE.");
  }
  return mode;
}

export function validateReadingsFile(file: string): void {
  if (!isAbsolute(file)) throw new Error("HOME_DATA_SQLITE_FILE must be an absolute file path.");
  if (!statSync(file).isFile()) throw new Error("HOME_DATA_SQLITE_FILE must be a regular file.");
  accessSync(file, constants.R_OK);
}
