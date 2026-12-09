import { afterEach, describe, expect, it, vi } from "vitest";
import { HomeSimulatorBridge } from "./homeSimulator.js";
import { createHomeTools } from "./tools.js";
import { fakeHomeSimulator, SIMULATION_TIME } from "./homeSimulator.test-support.js";

const open: Awaited<ReturnType<typeof fakeHomeSimulator>>[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((bridge) => bridge.close()));
  vi.restoreAllMocks();
});
async function setup() {
  const endpoint = await fakeHomeSimulator();
  open.push(endpoint);
  const bridge = new HomeSimulatorBridge(endpoint.url);
  const simulationTime = await bridge.readClock();
  const budget = { onUnproductive: vi.fn() };
  return { ...endpoint, bridge, budget, tools: createHomeTools({ simulator: { bridge, simulationTime }, budget }) };
}
function reading(sensor_uri: string, target_uri: string, property: string, extra: Record<string, unknown> = {}) {
  return { sensor_uri, target_uri, property, timestamp: "2025-02-15T09:00:00Z", value: 19, sequence: 1, ...extra };
}
function snapshot(readings: Record<string, unknown>[], extra: Record<string, unknown> = {}) {
  return { simulationTime: SIMULATION_TIME, readings, truncated: false, ...extra };
}
async function call(tools: ReturnType<typeof createHomeTools>, name: string, params: object = {}, signal?: AbortSignal) {
  const tool = tools.find((candidate) => candidate.name === name)!;
  const result = await tool.execute("call", params as never, signal, undefined, undefined as never);
  return JSON.parse((result.content[0] as { text: string }).text) as Record<string, unknown>;
}

