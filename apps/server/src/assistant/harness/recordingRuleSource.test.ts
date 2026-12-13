import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createRecordingRuleSource } from "./recordingRuleSource.js";
import { ReactiveHouseholdRules, type ReactiveRulesConfig } from "./reactiveRules.js";

const config: ReactiveRulesConfig = {
  householdId: "recording", sourceId: "synthetic:recording", generation: "demo",
  timeZone: "Europe/Amsterdam", pollMs: 1000, freshnessMs: 120000, recheckMs: 30000,
  quietHours: null, calendar: { idField: "id", titleField: "title", startField: "start" },
  facts: [
    { id: "open", source: "reading", sensor: "synthetic:fridge", property: "open", field: "value",
      observedAtField: "timestamp", trueWhen: { kind: "equals", values: [true] }, falseWhen: { kind: "equals", values: [false] } },
    { id: "occupied", source: "reading", sensor: "synthetic:kitchen", property: "occupied", field: "value",
      observedAtField: "timestamp", trueWhen: { kind: "equals", values: [true] }, falseWhen: { kind: "equals", values: [false] } },
  ],
  rules: [{ id: "fridge", enabled: true, kind: "fridge", subject: "synthetic:fridge", open: "open", occupied: "occupied", delayMs: 60000 }],
};

describe("synthetic recording rule source", () => {
  it("does not allow recording data to masquerade as simulator telemetry", () => {
    expect(() => createRecordingRuleSource({ ...config, sourceId: "home-simulator-replay" }, "/fixture.json"))
      .toThrow(/synthetic:/);
  });

  it("uses explicit fixture state and a progressing clock, deferring occupied and cancelling closed doors", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sodalis-recording-source-"));
    const state = join(dir, "state.json");
    const engine = new ReactiveHouseholdRules(":memory:", config);
    let now = Date.parse("2026-12-14T09:00:00Z");
    const source = createRecordingRuleSource(config, state, () => now);
    const write = (fridgeOpen: boolean, kitchenOccupied: boolean) =>
      writeFileSync(state, JSON.stringify({ fridgeOpen, kitchenOccupied }));
    try {
      write(true, true);
      engine.reconcile(await source());
      now += 60_000;
      engine.reconcile(await source());
      expect(engine.pending()).toHaveLength(0);
      write(true, false);
      now += 30_000;
      const current = await source();
      expect(current.facts.open?.source).toBe("synthetic recording fixture");
      engine.reconcile(current);
      expect(engine.pending()).toHaveLength(1);
      write(false, false);
      now += 1_000;
      engine.reconcile(await source());
      expect(engine.pending()).toHaveLength(0);
      writeFileSync(state, '{"fridgeOpen":true}');
      await expect(source()).rejects.toThrow("Recording fixture");
    } finally {
      engine.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
