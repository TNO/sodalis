import { describe, expect, it } from "vitest";
import { createHouseholdRuleSource } from "./reactiveSource.js";
import { parseReactiveRulesConfig } from "./reactiveRules.js";
import type { HouseholdContext } from "./householdContext.js";

describe("household rule reconciliation adapter", () => {
  it("uses explicit mappings and observation times, labels missing coverage, and assigns a new generation on rewind", async () => {
    let now = "2026-12-10T12:00:00Z";
    const config = parseReactiveRulesConfig({
      householdId: "test", sourceId: "replay", generation: "fixture", timeZone: "Europe/Amsterdam",
      pollMs: 5_000, freshnessMs: 120_000, recheckMs: 30_000, quietHours: null, rules: [],
      calendar: { idField: "id", titleField: "activity", startField: "start" },
      facts: [{ id: "open", source: "reading", sensor: "door-sensor", property: "DoorState",
        field: "value", observedAtField: "timestamp", trueWhen: { kind: "equals", values: ["open"] },
        falseWhen: { kind: "equals", values: ["closed"] } }],
    });
    const source = createHouseholdRuleSource(async (): Promise<HouseholdContext> => ({
      clock: { now, timeZone: config.timeZone },
      entities: { status: "unavailable", source: "fixture", collectedAt: now, data: [] },
      readings: { status: "ok", source: "fixture", collectedAt: now, observedAt: now, data: [
        { sensor_uri: "door-sensor", property: "DoorState", value: "open", timestamp: "2026-12-10T11:59:30Z" },
      ] },
      weather: { status: "unavailable", source: "fixture", collectedAt: now, data: [] },
      calendar: { status: "ok", source: "fixture", collectedAt: now, observedAt: now, data: [] },
    }), config);
    const first = await source();
    expect(first.facts.open).toEqual({ value: true, source: "fixture", observedAt: "2026-12-10T11:59:30Z",
      entityId: "door-sensor", property: "DoorState" });
    now = "2026-12-10T09:00:00Z";
    const rewound = await source();
    expect(rewound.generation).not.toBe(first.generation);
    expect(rewound.facts.open?.value).toBeUndefined();
    expect(rewound.sequence).toBeGreaterThan(first.sequence);
  });
});