describe("Home Simulator assistant tools", () => {
  it("answers latest readings from one index snapshot, filtered and limited", async () => {
    const h = await setup();
    h.replies.set("/observations/latest", { body: snapshot([
      reading("sensor-a", "room-a", "Humidity", { value: 61 }),
      reading("sensor-a", "room-a", "Temperature", { value: 22 }),
      reading("sensor-b", "room-b", "Temperature", { value: 12 }),
    ]) });
    expect(await call(h.tools, "query_sensor_data", { latest: true, property: "Temperature", limit: 1 })).toEqual({
      status: "ok", events: [reading("sensor-a", "room-a", "Temperature", { value: 22 })],
      has_more: false, truncated: true, through: SIMULATION_TIME, selection: "latest_per_sensor_property",
    });
    expect(await call(h.tools, "query_sensor_data", { latest: true, sensor_uri: "sensor-b", end: "2030-01-01T00:00:00Z" }))
      .toMatchObject({ status: "ok", events: [{ sensor_uri: "sensor-b", value: 12 }], truncated: false });
    expect(h.requests.map(({ method, path }) => `${method} ${path}`)).toEqual([
      "GET /clock", "GET /observations/latest", "GET /observations/latest",
    ]);
  });

  it("returns a retryable incomplete while the index catches up, and an identical retry reaches the bridge", async () => {
    const h = await setup();
    h.replies.set("/observations/latest", { status: 503, body: { error: "catching_up" } });
    expect(await call(h.tools, "query_sensor_data", { latest: true })).toEqual({
      status: "incomplete", retryable: true, reason: "Latest readings are still being indexed; retry the same call.",
    });
    h.replies.set("/observations/latest", { body: snapshot([reading("sensor-a", "room-a", "Temperature")]) });
    expect(await call(h.tools, "query_sensor_data", { latest: true })).toMatchObject({ status: "ok", events: [{ sensor_uri: "sensor-a" }] });
    expect(await call(h.tools, "query_sensor_data", { latest: true })).toMatchObject({ repeated: true });
    expect(h.requests.filter(({ path }) => path === "/observations/latest")).toHaveLength(2);
  });

  it("never answers latest from a snapshot at another replay clock, nor leaks its sources", async () => {
    const h = await setup();
    h.replies.set("/observations/latest", { body: snapshot(
      [reading("sensor-a", "room-a", "Temperature")], { simulationTime: "2025-02-15T09:45:00+00:00" },
    ) });
    expect(await call(h.tools, "query_sensor_data", { latest: true })).toEqual({
      status: "incomplete", reason: "The replay advanced during this conversation; ask again for the latest readings.",
    });
    h.replies.set("/tools/query_sensor_data", { body: { events: [], has_more: false, through: SIMULATION_TIME } });
    expect(await call(h.tools, "query_sensor_data", { sensor_uri: "sensor-a" })).toMatchObject({
      status: "no_data", source_feedback: { complete: false, filter_observation: "unknown", sources: [] },
    });
  });

  it.each([
    { latest: true, start: "2025-02-15T08:00:00Z" },
    { latest: true, after_sequence: 3 },
    { latest: true, end: "2025-02-15T09:29:59.999999+00:00" },
  ])("refuses latest with a history window or continuation without a bridge request: %j", async (args) => {
    const h = await setup();
    expect(await call(h.tools, "query_sensor_data", args)).toMatchObject({
      status: "invalid_arguments", reason: expect.stringContaining("past windows"),
    });
    expect(h.requests.map(({ path }) => path)).toEqual(["/clock"]);
  });

  it("propagates a truncated index on matches and is incomplete when it holds no match", async () => {
    const h = await setup();
    h.replies.set("/observations/latest", { body: snapshot([reading("sensor-a", "room-a", "Temperature")], { truncated: true }) });
    expect(await call(h.tools, "query_sensor_data", { latest: true, property: "Temperature" }))
      .toMatchObject({ status: "ok", truncated: true, events: [{ sensor_uri: "sensor-a" }] });
    expect(await call(h.tools, "query_sensor_data", { latest: true, property: "DoorOpen" }))
      .toMatchObject({ status: "incomplete" });
  });

  it("explains empty filtered lookups with the observed sources from one snapshot", async () => {
    const h = await setup();
    h.replies.set("/observations/latest", { body: snapshot([
      reading("door", "hall", "DoorOpen"),
      reading("temp-hum", "bathroom", "Humidity"),
      reading("temp-hum", "bathroom", "Temperature"),
    ]) });
    h.replies.set("/tools/query_sensor_data", { body: { events: [], has_more: false, through: SIMULATION_TIME } });
    const guessed = await call(h.tools, "query_sensor_data", { latest: true, sensor_uri: "front-door", property: "Temperature" });
    expect(guessed).toMatchObject({
      status: "no_data", events: [],
      source_feedback: {
        scope: "Sensors and properties observed up to the replay clock; not a declared device inventory.",
        complete: true, filter_observation: "not_observed",
        sources: [
          { sensor_uri: "temp-hum", target_uri: "bathroom", property: "Temperature" },
          { sensor_uri: "door", target_uri: "hall", property: "DoorOpen" },
          { sensor_uri: "temp-hum", target_uri: "bathroom", property: "Humidity" },
        ],
      },
    });
    const window = await call(h.tools, "query_sensor_data", {
      sensor_uri: "door", property: "DoorOpen", start: "2025-02-14T11:00:00Z", end: "2025-02-14T12:00:00Z",
    });
    expect(window).toMatchObject({ status: "no_data", source_feedback: { filter_observation: "observed", complete: true } });
    expect(h.requests.map(({ path }) => path)).toEqual([
      "/clock", "/observations/latest", "/tools/query_sensor_data", "/observations/latest",
    ]);
  });

  it("bounds empty filtered history and latest results without cutting source identifiers", async () => {
    const h = await setup();
    const sources = Array.from({ length: 8 }, (_, index) => ({
      sensor_uri: `sensor-${index}-${"\u0001".repeat(285)}`,
      target_uri: `target-${index}-${"\u0002".repeat(285)}`,
      property: `property-${index}-${"\u0003".repeat(285)}`,
    }));
    h.replies.set("/observations/latest", { body: snapshot(sources.map((source) => ({ ...source, value: 19 }))) });
    h.replies.set("/tools/query_sensor_data", { body: { events: [], has_more: false, through: SIMULATION_TIME } });
    for (const params of [
      { sensor_uri: "missing", property: "missing", latest: true },
      { sensor_uri: "missing", property: "missing" },
    ]) {
      const result = await call(h.tools, "query_sensor_data", params);
      expect(result.status).toBe("no_data");
      expect(JSON.stringify(result).length).toBeLessThanOrEqual(16_000);
      expect(result.source_feedback).toMatchObject({ complete: false, filter_observation: "unknown" });
      const visible = (result.source_feedback as { sources: Record<string, string>[] }).sources;
      expect(visible.length).toBeLessThan(sources.length);
      expect(visible.every((source) => sources.some((candidate) =>
        JSON.stringify(candidate) === JSON.stringify(source)))).toBe(true);
    }
  });

  it("lists the whole readings that fit when an unfiltered latest snapshot exceeds result bounds", async () => {
    const h = await setup();
    const readings = Array.from({ length: 45 }, (_, index) =>
      reading(`https://example.org/home/sensor-${String(index).padStart(2, "0")}`,
        `https://example.org/home/room-${index}`, "Temperature", { value: "n".repeat(300) }));
    h.replies.set("/observations/latest", { body: snapshot(readings) });
    const result = await call(h.tools, "query_sensor_data", { latest: true });
    expect(result).toMatchObject({ status: "ok", truncated: true, has_more: false, selection: "latest_per_sensor_property" });
    const events = result.events as Record<string, unknown>[];
    expect(events.length).toBeGreaterThan(10);
    expect(events.length).toBeLessThan(readings.length);
    expect(events).toEqual(readings.slice(0, events.length));
  });

  it("omits a latest reading whose fields the result bounds would cut", async () => {
    const h = await setup();
    const whole = reading("sensor-a", "room-a", "Temperature");
    h.replies.set("/observations/latest", { body: snapshot([
      whole, reading("sensor-b", "room-b", "Temperature", { value: "x".repeat(2_000) }),
    ]) });
    expect(await call(h.tools, "query_sensor_data", { latest: true }))
      .toMatchObject({ status: "ok", events: [whole], truncated: true });
  });

  it("does not claim latest when the selected readings exceed result bounds", async () => {
    const h = await setup();
    h.replies.set("/observations/latest", { body: snapshot([reading("sensor-a", "room-a", "Temperature", { value: "x".repeat(2_000) })]) });
    const result = await call(h.tools, "query_sensor_data", { latest: true });
    expect(result).toMatchObject({ status: "incomplete" });
    expect(result.events).toBeUndefined();
  });

  it.each([
    { status: 503, body: { error: "unavailable" } },
    { body: { simulationTime: SIMULATION_TIME, readings: [{ property: "DoorOpen" }], truncated: false } },
  ])("reports latest as unavailable for a failed or malformed index reply: %j", async (reply) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = await setup();
    h.replies.set("/observations/latest", reply);
    expect(await call(h.tools, "query_sensor_data", { latest: true })).toEqual({ status: "unavailable", reason: "Home Simulator unavailable" });
  });

  it("offers only five read-only capabilities and clamps sensor reads to the replay clock", async () => {
    const h = await setup();
    expect(h.tools.map(({ name }) => name)).toEqual([
      "query_sensor_data", "get_context", "query_ontology", "query_weather", "get_agenda",
    ]);
    expect(await call(h.tools, "query_sensor_data", {
      sensor_uri: "https://example.org/door", property: "DoorOpen",
      start: "2025-02-15T08:30:00Z", end: "2030-01-01T00:00:00Z", limit: 10,
    })).toMatchObject({ status: "ok", events: [{ value: true }], through: SIMULATION_TIME, truncated: false });
    expect(h.requests).toEqual([
      { method: "GET", path: "/clock", body: {} },
      { method: "POST", path: "/tools/query_sensor_data", body: {
        sensor_uri: "https://example.org/door", property: "DoorOpen", start: "2025-02-15T08:30:00Z",
        end: SIMULATION_TIME, limit: 10,
      } },
    ]);
  });

  it.each([
    ["query_sensor_data", {}, { events: [{ value: 19.2 }], through: SIMULATION_TIME, has_more: true, next_after_sequence: 50, clock: "received_at" }, "events"],
    ["get_context", { entity_uri: "https://example.org/room" }, { entity: "https://example.org/room", properties: [{ predicate: "label", value: "Kitchen" }], has_more: true, next_offset: 50, inference: "none" }, "properties"],
    ["query_ontology", { query: "SELECT ?s WHERE { ?s ?p ?o }" }, { variables: ["s"], rows: [{ s: { value: "Kitchen", kind: "literal" } }], has_more: true, inference: "none", view: "context" }, "rows"],
    ["query_weather", { kind: "forecast", offset: 2 }, { rows: [{ temperature_c: 12 }], as_of: SIMULATION_TIME, has_more: true, next_offset: 52 }, "rows"],
    ["get_agenda", { offset: 1 }, { events: [{ activity: "exercise", start: "2025-02-15T11:00:00+01:00" }], as_of: SIMULATION_TIME, has_more: true, next_offset: 51 }, "events"],
  ] as const)("returns bounded native %s evidence, retaining clock and paging metadata", async (name, args, reply, field) => {
    const h = await setup();
    const row = "rows" in reply ? reply.rows[0] : "events" in reply ? reply.events[0] : reply.properties[0];
    h.replies.set(`/tools/${name}`, { body: {
      ...reply,
      [field]: Array.from({ length: 60 }, () => ({ ...row, note: "☀".repeat(2_000) })),
    } });
    const result = await call(h.tools, name, args);
    expect(result).toMatchObject({ status: "ok", truncated: true, has_more: true });
    expect((result[field] as unknown[]).length).toBeGreaterThan(0);
    expect((result[field] as unknown[]).length).toBeLessThanOrEqual(50);
    expect(JSON.stringify(result).length).toBeLessThanOrEqual(16_000);
    expect(JSON.stringify(result)).not.toContain("☀".repeat(1_001));
    if ("as_of" in reply) expect(result.as_of).toBe(SIMULATION_TIME);
    expect(h.requests.at(-1)).toMatchObject({ method: "POST", path: `/tools/${name}`, body: { ...args, limit: 50 } });
  });

  it("keeps whole sensor events and a usable continuation cursor when a full page exceeds the result budget", async () => {
    const h = await setup();
    const events = Array.from({ length: 50 }, (_, index) => ({
      event_id: `event-${index}`, run_id: "run-3a9a428144bdbfa4",
      timestamp: "2025-02-15T00:00:00+01:00", received_at: "2025-02-15T00:00:00+01:00",
      sensor_uri: "https://example.org/regiodeal/resource/apartment-v1/temp-hum",
      target_uri: "https://example.org/regiodeal/resource/apartment-v1/bathroom",
      property: "Temperature", event_type: "measurement", value: 19.5, unit: "celsius",
      series: "couple-apartment/temp-hum/Temperature", synthetic: true, sequence: 1_000 + index,
    }));
    h.replies.set("/tools/query_sensor_data", { body: {
      events, has_more: true, next_after_sequence: 1_049, through: SIMULATION_TIME, clock: "received_at",
    } });
    const result = await call(h.tools, "query_sensor_data");
    const visible = result.events as { sequence?: number; unit?: string }[];
    expect(visible.length).toBeLessThan(50);
    expect(visible.every((event) => event.unit === "celsius" && event.sequence !== undefined)).toBe(true);
    expect(result).toMatchObject({ has_more: true, truncated: true, next_after_sequence: visible.at(-1)!.sequence });
  });

  it("returns a two-hour window of 5-minute power readings as compact events in one result", async () => {
    const h = await setup();
    const prefix = "https://example.org/regiodeal/resource/apartment-v1/";
    const events = Array.from({ length: 25 }, (_, index) => {
      const timestamp = `2025-02-15T0${7 + Math.floor(index / 12)}:${String(index % 12 * 5).padStart(2, "0")}:00+01:00`;
      return {
        event_id: `5f0c1a2b3c4d5e6f7a8b${String(index).padStart(4, "0")}`, run_id: "run-63277a1f9c35bd64",
        timestamp, received_at: timestamp, sensor_uri: `${prefix}stove-power`, target_uri: `${prefix}stove`,
        property: "Power", event_type: "measurement", value: index < 9 ? 1500 : 0, unit: "watt",
        series: "walking-apartment/stove-power/Power", synthetic: true, sequence: 2_500 + index,
      };
    });
    h.replies.set("/tools/query_sensor_data", { body: {
      events, has_more: false, next_after_sequence: 2_524, through: SIMULATION_TIME, clock: "received_at",
    } });
    const result = await call(h.tools, "query_sensor_data", {
      sensor_uri: `${prefix}stove-power`, property: "Power",
      start: "2025-02-15T07:00:00+01:00", end: "2025-02-15T09:00:00+01:00",
    });
    expect(result).toMatchObject({ status: "ok", has_more: false, truncated: false });
    expect(result.events).toHaveLength(25);
    expect((result.events as unknown[]).at(-1)).toEqual({
      sensor_uri: `${prefix}stove-power`, target_uri: `${prefix}stove`, property: "Power",
      timestamp: "2025-02-15T09:00:00+01:00", value: 0, unit: "watt", state: "off",
      event_type: "measurement", sequence: 2_524,
    });
  });

  it.each([
    ["off at 0 W", { value: 0 }, "off"],
    ["standby just above 0 W", { value: 0.1 }, "standby"],
    ["standby just under 5 W", { value: 4.99 }, "standby"],
    ["on at 5 W", { value: 5 }, "on"],
    ["on far above 5 W", { value: 1500 }, "on"],
    ["no state for a non-watt power unit", { value: 2, unit: "kilowatt" }, undefined],
    ["no state for a non-numeric power value", { value: "1" }, undefined],
    ["no state for another property", { property: "Temperature", value: 0, unit: "degree Celsius" }, undefined],
  ] as const)("derives the power state %s, keeping the raw value", async (_case, fields, state) => {
    const h = await setup();
    const event = { sensor_uri: "plug", target_uri: "tv", property: "Power", unit: "watt", sequence: 7, ...fields };
    h.replies.set("/tools/query_sensor_data", { body: { events: [event], has_more: false, through: SIMULATION_TIME } });
    const [returned] = (await call(h.tools, "query_sensor_data")).events as Record<string, unknown>[];
    expect(returned).toEqual(state === undefined ? event : { ...event, state });
  });

  it("returns latest readings in the same compact shape with the derived power state", async () => {
    const h = await setup();
    h.replies.set("/observations/latest", { body: snapshot([
      reading("tv-power", "tv", "Power", {
        value: 80, unit: "watt", event_type: "measurement", event_id: "e1", run_id: "r1",
        received_at: "2025-02-15T09:00:00Z", series: "walking-apartment/tv-power/Power", synthetic: true,
      }),
    ]) });
    expect(await call(h.tools, "query_sensor_data", { latest: true, sensor_uri: "tv-power" })).toMatchObject({
      status: "ok", truncated: false, events: [{
        sensor_uri: "tv-power", target_uri: "tv", property: "Power", timestamp: "2025-02-15T09:00:00Z",
        value: 80, unit: "watt", state: "on", event_type: "measurement", sequence: 1,
      }],
    });
    const [event] = (await call(h.tools, "query_sensor_data", { latest: true })).events as Record<string, unknown>[];
    expect(Object.keys(event!)).toEqual([
      "sensor_uri", "target_uri", "property", "timestamp", "value", "unit", "state", "event_type", "sequence",
    ]);
  });

  it.each([
    ["query_sensor_data", { limit: 51 }],
    ["get_context", { entity_uri: "https://example.org/room", offset: -1 }],
    ["query_ontology", { query: "ASK { ?s ?p ?o }", limit: 1.5 }],
    ["query_weather", { kind: "future" }],
    ["get_agenda", { tool: "acknowledge_batch", url: "https://elsewhere.test/" }],
    ["query_sensor_data", { start: "2025-02-15T08:30:00" }],
    ["query_sensor_data", { start: "2030-01-01T00:00:00Z" }],
  ] as const)("rejects invalid %s arguments without making a bridge tool request", async (name, args) => {
    const h = await setup();
    expect(await call(h.tools, name, args)).toMatchObject({ status: "invalid_arguments" });
    expect(h.requests.map(({ path }) => path)).toEqual(["/clock"]);
  });

  it("surfaces simulator refusals as invalid arguments, including read-only ontology errors", async () => {
    const h = await setup();
    const reason = "Only local SELECT and ASK queries are supported.";
    h.replies.set("/tools/query_ontology", { status: 422, body: { error: reason } });
    expect(await call(h.tools, "query_ontology", { query: "CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }" }))
      .toEqual({ status: "invalid_arguments", reason });
    h.replies.set("/tools/query_sensor_data", { status: 422, body: { error: "Query end cannot exceed the session observation clock." } });
    expect(await call(h.tools, "query_sensor_data")).toMatchObject({ status: "invalid_arguments", reason: expect.stringContaining("clock") });
  });

  it.each([
    { status: 503, body: { error: "unavailable" } },
    { body: "not json", raw: true },
    { body: null },
    { body: { unexpected: [] } },
    { body: { events: ["not an event"], has_more: false, through: SIMULATION_TIME } },
    { status: 302, body: {}, headers: { location: "/tools/get_session" } },
  ])("reports an unavailable Home Simulator for failed or malformed bridge replies: %j", async (reply) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = await setup();
    h.replies.set("/tools/query_sensor_data", reply);
    expect(await call(h.tools, "query_sensor_data")).toMatchObject({ status: "unavailable", reason: expect.stringContaining("Home Simulator") });
    h.replies.set("/tools/get_agenda", reply);
    expect(await call(h.tools, "get_agenda")).toMatchObject({ status: "unavailable" });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(h.requests.map(({ path }) => path)).toEqual(["/clock", "/tools/query_sensor_data", "/tools/get_agenda"]);
  });

  it("reports connection refusal and timeouts as unavailable and honors cancellation", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = await setup();
    h.replies.set("/tools/get_agenda", { body: {}, hang: true });
    expect(await call(h.tools, "get_agenda")).toMatchObject({ status: "unavailable", reason: "timeout" });
    const controller = new AbortController();
    const pending = call(h.tools, "get_agenda", { limit: 1 }, controller.signal);
    controller.abort(new Error("Resident cancelled"));
    await expect(pending).rejects.toThrow("Resident cancelled");
    await h.close();
    expect(await call(h.tools, "query_sensor_data")).toMatchObject({ status: "unavailable" });
  }, 10_000);

  it("does not invent a clock or query any tools when the clock is unavailable", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = await setup();
    h.replies.set("/clock", { body: { simulationTime: "not a timestamp" } });
    const simulationTime = await h.bridge.readClock();
    expect(simulationTime).toBeUndefined();
    const tools = createHomeTools({ simulator: { bridge: h.bridge, simulationTime }, budget: h.budget });
    expect(await call(tools, "query_sensor_data")).toMatchObject({ status: "unavailable" });
    expect(h.requests.map(({ path }) => path)).toEqual(["/clock", "/clock"]);
    expect(warn).toHaveBeenCalledOnce();
  });

  it.each([
    ["query_sensor_data", {}, { events: [], has_more: false, next_after_sequence: 0, through: SIMULATION_TIME, clock: "received_at" }],
    ["get_context", {}, { entities: [], has_more: false, next_offset: 0, inference: "none" }],
    ["query_ontology", { query: "SELECT ?s WHERE { ?s ?p ?o }" }, { rows: [], variables: ["s"], has_more: false, inference: "none", view: "context" }],
    ["query_weather", {}, { rows: [], has_more: false, as_of: SIMULATION_TIME }],
    ["get_agenda", {}, { events: [], has_more: false, as_of: SIMULATION_TIME }],
  ] as const)("distinguishes empty %s evidence from an unavailable bridge", async (name, args, body) => {
    const h = await setup();
    h.replies.set(`/tools/${name}`, { body });
    expect(await call(h.tools, name, args)).toMatchObject({ status: "no_data", truncated: false });
  });

  it("clamps future sensor ends at sub-millisecond replay precision and retains earlier ends", async () => {
    const h = await setup();
    const simulationTime = "2025-02-14T22:59:59.999998+00:00";
    const tools = createHomeTools({ simulator: { bridge: h.bridge, simulationTime }, budget: h.budget });
    await call(tools, "query_sensor_data", { end: "2025-02-14T23:59:59.999999+01:00" });
    expect(h.requests.at(-1)?.body.end).toBe(simulationTime);
    await call(tools, "query_sensor_data", { end: "2025-02-14T23:59:59.999997+01:00" });
    expect(h.requests.at(-1)?.body.end).toBe("2025-02-14T23:59:59.999997+01:00");
    await call(tools, "query_sensor_data");
    expect(h.requests.at(-1)?.body.end).toBe(simulationTime);
    expect(await call(tools, "query_sensor_data", { start: "2025-02-14T22:59:59.999999Z" }))
      .toMatchObject({ status: "invalid_arguments" });
  });

  it("keeps continuation cursors at the last visible row when a result is truncated", async () => {
    const h = await setup();
    h.replies.set("/tools/query_sensor_data", { body: {
      events: Array.from({ length: 60 }, (_, index) => ({ sequence: index + 1, value: "x".repeat(2_000) })),
      has_more: false, next_after_sequence: 60, through: SIMULATION_TIME, clock: "received_at",
    } });
    const sensors = await call(h.tools, "query_sensor_data");
    const events = sensors.events as { sequence: number }[];
    expect(sensors).toMatchObject({ status: "ok", truncated: true, has_more: true, next_after_sequence: events.at(-1)!.sequence });
    h.replies.set("/tools/get_context", { body: {
      entities: Array.from({ length: 60 }, (_, index) => ({ uri: `https://example.org/${index}`, name: "x".repeat(2_000) })),
      has_more: false, next_offset: 70, inference: "none",
    } });
    const context = await call(h.tools, "get_context", { offset: 10 });
    expect(context).toMatchObject({ has_more: true, truncated: true, next_offset: 10 + (context.entities as unknown[]).length });
  });

  it("reuses equivalent tool reads and charges the existing unproductive-call budget", async () => {
    const h = await setup();
    const first = await call(h.tools, "query_sensor_data", { limit: 10, property: "DoorOpen" });
    for (let index = 0; index < 3; index += 1) {
      expect(await call(h.tools, "query_sensor_data", { property: "DoorOpen", limit: 10 })).toMatchObject({ repeated: true, result: first });
    }
    expect(h.requests.map(({ path }) => path)).toEqual(["/clock", "/tools/query_sensor_data"]);
    expect(h.budget.onUnproductive).toHaveBeenCalledOnce();
  });

  it("retains negative ontology ASK answers as evidence, not missing data", async () => {
    const h = await setup();
    h.replies.set("/tools/query_ontology", { body: { boolean: false, inference: "none", view: "context" } });
    expect(await call(h.tools, "query_ontology", { query: "ASK { ?s ?p ?o }" })).toMatchObject({ status: "ok", boolean: false });
  });

  it("refuses oversized HTTP replies instead of flooding the model", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = await setup();
    h.replies.set("/tools/get_agenda", { body: { events: [{ activity: "x".repeat(1_048_576) }], as_of: SIMULATION_TIME, has_more: false } });
    expect(await call(h.tools, "get_agenda")).toMatchObject({ status: "unavailable" });
  });

});
