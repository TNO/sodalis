import { afterEach, describe, expect, it, vi } from "vitest";
import { HomeSimulatorBridge } from "./homeSimulator.js";
import { buildHomeSimulatorAddendum } from "./homeSimulatorCatalogue.js";
import { createHomeTools } from "./tools.js";
import { fakeHomeSimulator, SIMULATION_TIME } from "./homeSimulator.test-support.js";

const open: Awaited<ReturnType<typeof fakeHomeSimulator>>[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((bridge) => bridge.close()));
  vi.restoreAllMocks();
});
async function setup(simulationClock?: string) {
  const endpoint = await fakeHomeSimulator();
  open.push(endpoint);
  if (simulationClock) endpoint.replies.set("/clock", { body: { simulationTime: simulationClock } });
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
const NOT_PRESENT = "Entity is not present in this dataset context.";
function entity(name: string, types: string[], label = name) {
  return { uri: `https://example.org/${name}`, name: label, types };
}
/** Rejects every entity_uri as not present and serves the unfiltered listing by offset, like the Home Simulator. */
function serveContext(h: Awaited<ReturnType<typeof setup>>, entities: Record<string, unknown>[],
  page: (offset: number, limit: number) => Record<string, unknown> | number = (offset, limit) => ({
    entities: entities.slice(offset, offset + limit), has_more: offset + limit < entities.length,
    next_offset: offset + limit, inference: "none",
  })) {
  h.replies.set("/tools/get_context", { body: null,
    statusFor: (request) => request.entity_uri ? 422 : typeof page(Number(request.offset ?? 0), Number(request.limit)) === "number"
      ? page(Number(request.offset ?? 0), Number(request.limit)) as number : 200,
    respond: (request) => {
      if (request.entity_uri) return { error: NOT_PRESENT };
      const reply = page(Number(request.offset ?? 0), Number(request.limit));
      return typeof reply === "number" ? { error: "unavailable" } : reply;
    } });
}
function listingOffsets(h: Awaited<ReturnType<typeof setup>>) {
  return h.requests.filter(({ path, body }) => path === "/tools/get_context" && !body.entity_uri).map(({ body }) => body.offset);
}
async function call(tools: ReturnType<typeof createHomeTools>, name: string, params: object = {}, signal?: AbortSignal) {
  const tool = tools.find((candidate) => candidate.name === name)!;
  const result = await tool.execute("call", params as never, signal, undefined, undefined as never);
  return JSON.parse((result.content[0] as { text: string }).text) as Record<string, unknown>;
}

describe("Home Simulator replay addendum", () => {
  it("keeps catalogue guidance alongside corrective rejection guidance in tool descriptions", async () => {
    const h = await setup();
    const description = (name: string) => h.tools.find((tool) => tool.name === name)!.description;
    for (const name of ["query_sensor_data", "get_context"]) {
      expect(description(name)).toMatch(/home catalogue/i);
      expect(description(name)).toMatch(/suggested/i);
      expect(description(name)).toMatch(/wrong identifier, not missing data/i);
    }
    expect(description("query_ontology")).toMatch(/home catalogue.*unknown classes and predicates.*invalid_arguments/i);
    expect(description("query_ontology")).toMatch(/unknown_vocabulary.*get_context/i);
  });

  it("grounds the prompt in labelled context across pages and observed sources, not readings", async () => {
    const h = await setup();
    const type = (name: string) => `https://example.org/ontology#${name}`;
    const room = entity("living-room", [type("Room")], "Living room");
    const tv = entity("tv", [type("Appliance")], "Television");
    const sam = entity("sam", [type("Person")], "Sam");
    serveContext(h, [room, tv, entity("household", [type("Household")], "The household"),
      entity("door", [type("Door")], "Front door"), entity("pet", [type("Pet")], "Milo"),
      ...["Geometry", "DetectionArea", "MeasurementCapability", "Deployment"].map((kind) =>
        entity(`internal-${kind}`, [type(kind)], `Internal ${kind}`)),
      ...Array.from({ length: 41 }, (_, n) => entity(`unlabelled-${n}`, [type("Room")], `https://example.org/unlabelled-${n}`)),
      sam,
    ]);
    h.replies.set("/observations/latest", { body: snapshot([
      reading("https://example.org/sensor/tv-meter", tv.uri, "Power", { unit: "W", value: 8675309 }),
      reading("https://example.org/sensor/presence", room.uri, "Presence"),
    ]) });

    const prompt = await buildHomeSimulatorAddendum({ bridge: h.bridge, simulationTime: SIMULATION_TIME });
    expect(listingOffsets(h)).toEqual([0, 50]);
    expect(h.requests.filter(({ path }) => path === "/observations/latest")).toHaveLength(1);
    for (const text of [room.uri, tv.uri, sam.uri, "Living room", "Television", "Sam", "The household", "Front door", "Milo",
      type("Person"), type("Room"), type("Appliance"), type("Household"), type("Door"), type("Pet"),
      "sensor_uri", "target_uri", "property", "unit", "Power", "Presence", '"W"',
      "https://example.org/sensor/tv-meter", "https://example.org/sensor/presence", "query_sensor_data"]) {
      expect(prompt).toContain(text);
    }
    expect(prompt).toMatch(/tv-meter.*https:\/\/example\.org\/tv.*Television/);
    expect(prompt).not.toMatch(/internal-|unlabelled-|8675309/);
    expect(prompt).toMatch(/not current values/);
    expect(prompt).toMatch(/not proven absent/);
    expect(prompt).toContain("Simulated now:");
    expect(prompt.indexOf(sam.uri)).toBeLessThan(prompt.indexOf("Simulated now:"));
  });

  it("lists an observed sensor only in the sensor group even when it is also a device", async () => {
    const h = await setup();
    const sensor = entity("meter", ["https://example.org/Sensor", "https://example.org/Device"], "Power meter");
    const appliance = entity("kettle", ["https://example.org/Appliance"], "Kettle");
    serveContext(h, [sensor, appliance]);
    h.replies.set("/observations/latest", { body: snapshot([reading(sensor.uri, appliance.uri, "Power")]) });

    const prompt = await buildHomeSimulatorAddendum({ bridge: h.bridge, simulationTime: SIMULATION_TIME });
    expect(prompt).toContain(`"sensor_uri":"${sensor.uri}"`);
    expect(prompt).not.toContain(`"uri":"${sensor.uri}"`);
    expect(prompt).toContain(`"uri":"${appliance.uri}"`);
  });

  it("keeps sensors, rooms and people first and reports rows that did not fit", async () => {
    const h = await setup();
    const devices = Array.from({ length: 120 }, (_, n) =>
      entity(`device-${n}`, ["https://example.org/Device"], `Device ${n} ${"x".repeat(120)}`));
    serveContext(h, [...devices, entity("bedroom", ["https://example.org/Room"], "Bedroom"),
      entity("robin", ["https://example.org/Person"], "Robin")]);
    h.replies.set("/observations/latest", { body: snapshot([reading("sensor-bedroom", "https://example.org/bedroom", "Presence")]) });

    const prompt = await buildHomeSimulatorAddendum({ bridge: h.bridge, simulationTime: SIMULATION_TIME });
    const catalogue = prompt.slice(0, prompt.indexOf("Simulated now:"));
    expect(catalogue.length).toBeLessThanOrEqual(8_000);
    expect(catalogue).toMatch(/Observed sensors[\s\S]*sensor-bedroom[\s\S]*Rooms and spaces[\s\S]*Bedroom[\s\S]*People[\s\S]*Robin[\s\S]*Appliances and devices/);
    const shown = catalogue.match(/"uri":"https:\/\/example\.org\/device-\d+"/g)?.length ?? 0;
    expect(shown).toBeGreaterThan(0);
    expect(shown).toBeLessThan(120);
    expect(catalogue).toContain(`Appliances and devices: ${120 - shown} omitted`);
    expect(catalogue).toMatch(/truncated[\s\S]*get_context[\s\S]*next_offset/i);
  });

  it.each(["listing failure", "listing timeout", "snapshot failure", "snapshot from another replay clock"])(
    "keeps the clock when the catalogue is unavailable (%s)", async (failure) => {
      const h = await setup();
      serveContext(h, [entity("sam", ["https://example.org/Person"], "Sam")]);
      h.replies.set("/observations/latest", { body: snapshot([reading("sensor-a", "room-a", "Power")]) });
      if (failure === "listing failure" || failure === "listing timeout") {
        h.replies.set("/tools/get_context", { body: {}, status: 503, hang: failure === "listing timeout" });
      } else if (failure === "snapshot failure") {
        h.replies.set("/observations/latest", { status: 503, body: { error: "catching_up" } });
      } else {
        h.replies.set("/observations/latest", { body: snapshot([reading("sensor-a", "room-a", "Power")],
          { simulationTime: "2025-02-15T11:30:00Z" }) });
      }
      const prompt = await buildHomeSimulatorAddendum({ bridge: h.bridge, simulationTime: SIMULATION_TIME });
      expect(prompt).toMatch(/Home catalogue unavailable.*Discover identifiers/);
      expect(prompt).not.toMatch(/https:\/\/example\.org\/sam|sensor-a/);
      expect(prompt).toContain(`Simulated now: ${SIMULATION_TIME}`);
    }, 8_000,
  );

  it("retains available rows but marks a partial listing incomplete", async () => {
    const h = await setup();
    const sam = entity("sam", ["https://example.org/Person"], "Sam");
    serveContext(h, [], (offset) => offset === 0 ? { entities: [sam], has_more: true, next_offset: 1 } : 503);
    const prompt = await buildHomeSimulatorAddendum({ bridge: h.bridge, simulationTime: SIMULATION_TIME });
    expect(listingOffsets(h)).toEqual([0, 1]);
    expect(prompt).toContain(sam.uri);
    expect(prompt).toMatch(/listing incomplete[\s\S]*get_context[\s\S]*next_offset/i);
    expect(prompt).not.toContain("Home catalogue unavailable");
  });
});

function serveOntology(h: Awaited<ReturnType<typeof setup>>) {
  const endpoint = {
    body: { variables: ["s"], rows: [], has_more: false },
    respond: ({ query }: Record<string, unknown>) => {
      const variable = /SELECT DISTINCT \?(\w+)/i.exec(String(query))?.[1];
      if (!variable) return undefined;
      const values = String(query).includes("rdf-syntax-ns#type")
        ? ["https://example.org/app/Person"]
        : ["https://example.org/app/hasResidents", "https://example.org/app/hasResident"];
      return { variables: [variable], rows: values.map((value) => ({ [variable]: { kind: "iri", value } })), has_more: false };
    },
  };
  h.replies.set("/tools/query_ontology", endpoint);
  return endpoint;
}

describe("Home Simulator ontology vocabulary", () => {
  it("rejects an unknown class before forwarding the query and suggests the same local name", async () => {
    const h = await setup();
    const query = "PREFIX home: <https://example.org/home/> SELECT ?s WHERE { ?s a home:Person }";
    serveOntology(h);
    const result = await call(h.tools, "query_ontology", { query });
    expect(result.status).toBe("invalid_arguments");
    expect(JSON.stringify(result)).toContain("https://example.org/home/Person");
    expect(JSON.stringify(result)).toContain("https://example.org/app/Person");
    expect(result.reason).toContain("get_context");
    expect(h.requests.some(({ body }) => body.query === query)).toBe(false);
  });

  it("retries the vocabulary after a failed read and then rejects an unknown class", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = await setup();
    const recovered = serveOntology(h);
    const query = "PREFIX home: <https://example.org/home/> SELECT ?s WHERE { ?s a home:Person }";
    h.replies.set("/tools/query_ontology", {
      ...recovered,
      statusFor: ({ query }) => String(query).includes("rdf-syntax-ns#type") ? 503 : 200,
    });

    expect(await call(h.tools, "query_ontology", {
      query: "SELECT ?s WHERE { ?s a <https://example.org/app/Person> }",
    })).toMatchObject({ status: "no_data" });
    h.replies.set("/tools/query_ontology", recovered);
    expect(await call(h.tools, "query_ontology", { query })).toMatchObject({
      status: "invalid_arguments",
      unknown_vocabulary: [{
        kind: "class", iri: "https://example.org/home/Person", suggestions: ["https://example.org/app/Person"],
      }],
    });
  });

  it("rejects unknown predicates in a nested property path and ranks the same local name first", async () => {
    const h = await setup();
    const query = "PREFIX home: <https://example.org/home/> ASK { FILTER EXISTS { ?s home:hasResident/home:invented ?o } }";
    serveOntology(h);
    const result = await call(h.tools, "query_ontology", { query });
    expect(result).toMatchObject({
      status: "invalid_arguments",
      unknown_vocabulary: expect.arrayContaining([
        { kind: "predicate", iri: "https://example.org/home/hasResident", suggestions: [
          "https://example.org/app/hasResident", "https://example.org/app/hasResidents",
        ] },
        { kind: "predicate", iri: "https://example.org/home/invented", suggestions: [] },
      ]),
    });
    expect(h.requests.some(({ body }) => body.query === query)).toBe(false);
  });

  it("keeps a valid empty query as no_data and shares vocabulary reads only within the workflow", async () => {
    const h = await setup();
    serveOntology(h);
    const valid = "PREFIX app: <https://example.org/app/> SELECT ?s WHERE { ?s a app:Person ; app:hasResident <https://example.org/resource/sam> }";
    const unknown = "ASK { ?s <https://example.org/home/hasResident> ?o }";
    const ontologyRequests = () => h.requests.filter(({ path }) => path === "/tools/query_ontology");
    expect(ontologyRequests()).toHaveLength(0);
    const [empty, rejected] = await Promise.all([
      call(h.tools, "query_ontology", { query: valid }), call(h.tools, "query_ontology", { query: unknown }),
    ]);
    expect(empty).toMatchObject({ status: "no_data", rows: [] });
    expect(rejected).toMatchObject({ status: "invalid_arguments" });
    expect(ontologyRequests()).toHaveLength(3);
    expect(ontologyRequests().at(-1)?.body.query).toBe(valid);
    const nextTools = createHomeTools({ simulator: { bridge: h.bridge, simulationTime: SIMULATION_TIME }, budget: h.budget });
    expect(await call(nextTools, "query_ontology", { query: valid })).toMatchObject({ status: "no_data" });
    expect(ontologyRequests()).toHaveLength(6);
  });

  it("forwards unparseable SPARQL unchanged even when vocabulary is known", async () => {
    const h = await setup();
    const lookup = serveOntology(h);
    const query = "  ASK { ?s <https://example.org/home/missing>   ";
    const error = "Simulator SPARQL parse error";
    h.replies.set("/tools/query_ontology", {
      ...lookup, body: { error },
      statusFor: (body) => body.query === query ? 422 : 200,
    });
    expect(await call(h.tools, "query_ontology", { query })).toMatchObject({ status: "invalid_arguments", reason: error });
    expect(h.requests.at(-1)?.body.query).toBe(query);
  });

  it.each(["unavailable", "truncated", "malformed"])("forwards the query when one vocabulary read is %s", async (failure) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = await setup();
    const lookup = serveOntology(h);
    const isClassRead = (body: Record<string, unknown>) => String(body.query).includes("rdf-syntax-ns#type");
    h.replies.set("/tools/query_ontology", {
      ...lookup,
      statusFor: (body) => failure === "unavailable" && isClassRead(body) ? 503 : 200,
      respond: (body) => {
        if (!isClassRead(body)) return lookup.respond(body);
        if (failure === "malformed") return { variables: ["unexpected"], rows: [], has_more: false };
        return { ...lookup.respond(body), has_more: true };
      },
    });
    const query = "SELECT ?s WHERE { ?s <https://example.org/home/hasResident> ?o }";
    expect(await call(h.tools, "query_ontology", { query })).toMatchObject({ status: "no_data" });
    expect(h.requests.at(-1)?.body.query).toBe(query);
  });
});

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
    expect(guessed).toEqual({
      status: "invalid_arguments",
      reason: expect.stringMatching(/copy sensor_uri and property exactly.*does not prove the home lacks/i),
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
    expect(window).toMatchObject({ status: "no_data", events: [], source_feedback: { filter_observation: "observed", complete: true } });
    expect(h.requests.map(({ path }) => path)).toEqual([
      "/clock", "/observations/latest", "/tools/query_sensor_data", "/observations/latest",
    ]);
  });

  it("ranks the matching TV sensor first and suggests a corrected retry without executing it", async () => {
    const h = await setup();
    const tv = { sensor_uri: "urn:home:sensor:tv-main-power", target_uri: "urn:home:living-room-tv", property: "Power" };
    h.replies.set("/observations/latest", { body: snapshot([
      reading("urn:home:sensor:stove-power", "urn:home:stove", "Power"),
      reading(tv.sensor_uri, tv.target_uri, tv.property),
    ]) });
    const rejected = await call(h.tools, "query_sensor_data", {
      latest: true, sensor_uri: "urn:guessed:sensor_tv-power", property: "Power",
    });
    expect(rejected).toMatchObject({
      status: "invalid_arguments",
      reason: expect.stringMatching(/^wrong identifier, not missing data.*retry.*does not prove the home lacks/i),
      suggested: tv,
    });
    expect((rejected.source_feedback as { sources: unknown[] }).sources[0]).toEqual(tv);
    expect(h.requests.map(({ path }) => path)).toEqual(["/clock", "/observations/latest"]);
  });

  it("offers both equally similar TVs without suggesting one over the other", async () => {
    const h = await setup();
    const living = { sensor_uri: "urn:home:living-tv-power", target_uri: "urn:home:living-tv", property: "Power" };
    const bedroom = { sensor_uri: "urn:home:bedroom-tv-power", target_uri: "urn:home:bedroom-tv", property: "Power" };
    h.replies.set("/observations/latest", { body: snapshot([
      reading("urn:home:oven-power", "urn:home:oven", "Power"),
      reading(living.sensor_uri, living.target_uri, living.property),
      reading(bedroom.sensor_uri, bedroom.target_uri, bedroom.property),
    ]) });
    const rejected = await call(h.tools, "query_sensor_data", { latest: true, sensor_uri: "urn:guess:tv-power" });
    expect(rejected).toMatchObject({
      status: "invalid_arguments",
      reason: expect.stringMatching(/ask the resident or query each candidate/i),
    });
    expect(rejected).not.toHaveProperty("suggested");
    expect((rejected.source_feedback as { sources: unknown[] }).sources.slice(0, 2))
      .toEqual(expect.arrayContaining([living, bedroom]));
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

  it("marks a raw history page with more readings as partial evidence for its window", async () => {
    const h = await setup();
    const event = reading("https://example.org/tv-plug", "https://example.org/tv", "Power", { value: 0, unit: "watt" });
    h.replies.set("/tools/query_sensor_data", { body: {
      events: [event], has_more: true, next_after_sequence: 1, through: SIMULATION_TIME, clock: "received_at",
    } });
    const partial = await call(h.tools, "query_sensor_data", { start: "2025-02-15T00:00:00+01:00" });
    expect(partial).toMatchObject({ status: "ok", has_more: true, next_after_sequence: 1 });
    expect(partial.partial_evidence).toBe(
      "This page covers only part of the window; it is not evidence that a value never occurred. " +
      "For whole-window questions use summary or changes.");

    h.replies.set("/tools/query_sensor_data", { body: {
      events: [event], has_more: false, next_after_sequence: 1, through: SIMULATION_TIME, clock: "received_at",
    } });
    const whole = await call(h.tools, "query_sensor_data", { start: "2025-02-15T01:00:00+01:00" });
    expect(whole).toMatchObject({ status: "ok", has_more: false });
    expect(whole).not.toHaveProperty("partial_evidence");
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

  it("lists copyable candidate entities when get_context rejects a guessed entity_uri", async () => {
    const h = await setup();
    const reason = "Entity is not present in this dataset context.";
    const listing = { entities: [
      { uri: "https://example.org/walking-v1/home", name: "Sam's apartment", types: ["https://example.org/Home"] },
      { uri: "https://example.org/walking-v1/sam", name: "Sam", types: ["https://example.org/Person"] },
    ], has_more: false, next_offset: 50, inference: "none" };
    h.replies.set("/tools/get_context", { body: null,
      statusFor: (request) => request.entity_uri ? 422 : 200,
      respond: (request) => request.entity_uri ? { error: reason } : listing });
    expect(await call(h.tools, "get_context", { entity_uri: "home:house_01" })).toEqual({
      status: "invalid_arguments",
      reason: expect.stringMatching(/not present.*copy one uri exactly from candidates/i),
      candidates: [
        { uri: "https://example.org/walking-v1/home", label: "Sam's apartment", types: ["https://example.org/Home"] },
        { uri: "https://example.org/walking-v1/sam", label: "Sam", types: ["https://example.org/Person"] },
      ],
      candidates_truncated: false, listing_complete: true, listed_entities: 2,
    });
    expect(h.requests.filter(({ path }) => path === "/tools/get_context").map(({ body }) => body)).toEqual([
      { entity_uri: "home:house_01", limit: 50 }, { limit: 50, offset: 0 },
    ]);
  });

  it("selects type-diverse candidates without duplicates, keeping untyped and multiply typed entities", async () => {
    const h = await setup();
    const [kitchen, oven, mystery, both] = ["urn:x:Room", "urn:y:Appliance", "urn:z:Thing", "urn:w:Mixed"];
    serveContext(h, [
      entity("kitchen", [kitchen!]), entity("oven", [oven!, both!, oven!]),
      { uri: "https://example.org/untyped", name: "Untyped" }, entity("odd", [mystery!, both!]),
    ]);
    const result = await call(h.tools, "get_context", { entity_uri: "home" });
    expect(result).toMatchObject({ candidates_truncated: false, listing_complete: true, listed_entities: 4 });
    expect(result.candidates).toEqual([
      { uri: "https://example.org/kitchen", label: "kitchen", types: [kitchen] },
      { uri: "https://example.org/oven", label: "oven", types: [oven, both] },
      { uri: "https://example.org/untyped", label: "Untyped", types: [] },
      { uri: "https://example.org/odd", label: "odd", types: [mystery, both] },
    ]);
  });

  it("prefers rare types over a large common type and reports per-type omissions within budget", async () => {
    const h = await setup();
    const device = "https://example.org/ontology#Device";
    const entities = [
      ...Array.from({ length: 300 }, (_, index) => entity(`device-${index}`, [device], `Device number ${index} in the home`)),
      entity("sam", ["https://example.org/ontology#Person"], "Sam"),
      entity("walking-v1", ["https://example.org/ontology#Household", "https://example.org/ontology#Group"], "walking-v1"),
      { uri: "https://example.org/loose", name: "Loose" },
    ];
    serveContext(h, entities);
    const result = await call(h.tools, "get_context", { entity_uri: "home" });
    expect(JSON.stringify(result).length).toBeLessThanOrEqual(12_000);
    const candidates = result.candidates as { uri: string }[];
    const uris = candidates.map(({ uri }) => uri);
    expect(uris).toEqual(expect.arrayContaining([
      "https://example.org/sam", "https://example.org/walking-v1", "https://example.org/loose", "https://example.org/device-0",
    ]));
    expect(new Set(uris).size).toBe(uris.length);
    const devices = candidates.length - 3;
    expect(devices).toBeGreaterThan(0);
    expect(result).toMatchObject({
      candidates_truncated: true, listing_complete: true, listed_entities: 303, included_candidates: candidates.length,
      continuation: expect.stringMatching(/omit entity_uri.*offset.*next_offset/i),
    });
    expect(result.type_counts).toEqual([
      { type: null, listed: 1, included: 1, omitted: 0 },
      { type: "https://example.org/ontology#Group", listed: 1, included: 1, omitted: 0 },
      { type: "https://example.org/ontology#Household", listed: 1, included: 1, omitted: 0 },
      { type: "https://example.org/ontology#Person", listed: 1, included: 1, omitted: 0 },
      { type: device, listed: 300, included: devices, omitted: 300 - devices },
    ]);
  });

  it("ranks similar context entities ahead of type-diverse fallback within the feedback bound", async () => {
    const h = await setup();
    const device = "urn:home:Device";
    const door = entity("door-113", [device], "Voordeur");
    const doorSensor = entity("sensor-114", [device], "Voordeur sensor");
    const room = entity("kitchen", ["urn:home:Room"]);
    serveContext(h, [
      ...Array.from({ length: 200 }, (_, index) => entity(`device-${index}`, [device], `Device ${index}`)),
      doorSensor, door, room,
    ]);
    const result = await call(h.tools, "get_context", { entity_uri: "urn:guess:voordeurr" });
    expect(result).toMatchObject({
      status: "invalid_arguments",
      reason: expect.stringMatching(/^wrong identifier, not missing data.*retry/i),
      suggested: { uri: door.uri, label: door.name, types: door.types },
      candidates_truncated: true, listing_complete: true, listed_entities: 203,
    });
    expect(JSON.stringify(result).length).toBeLessThanOrEqual(12_000);
    const uris = (result.candidates as { uri: string }[]).map(({ uri }) => uri);
    expect(uris.slice(0, 3)).toEqual([door.uri, doorSensor.uri, room.uri]);
    expect(listingOffsets(h)).toEqual([0, 50, 100, 150, 200]);
    expect(h.requests.filter(({ body }) => body.entity_uri).map(({ body }) => body.entity_uri))
      .toEqual(["urn:guess:voordeurr"]);
  });

  it("pages the context listing so a candidate on the last page is surfaced with its types", async () => {
    const h = await setup();
    const entities = [
      ...Array.from({ length: 100 }, (_, index) => entity(`device-${index}`, ["https://example.org/Device"])),
      entity("sam", ["https://example.org/Person"], "Sam"),
    ];
    serveContext(h, entities);
    const result = await call(h.tools, "get_context", { entity_uri: "home" });
    expect(result).toMatchObject({ status: "invalid_arguments", listing_complete: true, listed_entities: 101 });
    expect(result.candidates).toContainEqual({ uri: "https://example.org/sam", label: "Sam", types: ["https://example.org/Person"] });
    expect(listingOffsets(h)).toEqual([0, 50, 100]);
  });

  it.each([
    ["a repeated next_offset", (offset: number) => ({ entities: [entity(`e${offset}`, ["urn:t"])], has_more: true, next_offset: offset }),
      [0], [0], /unusable next_offset/, undefined],
    ["a skipping next_offset", (offset: number) => ({ entities: [entity(`e${offset}`, ["urn:t"])], has_more: true, next_offset: offset + 7 }),
      [0], [0], /unusable next_offset/, undefined],
    ["a later-page failure", (offset: number) => offset === 0
      ? { entities: [entity("e0", ["urn:t"])], has_more: true, next_offset: 1 } : 503,
      [0], [0, 1], /offset 1 could not be read/, 1],
    ["the page cap", (offset: number) => ({ entities: [entity(`e${offset}`, ["urn:t"])], has_more: true, next_offset: offset + 1 }),
      [0, 1, 2, 3, 4, 5, 6, 7], [0, 1, 2, 3, 4, 5, 6, 7], /cap of 8 pages \(8 listed entities\)/, 8],
  ] as const)("reports an incomplete candidate scan after %s while keeping earlier candidates", async (_, page, offsets, requested, reason, next) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = await setup();
    serveContext(h, [], page);
    const result = await call(h.tools, "get_context", { entity_uri: "home" });
    expect(result).toMatchObject({
      status: "invalid_arguments", reason: expect.stringMatching(/not known to be absent/),
      candidates: offsets.map((offset) => ({ uri: `https://example.org/e${offset}` })),
      candidates_truncated: false, listing_complete: false, listing_incomplete_reason: expect.stringMatching(reason),
      continuation: expect.stringMatching(/omit entity_uri/),
    });
    expect(result.listing_next_offset).toBe(next);
    expect(listingOffsets(h)).toEqual(requested);
  });

  it("leaves other get_context refusals, entity reads and ordinary paged listings unchanged", async () => {
    const h = await setup();
    const read = { entity: "https://example.org/sam", properties: [{ predicate: "urn:name", value: "Sam" }], has_more: false };
    const page = { entities: [entity("sam", ["urn:Person"])], has_more: true, next_offset: 51 };
    h.replies.set("/tools/get_context", { body: null,
      statusFor: (request) => request.entity_uri === "bad" ? 422 : 200,
      respond: (request) => request.entity_uri === "bad" ? { error: "entity_uri must be an absolute IRI." }
        : request.entity_uri ? read : page });
    expect(await call(h.tools, "get_context", { entity_uri: "bad" }))
      .toEqual({ status: "invalid_arguments", reason: "entity_uri must be an absolute IRI." });
    expect(await call(h.tools, "get_context", { entity_uri: "https://example.org/sam" }))
      .toMatchObject({ ...read, status: "ok" });
    expect(await call(h.tools, "get_context", { offset: 50 })).toMatchObject({ ...page, status: "ok" });
    expect(h.requests.filter(({ path }) => path === "/tools/get_context").map(({ body }) => body)).toEqual([
      { entity_uri: "bad", limit: 50 }, { entity_uri: "https://example.org/sam", limit: 50 }, { offset: 50, limit: 50 },
    ]);
  });

  it("keeps the original get_context refusal when candidates cannot be fetched", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = await setup();
    const reason = "Entity is not present in this dataset context.";
    h.replies.set("/tools/get_context", { body: null,
      statusFor: (request) => request.entity_uri ? 422 : 503,
      respond: (request) => ({ error: request.entity_uri ? reason : "unavailable" }) });
    expect(await call(h.tools, "get_context", { entity_uri: "home:house_01" })).toEqual({ status: "invalid_arguments", reason });
    expect(warn).toHaveBeenCalledTimes(1);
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

  describe("change-only and summary history", () => {
    const prefix = "https://example.org/regiodeal/resource/walking-v1/";
    const END_OF_DAY = "2025-02-15T22:59:59.500000+00:00";
    /** Day-1 stove: 1500 W at these local periods, otherwise 0 W, every 5 minutes. */
    const STOVE_ON = [["08:00", "08:45"], ["11:45", "12:05"], ["14:55", "15:10"], ["17:05", "17:20"], ["17:30", "18:35"]];
    const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
    const clock = (total: number) => `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
    function stoveDay() {
      return Array.from({ length: 288 }, (_, index) => {
        const time = clock(index * 5);
        const on = STOVE_ON.some(([from, to]) => minutes(time) >= minutes(from!) && minutes(time) < minutes(to!));
        const timestamp = `2025-02-15T${time}:00+01:00`;
        return {
          event_id: `event-${index}`, run_id: "run-63277a1f9c35bd64", timestamp, received_at: timestamp,
          sensor_uri: `${prefix}stove-power`, target_uri: `${prefix}stove`, property: "Power", event_type: "measurement",
          value: on ? 1500 : 0, unit: "watt", series: "walking-apartment/stove-power/Power", synthetic: true,
          sequence: 1_000 + index * 3,
        };
      });
    }
    /** Serves history pages as the simulator does: ascending sequence after the cursor, at most `limit`. */
    function serveHistory(h: Awaited<ReturnType<typeof setup>>, events: Record<string, unknown>[]) {
      h.replies.set("/tools/query_sensor_data", { body: null, respond: (request) => {
        const after = Number(request.after_sequence ?? 0);
        const rest = events.filter((event) => Number(event.sequence) > after);
        const page = rest.slice(0, Number(request.limit));
        return {
          events: page, has_more: rest.length > page.length,
          next_after_sequence: page.at(-1)?.sequence ?? after, through: SIMULATION_TIME, clock: "received_at",
        };
      } });
    }
    function stoveReading(time: string, value: number, state: string) {
      return { timestamp: `2025-02-15T${time}:00+01:00`, value, state, sequence: 1_000 + (minutes(time) / 5) * 3 };
    }
    const history = (h: Awaited<ReturnType<typeof setup>>) => h.requests.filter(({ path }) => path === "/tools/query_sensor_data");

    it("reduces a full day of 5-minute power readings to its on/off periods", async () => {
      const h = await setup(END_OF_DAY);
      serveHistory(h, stoveDay());
      const result = await call(h.tools, "query_sensor_data", {
        sensor_uri: `${prefix}stove-power`, property: "Power", changes: true,
        start: "2025-02-15T00:00:00+01:00",
      });
      expect(result).toMatchObject({ status: "ok", selection: "changes_per_sensor_property", truncated: false, has_more: false });
      expect(result.series).toEqual([{
        sensor_uri: `${prefix}stove-power`, target_uri: `${prefix}stove`, property: "Power", unit: "watt", count: 288,
        initial: stoveReading("00:00", 0, "off"),
        changes: [
          ["08:00", 1500, "on"], ["08:45", 0, "off"], ["11:45", 1500, "on"], ["12:05", 0, "off"],
          ["14:55", 1500, "on"], ["15:10", 0, "off"], ["17:05", 1500, "on"], ["17:20", 0, "off"],
          ["17:30", 1500, "on"], ["18:35", 0, "off"],
        ].map(([time, value, state]) => stoveReading(String(time), Number(value), String(state))),
        last: stoveReading("23:55", 0, "off"),
      }]);
      expect(history(h).map(({ body }) => [body.after_sequence, body.limit])).toEqual([[0, 250], [1_000 + 249 * 3, 250]]);
      expect(history(h)[0]!.body).toMatchObject({ sensor_uri: `${prefix}stove-power`, property: "Power", end: END_OF_DAY });
      expect(history(h)[0]!.body).not.toHaveProperty("changes");
    });

    it("still shows the steady state of a window without changes", async () => {
      const h = await setup(END_OF_DAY);
      serveHistory(h, stoveDay().slice(0, 24));
      const result = await call(h.tools, "query_sensor_data", { property: "Power", changes: true, start: "2025-02-15T00:00:00+01:00" });
      expect(result).toMatchObject({ status: "ok", truncated: false });
      expect(result).not.toHaveProperty("omitted");
      expect(result.series).toEqual([expect.objectContaining({
        count: 24, initial: stoveReading("00:00", 0, "off"), changes: [], last: stoveReading("01:55", 0, "off"),
      })]);
    });

    it("reports the state at a window start that falls mid-state as initial, not as a change", async () => {
      const h = await setup(END_OF_DAY);
      serveHistory(h, stoveDay().filter(({ timestamp }) => timestamp >= "2025-02-15T08:15" && timestamp < "2025-02-15T09:01"));
      const result = await call(h.tools, "query_sensor_data", { property: "Power", changes: true, start: "2025-02-15T08:15:00+01:00" });
      expect(result.series).toEqual([expect.objectContaining({
        count: 10, initial: stoveReading("08:15", 1500, "on"), changes: [stoveReading("08:45", 0, "off")],
        last: stoveReading("09:00", 0, "off"),
      })]);
    });

    it("names every series dropped for result size with how to request it", async () => {
      const h = await setup(END_OF_DAY);
      const flicker = stoveDay().map((event, index) => ({
        ...event, sensor_uri: `${prefix}tv-power`, target_uri: `${prefix}tv`, value: index % 2 === 0 ? 0 : 80, sequence: event.sequence + 1,
      }));
      const steady = stoveDay().slice(0, 3).map((event) => ({ ...event, sensor_uri: `${prefix}lamp-power`, sequence: event.sequence + 2 }));
      serveHistory(h, [...stoveDay(), ...flicker, ...steady].sort((a, b) => a.sequence - b.sequence));
      const result = await call(h.tools, "query_sensor_data", { property: "Power", changes: true, start: "2025-02-15T00:00:00+01:00" });
      expect(result).toMatchObject({
        status: "ok", truncated: true,
        omitted: [{ sensor_uri: `${prefix}tv-power`, property: "Power", count: 288 }],
        omitted_reason: expect.stringMatching(/request.*sensor_uri and property/i),
      });
      expect((result.series as { sensor_uri: string }[]).map(({ sensor_uri }) => sensor_uri))
        .toEqual([`${prefix}stove-power`, `${prefix}lamp-power`]);
    });

    it("names summary series dropped for result size", async () => {
      const h = await setup(END_OF_DAY);
      const events = Array.from({ length: 80 }, (_, index) => ({
        ...stoveDay()[0]!, sensor_uri: `${prefix}plug-${index}-power`, sequence: index + 1,
      }));
      serveHistory(h, events);
      const result = await call(h.tools, "query_sensor_data", { summary: true });
      const listed = (result.series as { sensor_uri: string }[]).map(({ sensor_uri }) => sensor_uri);
      const omitted = result.omitted as { sensor_uri: string; property: string; count: number }[];
      expect(result).toMatchObject({ status: "ok", truncated: true, omitted_reason: expect.stringMatching(/sensor_uri and property/) });
      expect(omitted.length).toBeGreaterThan(0);
      expect(omitted).toContainEqual({ sensor_uri: `${prefix}plug-79-power`, property: "Power", count: 1 });
      expect([...listed, ...omitted.map(({ sensor_uri }) => sensor_uri)].sort())
        .toEqual(events.map(({ sensor_uri }) => sensor_uri).sort());
    });

    it("orders changes and summaries by measurement time when a reading arrives late", async () => {
      const h = await setup(END_OF_DAY);
      const reading = (time: string, value: number, sequence: number) => ({
        ...stoveDay()[0]!, timestamp: `2025-02-15T${time}:00+01:00`, value, sequence,
      });
      serveHistory(h, [reading("08:00", 0, 1), reading("08:10", 0, 2), reading("08:05", 1500, 3)]);
      const changes = await call(h.tools, "query_sensor_data", { property: "Power", changes: true, start: "2025-02-15T00:00:00+01:00" });
      expect(changes.series).toEqual([expect.objectContaining({
        count: 3,
        initial: { timestamp: "2025-02-15T08:00:00+01:00", value: 0, state: "off", sequence: 1 },
        changes: [
          { timestamp: "2025-02-15T08:05:00+01:00", value: 1500, state: "on", sequence: 3 },
          { timestamp: "2025-02-15T08:10:00+01:00", value: 0, state: "off", sequence: 2 },
        ],
        last: { timestamp: "2025-02-15T08:10:00+01:00", value: 0, state: "off", sequence: 2 },
      })]);
      const summary = await call(h.tools, "query_sensor_data", { property: "Power", summary: true, start: "2025-02-15T00:00:00+01:00" });
      expect(summary.series).toEqual([expect.objectContaining({
        last: { timestamp: "2025-02-15T08:10:00+01:00", value: 0, state: "off", sequence: 2 },
      })]);
    });

    it("keeps an empty window of an observed sensor as no_data with source feedback", async () => {
      const h = await setup();
      serveHistory(h, []);
      h.replies.set("/observations/latest", { body: snapshot([reading(`${prefix}stove-power`, `${prefix}stove`, "Power")]) });
      expect(await call(h.tools, "query_sensor_data", { sensor_uri: `${prefix}stove-power`, summary: true }))
        .toMatchObject({ status: "no_data", series: [], source_feedback: { filter_observation: "observed", complete: true } });
    });

    it("refuses a guessed sensor_uri with the observed sources to copy instead of claiming no data", async () => {
      const h = await setup();
      serveHistory(h, []);
      h.replies.set("/observations/latest", { body: snapshot([reading(`${prefix}stove-power`, `${prefix}stove`, "Power")]) });
      expect(await call(h.tools, "query_sensor_data", { sensor_uri: "urn:infai:ses:smart-home:home:stove", changes: true })).toEqual({
        status: "invalid_arguments",
        reason: expect.stringMatching(/^wrong identifier, not missing data.*copy sensor_uri and property exactly.*does not prove the home lacks/i),
        suggested: { sensor_uri: `${prefix}stove-power`, target_uri: `${prefix}stove`, property: "Power" },
        source_feedback: {
          scope: "Sensors and properties observed up to the replay clock; not a declared device inventory.",
          complete: true, filter_observation: "not_observed",
          sources: [{ sensor_uri: `${prefix}stove-power`, target_uri: `${prefix}stove`, property: "Power" }],
        },
      });
    });

    it("refuses a guessed sensor_uri when more observed sources exist than the feedback lists", async () => {
      const h = await setup();
      serveHistory(h, []);
      const lamps = Array.from({ length: 8 }, (_, i) => reading(`${prefix}lamp-${i}`, `${prefix}room-${i}`, "Power"));
      h.replies.set("/observations/latest", { body: snapshot([...lamps, reading(`${prefix}stove-power`, `${prefix}stove`, "Power")]) });
      const result = await call(h.tools, "query_sensor_data", { sensor_uri: "urn:infai:ses:smart-home:home:stove", changes: true });
      expect(result).toMatchObject({
        status: "invalid_arguments",
        suggested: { sensor_uri: `${prefix}stove-power` },
        source_feedback: { complete: false, filter_observation: "not_observed" },
      });
      const { sources } = result.source_feedback as { sources: { sensor_uri: string }[] };
      expect(sources).toHaveLength(8);
      expect(sources[0]?.sensor_uri).toBe(`${prefix}stove-power`);
    });

    it("fails explicitly instead of answering from a partial scan beyond eight pages", async () => {
      const h = await setup(END_OF_DAY);
      const events = Array.from({ length: 2_001 }, (_, index) => ({ ...stoveDay()[0]!, sequence: index + 1 }));
      serveHistory(h, events);
      expect(await call(h.tools, "query_sensor_data", { changes: true })).toEqual({
        status: "incomplete",
        reason: "The window holds more than 2000 readings; narrow it with sensor_uri, property or a shorter start/end window.",
      });
      expect(history(h)).toHaveLength(8);
    });

    it("summarizes temperature min/max with timestamps and counts boolean presence", async () => {
      const h = await setup();
      const temperature = [19.5, 18.25, 21, 18.25, 20].map((value, index) => ({
        sensor_uri: `${prefix}temp-hum`, target_uri: `${prefix}bathroom`, property: "Temperature", unit: "celsius",
        event_type: "measurement", value, timestamp: `2025-02-15T0${index + 4}:00:00+01:00`, sequence: 10 + index * 2,
      }));
      const presence = [false, true, false].map((value, index) => ({
        sensor_uri: `${prefix}bathroom-presence`, target_uri: `${prefix}bathroom`, property: "Presence", unit: "boolean",
        event_type: "state", value, timestamp: `2025-02-15T0${index + 4}:30:00+01:00`, sequence: 11 + index * 2,
      }));
      serveHistory(h, [...temperature, ...presence].sort((a, b) => a.sequence - b.sequence));
      const result = await call(h.tools, "query_sensor_data", { summary: true, start: "2025-02-15T04:00:00+01:00" });
      expect(result).toMatchObject({ status: "ok", selection: "summary_per_sensor_property", truncated: false, scanned: 8 });
      expect(result.series).toEqual([
        {
          sensor_uri: `${prefix}temp-hum`, target_uri: `${prefix}bathroom`, property: "Temperature", unit: "celsius", count: 5,
          first: { timestamp: "2025-02-15T04:00:00+01:00", value: 19.5, sequence: 10 },
          last: { timestamp: "2025-02-15T08:00:00+01:00", value: 20, sequence: 18 },
          min: { timestamp: "2025-02-15T05:00:00+01:00", value: 18.25, sequence: 12 },
          max: { timestamp: "2025-02-15T06:00:00+01:00", value: 21, sequence: 14 },
        },
        {
          sensor_uri: `${prefix}bathroom-presence`, target_uri: `${prefix}bathroom`, property: "Presence", unit: "boolean", count: 3,
          first: { timestamp: "2025-02-15T04:30:00+01:00", value: false, sequence: 11 },
          last: { timestamp: "2025-02-15T06:30:00+01:00", value: false, sequence: 15 },
        },
      ]);
    });

    it.each([
      { changes: true, summary: true },
      { changes: true, latest: true },
      { summary: true, latest: true },
      { changes: true, after_sequence: 3 },
      { summary: true, after_sequence: 3 },
    ])("refuses %j with a corrective reason and no bridge request", async (args) => {
      const h = await setup();
      expect(await call(h.tools, "query_sensor_data", args)).toEqual({
        status: "invalid_arguments",
        reason: "changes and summary scan a whole start/end window: use one of them, without latest or after_sequence. For current state use latest=true alone.",
      });
      expect(h.requests.map(({ path }) => path)).toEqual(["/clock"]);
    });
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
