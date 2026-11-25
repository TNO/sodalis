import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, expect, it } from "vitest";
import { resolveBridgeHost, startHomeSimulatorBridge } from "./bridge.js";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });

async function start(state: Record<string, unknown> = {}) {
  const root = mkdtempSync(resolve(".test-home-simulator-"));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(resolve(root, "fixture.json"), JSON.stringify({
    sessions: { "session-test": { session_id: "session-test", simulation_time: "2025-02-15T09:30:00+00:00" } },
    ...state,
  }));
  const warnings: string[] = [];
  const bridge = await startHomeSimulatorBridge({
    handoff: { root, stateDir: root, sessionId: "session-test", datasetId: "dataset-test", scenario: "avatar-support" },
    host: "127.0.0.1", port: 0, warn: (message) => warnings.push(message),
    launch: { command: process.execPath, args: [resolve("scripts/home-simulator/fixtures/mcp-server.mjs")] },
  });
  cleanups.push(bridge.close);
  // Only call between requests: the fixture rewrites this file on every tool call.
  const fixture = (change?: (state: FixtureState) => void): FixtureState => {
    const state = JSON.parse(readFileSync(resolve(root, "fixture.json"), "utf8")) as FixtureState;
    if (change) {
      change(state);
      writeFileSync(resolve(root, "fixture.json"), JSON.stringify(state));
    }
    return state;
  };
  const sensorCalls = () => (fixture().calls ?? []).filter((call) => call.name === "query_sensor_data")
    .map((call) => call.arguments);
  return { ...bridge, warnings, fixture, sensorCalls };
}

interface FixtureState {
  sessions: Record<string, { simulation_time: string }>;
  sensorEvents?: Record<string, unknown>[];
  calls?: { name: string; arguments: Record<string, unknown> }[];
}

const door = "https://example.org/apartment-v1/door";
const thermometer = "https://example.org/apartment-v1/thermometer";
function reading(sequence: number, sensor: string, property: string, timestamp: string, available: string, value: unknown) {
  return { sequence, available, event_id: `event-${sequence}`, timestamp, sensor_uri: sensor,
    target_uri: `${sensor}-target`, property, value };
}
const events = [
  reading(1, door, "DoorOpen", "2025-02-15T09:00:00+00:00", "2025-02-15T09:00:00+00:00", true),
  reading(2, thermometer, "Temperature", "2025-02-15T10:10:00+01:00", "2025-02-15T09:10:00+00:00", 20),
  reading(3, door, "DoorOpen", "2025-02-15T09:20:00+00:00", "2025-02-15T09:20:00+00:00", false),
  // Arrives last but was measured earlier, so it must not replace sequence 3.
  reading(4, door, "DoorOpen", "2025-02-15T09:05:00+00:00", "2025-02-15T09:25:00+00:00", true),
  // Later than sequence 2 by one microsecond, in another offset.
  reading(5, thermometer, "Temperature", "2025-02-15T09:10:00.000001+00:00", "2025-02-15T09:26:00+00:00", 21),
  reading(6, door, "DoorOpen", "2025-02-15T09:35:00+00:00", "2025-02-15T09:35:00+00:00", true),
];
const withoutAvailability = (event: Record<string, unknown>) => {
  const { available: _available, ...rest } = event;
  return rest;
};

async function latest(url: string) {
  const response = await fetch(`${url}/observations/latest`);
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}

