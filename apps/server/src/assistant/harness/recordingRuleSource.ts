import { readFileSync } from "node:fs";
import type { ReactiveRulesConfig, RuleSnapshot } from "./reactiveRules.js";

/** Explicit recording fixture; it is not Home Simulator telemetry. */
export function createRecordingRuleSource(
  config: ReactiveRulesConfig,
  stateFile: string,
  now: () => number = Date.now,
  cursor?: { readonly generation: string; readonly sequence: number; readonly now: string },
): () => Promise<RuleSnapshot> {
  const enabled = config.rules.filter((rule) => rule.enabled);
  const rule = enabled[0];
  if (!config.sourceId.startsWith("synthetic:")) {
    throw new Error("Recording fixture sourceId must begin with synthetic:.");
  }
  if (enabled.length !== 1 || !rule || rule.kind !== "fridge" || rule.open === rule.occupied) {
    throw new Error("Recording fixture requires exactly one enabled fridge rule with distinct facts.");
  }
  const generation = `${config.sourceId}:${config.generation}:${config.timeZone}`;
  let sequence = cursor?.generation === generation ? cursor.sequence : 0;
  return async () => {
    const state: unknown = JSON.parse(readFileSync(stateFile, "utf8"));
    if (!state || typeof state !== "object" || Array.isArray(state) ||
        !("fridgeOpen" in state) || typeof state.fridgeOpen !== "boolean" ||
        !("kitchenOccupied" in state) || typeof state.kitchenOccupied !== "boolean") {
      throw new Error("Recording fixture requires boolean fridgeOpen and kitchenOccupied.");
    }
    const instant = new Date(now()).toISOString();
    const fact = (value: boolean, entityId: string) => ({
      value, entityId, observedAt: instant, source: "synthetic recording fixture",
    });
    return {
      sourceId: config.sourceId, generation, sequence: ++sequence,
      clock: { now: instant, timeZone: config.timeZone },
      facts: {
        [rule.open]: fact(state.fridgeOpen, "synthetic:fridge"),
        [rule.occupied]: fact(state.kitchenOccupied, "synthetic:kitchen"),
      },
      sourceIssues: ["Recording fixture: fridge and occupancy states are synthetic, not Home Simulator telemetry."],
      calendar: { status: "unknown", events: [] },
    };
  };
}
