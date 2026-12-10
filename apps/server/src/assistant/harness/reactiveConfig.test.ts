import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createReactiveRuntimeFromEnv } from "./reactiveConfig.js";
import { parseReactiveRulesConfig } from "./reactiveRules.js";
import { CompanionWorkflows } from "./workflow.js";

const example = () => JSON.parse(readFileSync(new URL("../../../examples/household-rules.json", import.meta.url), "utf8")) as unknown;

describe("reactive runtime configuration", () => {
  it("defaults off, requires explicit Pi/source/storage, and constructs the disabled synthetic example without provider calls", async () => {
    expect(await createReactiveRuntimeFromEnv({}, undefined)).toBeUndefined();
    await expect(createReactiveRuntimeFromEnv({ COMPANION_RULES_FILE: "/rules.json" }, undefined)).rejects.toThrow(/require Pi/);
    await expect(createReactiveRuntimeFromEnv({ COMPANION_RULES_DB: "/rules.sqlite" }, undefined)).rejects.toThrow(/requires/);
    const dir = mkdtempSync(join(tmpdir(), "sodalis-rule-config-"));
    const createSession = vi.fn(async () => { throw new Error("No model should be called."); });
    const workflows = new CompanionWorkflows({ createSession });
    const file = join(dir, "rules.json");
    const database = join(dir, "state", "rules.sqlite");
    writeFileSync(file, JSON.stringify(example()));
    try {
      const settings = { COMPANION_RULES_FILE: file, COMPANION_RULES_DB: database, HOME_SIMULATOR_BRIDGE_URL: "http://127.0.0.1:1" };
      await expect(createReactiveRuntimeFromEnv({ ...settings, HOUSEHOLD_TIME_ZONE: "UTC" }, workflows)).rejects.toThrow(/same HOUSEHOLD_TIME_ZONE/);
      const runtime = await createReactiveRuntimeFromEnv(settings, workflows);
      expect(runtime?.engine.config.rules).toHaveLength(4);
      expect(createSession).not.toHaveBeenCalled();
      runtime?.close();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("rejects ambiguous predicates, missing fact references and invalid clock configuration", () => {
    const config = parseReactiveRulesConfig(example());
    config.facts[0]!.falseWhen = config.facts[0]!.trueWhen;
    expect(() => parseReactiveRulesConfig(config)).toThrow(/Overlapping/);
    const missing = parseReactiveRulesConfig(example());
    missing.facts = [];
    expect(() => parseReactiveRulesConfig(missing)).toThrow(/Unknown fact/);
    expect(() => parseReactiveRulesConfig({ ...parseReactiveRulesConfig(example()), timeZone: "imaginary/time" })).toThrow();
  });
});
