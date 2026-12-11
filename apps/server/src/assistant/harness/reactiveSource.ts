import { randomUUID } from "node:crypto";
import type { HouseholdContextSource } from "./householdContext.js";
import { matchesPredicate, type ReactiveRulesConfig, type RuleFact, type RuleSnapshot } from "./reactiveRules.js";

/** Reconciliation, not an event subscription: opening times remain observation bounds. */
export function createHouseholdRuleSource(
  read: HouseholdContextSource,
  config: ReactiveRulesConfig,
  cursor?: { readonly generation: string; readonly sequence: number; readonly now: string },
): () => Promise<RuleSnapshot> {
  const baseGeneration = `${config.sourceId}:${config.generation}:${config.timeZone}`;
  let generation = cursor?.generation ?? baseGeneration;
  let sequence = cursor?.sequence ?? 0;
  let lastNow = cursor?.now;
  return async () => {
    const snapshot = await read();
    if (!snapshot.clock) throw new Error("Household rule clock unavailable; deadlines are suspended.");
    const now = Date.parse(snapshot.clock.now);
    if (lastNow && now < Date.parse(lastNow)) generation = `${baseGeneration}:${randomUUID()}`;
    lastNow = snapshot.clock.now;
    const facts: Record<string, RuleFact> = {};
    for (const mapping of config.facts) {
      const section = mapping.source === "reading" ? snapshot.readings : snapshot.weather;
      const candidates = section.status !== "ok" ? [] : section.data.filter((row) =>
        (mapping.source !== "reading" || (row.sensor_uri === mapping.sensor && row.property === mapping.property)) &&
        typeof row[mapping.observedAtField] === "string" && Number.isFinite(Date.parse(String(row[mapping.observedAtField]))) &&
        Date.parse(String(row[mapping.observedAtField])) <= now)
        .sort((a, b) => Date.parse(String(b[mapping.observedAtField])) - Date.parse(String(a[mapping.observedAtField])));
      const row = candidates[0];
      if (!row || candidates.some((candidate) => candidate[mapping.observedAtField] === row[mapping.observedAtField] &&
          candidate[mapping.field] !== row[mapping.field])) {
        facts[mapping.id] = { source: section.source };
        continue;
      }
      const yes = matchesPredicate(row[mapping.field], mapping.trueWhen);
      const no = matchesPredicate(row[mapping.field], mapping.falseWhen);
      const coverage = mapping.coverageDateField ? row[mapping.coverageDateField] : undefined;
      facts[mapping.id] = {
        source: section.source, observedAt: String(row[mapping.observedAtField]),
        ...(mapping.sensor ? { entityId: mapping.sensor } : {}),
        ...(mapping.property ? { property: mapping.property } : {}),
        ...(yes !== no ? { value: yes } : {}),
        ...(typeof coverage === "string" && /^\d{4}-\d{2}-\d{2}$/.test(coverage) ? { coverageDate: coverage } : {}),
      };
    }
    let calendarKnown = snapshot.calendar.status === "ok";
    const events: RuleSnapshot["calendar"]["events"][number][] = [];
    for (const row of snapshot.calendar.data) {
      if (row.status === "cancelled") continue;
      const id = row[config.calendar.idField];
      const title = row[config.calendar.titleField];
      const start = row[config.calendar.startField];
      const resident = config.calendar.residentField ? row[config.calendar.residentField] : undefined;
      if (typeof id !== "string" || !id || typeof title !== "string" || typeof start !== "string" ||
          !/(Z|[+-]\d{2}:\d{2})$/i.test(start) || !Number.isFinite(Date.parse(start)) ||
          (config.calendar.residentField && typeof resident !== "string")) {
        calendarKnown = false;
        continue;
      }
      events.push({ id, title, start, ...(typeof resident === "string" ? { resident } : {}) });
    }
    return {
      sourceId: config.sourceId, generation, sequence: ++sequence, clock: snapshot.clock, facts,
      sourceIssues: [
        "Polling reconciliation is not complete event coverage; missed transitions and exact opening times are unknown.",
        ...(snapshot.entities.status !== "ok" ? [`Household profiles/topology: ${snapshot.entities.status}`] : []),
        ...[...new Set(config.rules.filter((rule) => rule.enabled && (rule.kind === "walk" || rule.kind === "calendar"))
          .map(({ subject }) => subject))].filter((resident) => !snapshot.entities.data.some(({ uri }) => uri === resident))
          .map((resident) => `Configured resident profile is not supplied: ${resident}`),
        ...(config.rules.some((rule) => rule.enabled && rule.kind === "calendar") && !calendarKnown ? ["Calendar unavailable or unmappable."] : []),
      ],
      calendar: { status: calendarKnown ? "ok" : "unknown", events,
        ...(snapshot.calendar.observedAt ? { observedAt: snapshot.calendar.observedAt } : {}) },
    };
  };
}
