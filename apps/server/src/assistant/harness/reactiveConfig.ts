import { mkdirSync, readFileSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import { HomeSimulatorBridge } from "./homeSimulator.js";
import { buildSimulatorHouseholdContext } from "./householdContext.js";
import { ReactiveHouseholdRules, parseReactiveRulesConfig } from "./reactiveRules.js";
import { ReactiveHouseholdRuntime } from "./reactiveRuntime.js";
import { createHouseholdRuleSource } from "./reactiveSource.js";
import type { CompanionWorkflows } from "./workflow.js";

export async function createReactiveRuntimeFromEnv(settings: {
  readonly COMPANION_RULES_FILE?: string;
  readonly COMPANION_RULES_DB?: string;
  readonly HOME_SIMULATOR_BRIDGE_URL?: string;
  readonly HOUSEHOLD_TIME_ZONE?: string;
}, workflows: CompanionWorkflows | undefined): Promise<ReactiveHouseholdRuntime | undefined> {
  const file = settings.COMPANION_RULES_FILE?.trim();
  const database = settings.COMPANION_RULES_DB?.trim();
  if (!file) {
    if (database) throw new Error("COMPANION_RULES_DB requires COMPANION_RULES_FILE.");
    return undefined;
  }
  if (!workflows || !settings.HOME_SIMULATOR_BRIDGE_URL?.trim()) throw new Error("Reactive rules require Pi and a Home Simulator bridge.");
  if (!isAbsolute(file) || !database || !isAbsolute(database)) throw new Error("COMPANION_RULES_FILE and COMPANION_RULES_DB must be absolute local paths.");
  const config = parseReactiveRulesConfig(JSON.parse(readFileSync(file, "utf8")));
  if (config.timeZone !== (settings.HOUSEHOLD_TIME_ZONE?.trim() || "Europe/Amsterdam")) throw new Error("Rules and household context must use the same HOUSEHOLD_TIME_ZONE.");
  mkdirSync(dirname(database), { recursive: true, mode: 0o700 });
  const engine = new ReactiveHouseholdRules(database, config);
  const bridge = new HomeSimulatorBridge(settings.HOME_SIMULATOR_BRIDGE_URL.trim());
  const source = createHouseholdRuleSource(() => buildSimulatorHouseholdContext(bridge, {
    timeZone: config.timeZone, calendarScope: "supplied",
  }), config, engine.cursor);
  return new ReactiveHouseholdRuntime(engine, workflows, source);
}