it("serves health, the replay clock, and exactly the five read-only avatar tools", async () => {
  const bridge = await start();
  expect(await (await fetch(`${bridge.url}/health`)).json()).toEqual({ ok: true });
  expect(await (await fetch(`${bridge.url}/clock`)).json()).toEqual({ simulationTime: "2025-02-15T09:30:00+00:00" });
  const cases = [
    { tool: "query_sensor_data", args: { after_sequence: 3 }, expected: {
      events: [], has_more: false, next_after_sequence: 3, through: "2025-02-15T09:30:00+00:00", clock: "received_at",
    } },
    { tool: "get_context", args: { limit: 3 }, expected: { entities: [], has_more: false, next_offset: null, inference: "none" } },
    { tool: "query_ontology", args: { query: "ASK { ?s ?p ?o }" }, expected: { boolean: true, inference: "none", view: "context" } },
    { tool: "query_weather", args: { kind: "forecast" }, expected: {
      rows: [], has_more: false, next_offset: null, withheld_unknown_issue_time: 0, as_of: "2025-02-15T09:30:00+00:00",
    } },
    { tool: "get_agenda", args: { limit: 3 }, expected: {
      events: [], has_more: false, next_offset: null, availability_basis: "declared_agenda_at_start_of_each_local_day", as_of: "2025-02-15T09:30:00+00:00",
    } },
  ];
  for (const { tool, args, expected } of cases) {
    const response = await fetch(`${bridge.url}/tools/${tool}`, { method: "POST", body: JSON.stringify(args) });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(expected);
  }
  for (const tool of ["next_interaction_batch", "acknowledge_batch", "parse_claims", "get_session",
    "list_setups", "list_scenarios", "get_scenario", "save_scenario", "generate_dataset", "get_job",
    "cancel_job", "register_dataset", "list_datasets", "open_session", "unknown"]) {
    expect((await fetch(`${bridge.url}/tools/${tool}`, { method: "POST", body: "{}" })).status).toBe(404);
  }
  expect((await fetch(`${bridge.url}/unknown`)).status).toBe(404);
  expect((await fetch(`${bridge.url}/tools/get_context`)).status).toBe(405);
  expect((await fetch(`${bridge.url}/clock`, { method: "POST" })).status).toBe(405);
});

it("reports avatar tool-level errors as 422 JSON rather than successful data", async () => {
  const bridge = await start();
  const response = await fetch(`${bridge.url}/tools/query_sensor_data`, {
    method: "POST", body: JSON.stringify({ end: "2099-01-01T00:00:00Z" }),
  });
  expect(response.status).toBe(422);
  expect(await response.json()).toEqual({ error: "Query end cannot exceed the session observation clock." });
});

it("warns on a dead avatar child and returns unavailable for subsequent requests including health", async () => {
  const bridge = await start();
  const response = await fetch(`${bridge.url}/tools/get_context`, { method: "POST", body: '{"fixtureExit":true}' });
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: "unavailable" });
  await expect.poll(() => bridge.warnings.join("\n")).toMatch(/Home Simulator.*unavailable/);
  for (const [path, method] of [["/health", "GET"], ["/clock", "GET"], ["/tools/get_agenda", "POST"]]) {
    const response = await fetch(`${bridge.url}${path}`, { method, ...(method === "POST" ? { body: "{}" } : {}) });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "unavailable" });
  }
});

it("rejects malformed, non-object and oversized argument bodies without calling a tool", async () => {
  const bridge = await start();
  for (const body of ["{", "[]", "null", "42"]) {
    const response = await fetch(`${bridge.url}/tools/get_context`, { method: "POST", body });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Expected a JSON object." });
  }
  const response = await fetch(`${bridge.url}/tools/get_context`, { method: "POST", body: "x".repeat(1_048_577) });
  expect(response.status).toBe(413);
  expect((await fetch(`${bridge.url}/health`)).status).toBe(200);
});

it("chooses a container-reachable Linux default only when that bridge address exists and refuses non-private binds", () => {
  expect(resolveBridgeHost("", { platform: "linux", addresses: ["127.0.0.1", "172.17.0.1"] })).toBe("172.17.0.1");
  expect(resolveBridgeHost("", { platform: "linux", addresses: ["127.0.0.1", "192.168.1.1"] })).toBe("127.0.0.1");
  expect(resolveBridgeHost("", { platform: "darwin", addresses: ["172.17.0.1"] })).toBe("127.0.0.1");
  expect(resolveBridgeHost("", { platform: "linux", addresses: ["127.0.0.1", "172.19.0.1"], gateway: "172.19.0.1" })).toBe("172.19.0.1");
  expect(resolveBridgeHost("", { platform: "linux", addresses: ["127.0.0.1"], gateway: "172.19.0.1" })).toBe("172.19.0.1");
  expect(resolveBridgeHost("192.168.1.2")).toBe("192.168.1.2");
  expect(resolveBridgeHost("::1")).toBe("::1");
  for (const host of ["0.0.0.0", "::", "[::]", "*", "8.8.8.8", "host.example", "0", "127.1"]) {
    expect(() => resolveBridgeHost(host)).toThrow(/HOME_SIMULATOR_BRIDGE_HOST.*private/);
  }
});

