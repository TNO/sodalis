import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveStack } from "./stack-config.js";
import { validateReadingsFile } from "../apps/server/src/assistant/harness/settings.js";

const root = resolve(import.meta.dirname, "..");
const composeSource = readFileSync(join(root, "compose.yaml"), "utf8");
const compose = spawnSync("docker", ["compose", "version"], { stdio: "ignore" }).status === 0
  ? { command: "docker", prefix: ["compose"] }
  : { command: "docker-compose", prefix: [] };
const available = spawnSync(compose.command, [...compose.prefix, "version"], { stdio: "ignore" }).status === 0;
const base = {
  STT_PROVIDER: "mock", TTS_PROVIDER: "mock", LLM_PROVIDER: "mock",
  HOME_PROVIDER: "external-api", HOME_API_URL: "http://home.test",
};

interface ComposeConfig {
  services: Record<string, {
    image?: string;
    build?: { context: string; dockerfile: string };
    pull_policy?: string;
    environment?: Record<string, string>;
    command?: string[];
    networks?: Record<string, unknown>;
    volumes?: { type: string; source: string; target: string; read_only?: boolean; bind?: { create_host_path?: boolean } }[];
  }>;
  networks?: Record<string, { external?: boolean; name?: string }>;
}

describe("developer audit persistence", () => {
  it("bind-mounts repository-root logs into the AI container across container shutdown", () => {
    expect(composeSource).toMatch(/ai:[\s\S]*?volumes:[\s\S]*?- \.\/logs:\/app\/logs/);
  });
});