it("serves the latest reading per sensor and property by measurement time, up to the replay clock only", async () => {
  const bridge = await start({ sensorEvents: events });
  expect(await latest(bridge.url)).toEqual({ status: 200, body: {
    simulationTime: "2025-02-15T09:30:00+00:00",
    readings: [withoutAvailability(events[2]), withoutAvailability(events[4])],
    truncated: false,
  } });
  expect((await fetch(`${bridge.url}/observations/latest`, { method: "POST" })).status).toBe(405);
});

it("catches up only on events after its cursor when the clock advances, and rebuilds on an earlier clock", async () => {
  const bridge = await start({ sensorEvents: events, sensorPageSize: 2 });
  expect((await latest(bridge.url)).status).toBe(200);
  const setClock = (time: string) => bridge.fixture((state) => { state.sessions["session-test"].simulation_time = time; });
  setClock("2025-02-15T09:40:00+00:00");
  expect((await latest(bridge.url)).body).toEqual({ simulationTime: "2025-02-15T09:40:00+00:00",
    readings: [withoutAvailability(events[5]), withoutAvailability(events[4])], truncated: false });
  expect(bridge.sensorCalls()).toEqual([
    ...[0, 2, 4].map((after) => ({ end: "2025-02-15T09:30:00+00:00", after_sequence: after, limit: 1000 })),
    { end: "2025-02-15T09:40:00+00:00", after_sequence: 5, limit: 1000 },
  ]);
  setClock("2025-02-15T09:15:00+00:00");
  expect((await latest(bridge.url)).body).toEqual({ simulationTime: "2025-02-15T09:15:00+00:00",
    readings: [withoutAvailability(events[0]), withoutAvailability(events[1])], truncated: false });
});

it.each([
  ["a non-string property", [{ ...events[0], property: 42 }]],
  ["an invalid timestamp", [{ ...events[0], timestamp: "yesterday" }]],
  ["a repeated sequence", [events[0], { ...events[2], sequence: 1 }]],
])("returns 503 unavailable when a sensor page carries %s", async (_, sensorEvents) => {
  const bridge = await start({ sensorEvents });
  expect(await latest(bridge.url)).toEqual({ status: 503, body: { error: "unavailable" } });
});

it("answers catching_up after 2,500 ms and completes a later request from the progress already made", async () => {
  // Pages are slow enough that warm-up from bridge start cannot finish within a loaded request's 2,500 ms wait.
  const bridge = await start({ sensorEvents: events.slice(0, 3), sensorPageSize: 1, sensorDelayMs: 2_000 });
  const started = Date.now();
  expect(await latest(bridge.url)).toEqual({ status: 503, body: { error: "catching_up" } });
  expect(Date.now() - started).toBeGreaterThanOrEqual(2_400);
  let next = await latest(bridge.url);
  // A loaded machine may need one more retry; the call log below still proves no restart.
  for (let attempt = 0; attempt < 3 && next.body.error === "catching_up"; attempt++) next = await latest(bridge.url);
  expect(next.body).toEqual({ simulationTime: "2025-02-15T09:30:00+00:00",
    readings: [withoutAvailability(events[2]), withoutAvailability(events[1])], truncated: false });
  expect(bridge.sensorCalls().map((call) => call.after_sequence)).toEqual([0, 1, 2]);
}, 30_000);