describe.skipIf(!available)("companion Compose configuration (no daemon or model required)", () => {
  it("mounts an explicitly selected recording directory read-only only in AI", () => {
    const directory = mkdtempSync(join(tmpdir(), "sodalis-compose-recording-"));
    try {
      const envFile = join(directory, "empty.env");
      writeFileSync(envFile, "");
      const selected = resolveStack({
        ...base, HOME_PROVIDER: "simulator", HOME_API_URL: "", HOME_ADMIN_UI: "1",
        HOME_SIMULATOR_ROOT: "/srv/home_simulator", COMPANION_HARNESS: "pi",
        COMPANION_RULES_FILE: join(directory, "rules.json"), COMPANION_RECORDING_STATE_DIR: directory,
      });
      const result = spawnSync(compose.command, [
        ...compose.prefix, "--env-file", envFile, "-f", join(root, "compose.yaml"),
        "-f", join(root, "compose.companion-rules.yaml"),
        "-f", join(root, "compose.companion-recording.yaml"), "config", "--format", "json",
      ], {
        cwd: root, encoding: "utf8", timeout: 10_000,
        env: { PATH: process.env.PATH, HOME: process.env.HOME, SystemRoot: process.env.SystemRoot, ...selected.environment },
      });
      expect(result.status, result.stderr).toBe(0);
      const config = JSON.parse(result.stdout) as ComposeConfig;
      expect(config.services.ai?.environment?.COMPANION_RECORDING_STATE_FILE).toBe("/data/recording/state.json");
      expect(config.services.ai?.volumes?.find((volume) => volume.target === "/data/recording"))
        .toMatchObject({ type: "bind", source: directory, read_only: true });
      expect(config.services.speech?.environment).not.toHaveProperty("COMPANION_RECORDING_STATE_FILE");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("mounts an opted-in rule file read-only and persists rule state only in the AI service", () => {
    const directory = mkdtempSync(join(tmpdir(), "sodalis-compose-rules-"));
    try {
      const envFile = join(directory, "empty.env");
      const rules = join(directory, "rules.json");
      writeFileSync(envFile, "");
      writeFileSync(rules, "{}");
      const selected = resolveStack({
        ...base, HOME_PROVIDER: "simulator", HOME_API_URL: "", HOME_ADMIN_UI: "1",
        HOME_SIMULATOR_ROOT: "/srv/home_simulator",
        COMPANION_HARNESS: "pi", COMPANION_RULES_FILE: rules,
      });
      const result = spawnSync(compose.command, [
        ...compose.prefix, "--env-file", envFile, "-f", join(root, "compose.yaml"),
        "-f", join(root, "compose.companion-rules.yaml"), "config", "--format", "json",
      ], {
        cwd: root, encoding: "utf8", timeout: 10_000,
        env: {
          PATH: process.env.PATH, HOME: process.env.HOME, SystemRoot: process.env.SystemRoot,
          ...selected.environment,
        },
      });
      expect(result.status, result.stderr).toBe(0);
      const config = JSON.parse(result.stdout) as ComposeConfig;
      expect(config.services.ai?.environment).toMatchObject({
        COMPANION_RULES_FILE: "/data/rules/config.json",
        COMPANION_RULES_DB: "/data/rules-state/rules.sqlite",
      });
      expect(config.services.ai?.volumes?.find((volume) => volume.target === "/data/rules/config.json"))
        .toMatchObject({ type: "bind", source: rules, read_only: true });
      expect(config.services.ai?.volumes?.find((volume) => volume.target === "/data/rules-state"))
        .toMatchObject({ type: "volume" });
      expect(config.services.speech?.environment).not.toHaveProperty("COMPANION_RULES_FILE");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("builds the shared API image locally for every consumer, including Home", () => {
    const directory = mkdtempSync(join(tmpdir(), "sodalis-compose-"));
    try {
      const envFile = join(directory, "empty.env");
      writeFileSync(envFile, "");
      const result = spawnSync(compose.command, [
        ...compose.prefix, "--env-file", envFile, "-f", join(root, "compose.yaml"),
        "--profile", "home-api", "config", "--format", "json",
      ], {
        cwd: root, encoding: "utf8", timeout: 10_000,
        env: {
          PATH: process.env.PATH, HOME: process.env.HOME, SystemRoot: process.env.SystemRoot,
          ...resolveStack(base).environment,
        },
      });
      expect(result.status, result.stderr).toBe(0);
      const config = JSON.parse(result.stdout) as ComposeConfig;
      for (const name of ["speech", "ai", "home"]) {
        expect(config.services[name], name).toMatchObject({
          image: "sodalis-api:dev",
          build: { context: root, dockerfile: "services/api/Dockerfile" },
          pull_policy: "build",
        });
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it.each([false, true])("renders the AI configuration with readings enabled=%s", (readings) => {
    const directory = mkdtempSync(join(tmpdir(), "sodalis-compose-"));
    try {
      const envFile = join(directory, "empty.env");
      writeFileSync(envFile, "");
      const source = join(directory, "readings.sqlite");
      writeFileSync(source, "synthetic fixture; configuration rendering does not open SQLite");
      const settings = readings
        ? {
            ...base, COMPANION_HARNESS: "pi", HOME_GRAPH_URL: "bolt://graph.test:7687",
            HOME_GRAPH_PASSWORD: "synthetic-test-password", HOME_DATA_SQLITE_FILE: source,
          }
        : base;
      const selected = resolveStack(settings);
      const args = [
        ...compose.prefix, "--env-file", envFile, "-f", join(root, "compose.yaml"),
        ...(selected.environment.HOME_DATA_SQLITE_SOURCE
          ? ["-f", join(root, "compose.companion-data.yaml")] : []),
        "config", "--format", "json",
      ];
      const result = spawnSync(compose.command, args, {
        cwd: root, encoding: "utf8", timeout: 10_000,
        env: {
          PATH: process.env.PATH, HOME: process.env.HOME, SystemRoot: process.env.SystemRoot,
          ...selected.environment,
        },
      });
      expect(result.status, result.stderr).toBe(0);
      const config = JSON.parse(result.stdout) as ComposeConfig;
      const ai = config.services.ai!;
      expect(ai.command).toEqual(["pnpm", "--filter", "@sodalis/server", "start:ai"]);
      expect(ai.environment).toMatchObject({
        NODE_ENV: "development",
        COMPANION_AUDIT: "false",
        COMPANION_HARNESS: readings ? "pi" : "off",
        HOME_DATA_SQLITE_FILE: readings ? "/data/home/readings.sqlite" : "",
      });
      expect(ai.volumes?.find((volume) => volume.target === "/app/logs")).toMatchObject({
        type: "bind", source: resolve(root, "logs"), target: "/app/logs",
      });
      if (readings) {
        expect(ai.environment).toMatchObject({
          HOME_GRAPH_URL: "bolt://graph.test:7687", HOME_GRAPH_PASSWORD: "synthetic-test-password",
        });
        const readingsVolume = ai.volumes?.find((volume) => volume.target === "/data/home/readings.sqlite");
        expect(readingsVolume).toMatchObject({
          type: "bind", source, target: "/data/home/readings.sqlite", read_only: true,
        });
        // Older Compose versions omit false fields from their JSON output.
        expect(readingsVolume?.bind?.create_host_path ?? false).toBe(false);
      } else {
        expect(ai.volumes?.some((volume) => volume.target === "/data/home/readings.sqlite")).toBe(false);
      }
      expect(config.services.speech?.environment).not.toHaveProperty("HOME_GRAPH_PASSWORD");
      expect(config.services.gateway?.environment).not.toHaveProperty("HOME_GRAPH_PASSWORD");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("passes only the bridge address to ai when the Home Simulator flag is on, adding no service", () => {
    const directory = mkdtempSync(join(tmpdir(), "sodalis-compose-"));
    try {
      const envFile = join(directory, "empty.env");
      writeFileSync(envFile, "");
      const render = (selected: ReturnType<typeof resolveStack>) => {
        const result = spawnSync(compose.command, [
          ...compose.prefix, "--env-file", envFile, "-f", join(root, "compose.yaml"),
          ...selected.profiles.flatMap((profile) => ["--profile", profile]),
          "config", "--format", "json",
        ], {
          cwd: root, encoding: "utf8", timeout: 10_000,
          env: {
            PATH: process.env.PATH, HOME: process.env.HOME, SystemRoot: process.env.SystemRoot,
            ...selected.environment,
          },
        });
        expect(result.status, result.stderr).toBe(0);
        return JSON.parse(result.stdout) as ComposeConfig;
      };
      const mocks = { STT_PROVIDER: "mock", TTS_PROVIDER: "mock", LLM_PROVIDER: "mock" };
      const off = resolveStack({ ...mocks, HOME_PROVIDER: "external-api", HOME_API_URL: "http://home.test" });
      const on = resolveStack({
        ...mocks, HOME_PROVIDER: "simulator", HOME_ADMIN_UI: "1", COMPANION_HARNESS: "pi",
        HOME_SIMULATOR_ROOT: "/srv/home_simulator", HOME_SIMULATOR_BRIDGE_PORT: "9100",
        HOME_GRAPH_URL: "bolt://graph.test:7687", HOME_GRAPH_PASSWORD: "unused",
        HOME_DATA_SQLITE_FILE: join(directory, "unused.sqlite"),
      });
      expect(on.profiles).toEqual([...off.profiles, "home-simulator"]);
      const flagOff = render(off);
      const flagOn = render(on);
      expect(flagOff.services.ai?.environment?.HOME_SIMULATOR_BRIDGE_URL).toBe("");
      expect(flagOn.services.ai?.environment).toMatchObject({
        HOME_SIMULATOR_BRIDGE_URL: "http://host.docker.internal:9100",
        COMPANION_HARNESS: "pi", HOME_GRAPH_URL: "", HOME_GRAPH_PASSWORD: "", HOME_DATA_SQLITE_FILE: "",
      });
      expect(flagOn.services.ai?.environment).not.toHaveProperty("HOME_SIMULATOR_ROOT");
      expect(flagOn.services.ai?.volumes?.some((volume) => volume.target === "/data/home/readings.sqlite"))
        .toBe(false);
      expect(Object.keys(flagOn.services).sort())
        .toEqual([...Object.keys(flagOff.services), "homeassistant"].sort());
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it.each([
    { externalNetworkName: undefined, expectedName: "sodalis" },
    { externalNetworkName: "shared-feature-graph", expectedName: "shared-feature-graph" },
  ])("shares only the AI service on the external graph network $expectedName", ({ externalNetworkName, expectedName }) => {
    const directory = mkdtempSync(join(tmpdir(), "sodalis-compose-"));
    try {
      const envFile = join(directory, "empty.env");
      writeFileSync(envFile, "");
      const args = [
        ...compose.prefix, "--env-file", envFile, "-f", join(root, "compose.yaml"),
        "config", "--format", "json",
      ];
      const result = spawnSync(compose.command, args, {
        cwd: root, encoding: "utf8", timeout: 10_000,
        env: {
          PATH: process.env.PATH, HOME: process.env.HOME, SystemRoot: process.env.SystemRoot,
          ...resolveStack(base).environment, SODALIS_SERVICE_PREFIX: "sodalis-feature",
          ...(externalNetworkName ? { EXTERNAL_NETWORK_NAME: externalNetworkName } : {}),
        },
      });
      expect(result.status, result.stderr).toBe(0);
      const config = JSON.parse(result.stdout) as ComposeConfig;
      expect(Object.keys(config.services.ai?.networks ?? {}).sort()).toEqual(["default", "graph"]);
      expect(config.networks?.graph).toMatchObject({ name: expectedName, external: true });
      expect(config.services.speech?.networks).not.toHaveProperty("graph");
      expect(config.services.gateway?.networks).not.toHaveProperty("graph");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("companion readings preflight", () => {
  it("accepts only an existing readable regular file before the stack is restarted", () => {
    const directory = mkdtempSync(join(tmpdir(), "sodalis-readings-preflight-"));
    try {
      expect(() => validateReadingsFile("relative.sqlite")).toThrow("absolute");
      expect(() => validateReadingsFile(directory)).toThrow("regular file");
      expect(() => validateReadingsFile(join(directory, "missing.sqlite"))).toThrow("ENOENT");
      const file = join(directory, "readings.sqlite");
      writeFileSync(file, "synthetic fixture");
      expect(() => validateReadingsFile(file)).not.toThrow();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
