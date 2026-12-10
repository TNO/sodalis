import { DatabaseSync } from "node:sqlite";
import { chmodSync, closeSync, openSync } from "node:fs";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import { householdDate, householdMinute, type HouseholdClock } from "./householdContext.js";

const id = Type.String({ minLength: 1, maxLength: 200 });
const duration = Type.Integer({ minimum: 1_000, maximum: 86_400_000 });
const time = Type.String({ pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" });
const scalar = Type.Union([Type.Boolean(), Type.Number(), Type.String({ maxLength: 300 })]);
const predicate = Type.Union([
  Type.Object({ kind: Type.Literal("equals"), values: Type.Array(scalar, { minItems: 1, maxItems: 32 }) }, { additionalProperties: false }),
  Type.Object({ kind: Type.Literal("range"), min: Type.Number(), max: Type.Number() }, { additionalProperties: false }),
]);
const common = { id, enabled: Type.Boolean(), subject: id };
const ruleSchema = Type.Union([
  Type.Object({ ...common, kind: Type.Literal("fridge"), open: id, occupied: id, delayMs: duration }, { additionalProperties: false }),
  Type.Object({ ...common, kind: Type.Literal("door"), open: id, nice: id, exemptBefore: time, delayMs: duration }, { additionalProperties: false }),
  Type.Object({ ...common, kind: Type.Literal("walk"), noOuting: id, raining: id, at: time }, { additionalProperties: false }),
  Type.Object({ ...common, kind: Type.Literal("calendar"), titleIncludes: id, travelMs: Type.Integer({ minimum: 0, maximum: 86_400_000 }),
    preparationMs: Type.Integer({ minimum: 0, maximum: 86_400_000 }) }, { additionalProperties: false }),
]);
export const reactiveRulesConfigSchema = Type.Object({
  householdId: Type.String({ pattern: "^[a-zA-Z0-9_-]{1,64}$" }),
  sourceId: id, generation: id, timeZone: id, pollMs: duration, freshnessMs: duration, recheckMs: duration,
  quietHours: Type.Union([Type.Null(), Type.Object({ start: time, end: time }, { additionalProperties: false })]),
  facts: Type.Array(Type.Object({
    id, source: Type.Union([Type.Literal("reading"), Type.Literal("weather")]),
    sensor: Type.Optional(id), property: Type.Optional(id), field: id, observedAtField: id,
    coverageDateField: Type.Optional(id), trueWhen: predicate, falseWhen: predicate,
  }, { additionalProperties: false }), { maxItems: 128 }),
  calendar: Type.Object({ idField: id, titleField: id, startField: id, residentField: Type.Optional(id) }, { additionalProperties: false }),
  rules: Type.Array(ruleSchema, { maxItems: 64 }),
}, { additionalProperties: false });

export type ReactiveRulesConfig = Static<typeof reactiveRulesConfigSchema>;
type Rule = ReactiveRulesConfig["rules"][number];
function factIds(rule: Rule): string[] {
  return rule.kind === "fridge" ? [rule.open, rule.occupied] : rule.kind === "door" ? [rule.open, rule.nice]
    : rule.kind === "walk" ? [rule.noOuting, rule.raining] : [];
}
export interface RuleFact {
  readonly value?: boolean;
  readonly observedAt?: string;
  readonly coverageDate?: string;
  readonly source: string;
  readonly entityId?: string;
  readonly property?: string;
}
export interface RuleSnapshot {
  readonly sourceId: string;
  readonly generation: string;
  readonly sequence: number;
  readonly clock: HouseholdClock;
  readonly facts: Readonly<Record<string, RuleFact>>;
  readonly sourceIssues?: readonly string[];
  readonly calendar: {
    readonly status: "ok" | "unknown";
    readonly observedAt?: string;
    readonly events: readonly { readonly id: string; readonly start: string; readonly title: string; readonly resident?: string }[];
  };
}
export interface RuleDiagnostic { readonly code: string; readonly reason: string; readonly occurrenceId?: string }
const occurrenceSchema = Type.Object({
  id: Type.String(), ruleId: id, subject: id, token: Type.String(), generation: Type.String(),
  openedAt: Type.String(), dueAt: Type.String(), deferrals: Type.Integer({ minimum: 0 }),
  deferralHistory: Type.Array(Type.Object({ at: Type.String(), reason: Type.String() }), { maxItems: 16 }),
  state: Type.Union([Type.Literal("pending"), Type.Literal("attempted"), Type.Literal("delivered"),
    Type.Literal("uncertain"), Type.Literal("cancelled"), Type.Literal("failed")]),
  eligible: Type.Boolean(), reason: Type.String(), evidence: Type.Record(Type.String(), Type.Unknown()),
});
export type RuleOccurrence = Static<typeof occurrenceSchema>;
const cursorSchema = Type.Object({ generation: Type.String(), sequence: Type.Integer(), now: Type.String() });
const stateSchema = Type.Object({
  configuration: reactiveRulesConfigSchema,
  retiredGenerations: Type.Array(Type.String()),
  cursor: Type.Optional(cursorSchema),
  calendarObservedAt: Type.Optional(Type.String()),
  doors: Type.Record(Type.String(), Type.Object({
    open: Type.Boolean(), since: Type.String(), serial: Type.Integer(), observedAt: Type.String(),
  })),
  occurrences: Type.Record(Type.String(), occurrenceSchema),
});
type State = Static<typeof stateSchema>;

export function matchesPredicate(value: unknown, condition: Static<typeof predicate>): boolean {
  return condition.kind === "equals" ? condition.values.some((item) => item === value)
    : typeof value === "number" && Number.isFinite(value) && value >= condition.min && value <= condition.max;
}

export function parseReactiveRulesConfig(value: unknown): ReactiveRulesConfig {
  if (!Value.Check(reactiveRulesConfigSchema, value)) throw new Error("Invalid reactive household rule configuration.");
  householdDate({ now: "2026-01-01T00:00:00Z", timeZone: value.timeZone });
  if (new Set(value.facts.map(({ id }) => id)).size !== value.facts.length ||
      new Set(value.rules.map(({ id }) => id)).size !== value.rules.length) throw new Error("Duplicate reactive rule/fact IDs.");
  if (value.quietHours?.start === value.quietHours?.end && value.quietHours) throw new Error("Quiet-hours endpoints must differ.");
  for (const fact of value.facts) {
    if (fact.source === "reading" && (!fact.sensor || !fact.property)) throw new Error(`Reading fact ${fact.id} requires sensor and property.`);
    for (const condition of [fact.trueWhen, fact.falseWhen]) {
      if (condition.kind === "range" && condition.min > condition.max) throw new Error(`Invalid numeric range for ${fact.id}.`);
    }
    const candidates = [fact.trueWhen, fact.falseWhen].flatMap((condition) =>
      condition.kind === "equals" ? condition.values : [condition.min, condition.max]);
    if (candidates.some((candidate) => matchesPredicate(candidate, fact.trueWhen) && matchesPredicate(candidate, fact.falseWhen))) {
      throw new Error(`Overlapping true/false predicates for ${fact.id}.`);
    }
  }
  const facts = new Set(value.facts.map(({ id }) => id));
  for (const rule of value.rules) {
    const needed = factIds(rule);
    if (needed.some((fact) => !facts.has(fact))) throw new Error(`Unknown fact in rule ${rule.id}.`);
  }
  return value;
}

function minute(value: string): number { return Number(value.slice(0, 2)) * 60 + Number(value.slice(3)); }
function iso(value: number): string { return new Date(value).toISOString(); }

/** Durable deterministic rule evaluation. No model, device control or wall-clock deadlines. */
export class ReactiveHouseholdRules {
  private readonly db: DatabaseSync;
  private readonly state: State;
  private lastUnknown: string | undefined;
  private lastSourceIssues: string | undefined;
  readonly config: ReactiveRulesConfig;

  constructor(file: string, configuration: ReactiveRulesConfig, private readonly diagnostic: (entry: RuleDiagnostic) => void = (entry) => console.warn("Household rule:", entry)) {
    this.config = parseReactiveRulesConfig(configuration);
    if (file !== ":memory:") { closeSync(openSync(file, "a", 0o600)); chmodSync(file, 0o600); }
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS household_rules (household TEXT PRIMARY KEY, state TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS household_rule_claims (
        household TEXT NOT NULL, occurrence TEXT NOT NULL, state TEXT NOT NULL,
        PRIMARY KEY (household, occurrence)
      )`);
    const saved = this.db.prepare("SELECT state FROM household_rules WHERE household = ?").get(this.config.householdId);
    const parsed: unknown = saved ? JSON.parse(String(saved.state)) : undefined;
    if (saved && !Value.Check(stateSchema, parsed)) { this.db.close(); throw new Error("Corrupt household rule state; delivery is disabled."); }
    this.state = Value.Check(stateSchema, parsed) ? parsed : { configuration: this.config, retiredGenerations: [], doors: {}, occurrences: {} };
    for (const claim of this.db.prepare("SELECT occurrence, state FROM household_rule_claims WHERE household = ?").all(this.config.householdId)) {
      if (typeof claim.occurrence !== "string" || (claim.state !== "attempted" && claim.state !== "delivered" && claim.state !== "uncertain")) {
        this.db.close();
        throw new Error("Corrupt household handoff claim; delivery is disabled.");
      }
      const occurrence = this.state.occurrences[claim.occurrence];
      if (occurrence) occurrence.state = claim.state;
    }
    if (this.state.configuration.generation !== this.config.generation ||
        this.state.configuration.sourceId !== this.config.sourceId || this.state.configuration.timeZone !== this.config.timeZone) {
      if (this.state.cursor) this.state.retiredGenerations.push(this.state.cursor.generation);
      delete this.state.cursor;
      delete this.state.calendarObservedAt;
      this.state.doors = {};
      for (const entry of Object.values(this.state.occurrences)) if (entry.state === "pending") entry.state = "cancelled";
    }
    for (const occurrence of Object.values(this.state.occurrences)) {
      if (occurrence.state === "attempted") {
        occurrence.state = "uncertain";
        this.diagnostic({ code: "delivery.uncertain", reason: "Restart after a persisted handoff claim; no automatic replay.", occurrenceId: occurrence.id });
      }
      const oldRule = this.state.configuration.rules.find(({ id }) => id === occurrence.ruleId);
      const newRule = this.config.rules.find(({ id }) => id === occurrence.ruleId);
      if (occurrence.state === "pending" && (!newRule?.enabled || JSON.stringify(oldRule) !== JSON.stringify(newRule))) {
        occurrence.state = "cancelled";
        const door = this.state.doors[`rule:${occurrence.ruleId}`];
        if (door) { door.open = false; door.observedAt = ""; }
      }
      occurrence.eligible = false;
    }
    this.db.prepare("UPDATE household_rule_claims SET state = 'uncertain' WHERE household = ? AND state = 'attempted'").run(this.config.householdId);
    this.state.configuration = this.config;
    this.save();
  }

  get cursor(): Readonly<State["cursor"]> { return this.state.cursor && { ...this.state.cursor }; }
  inspect(): readonly RuleOccurrence[] { return structuredClone(Object.values(this.state.occurrences)); }
  pending(): readonly RuleOccurrence[] {
    return this.inspect().filter((entry) => entry.state === "pending" && entry.eligible);
  }

  reconcile(snapshot: RuleSnapshot): void {
    const now = Date.parse(snapshot.clock.now);
    if (snapshot.sourceId !== this.config.sourceId || snapshot.clock.timeZone !== this.config.timeZone ||
        !/(Z|[+-]\d{2}:\d{2})$/i.test(snapshot.clock.now) || !Number.isFinite(now) ||
        !Number.isSafeInteger(snapshot.sequence) || snapshot.sequence < 0) throw new Error("Invalid household rule source/clock.");
    const previous = this.state.cursor;
    if (this.state.retiredGenerations.includes(snapshot.generation) || previous?.generation === snapshot.generation &&
        (snapshot.sequence <= previous.sequence || now < Date.parse(previous.now))) {
      this.diagnostic({ code: "source.reordered", reason: "Ignored duplicate or out-of-order snapshot." });
      return;
    }
    if (previous && previous.generation !== snapshot.generation) {
      this.state.retiredGenerations.push(previous.generation);
      for (const entry of Object.values(this.state.occurrences)) if (entry.state === "pending") entry.state = "cancelled";
      this.state.doors = {};
      delete this.state.calendarObservedAt;
      this.diagnostic({ code: "source.reset", reason: "New source generation; obsolete pending deadlines cancelled." });
    }
    this.state.cursor = { generation: snapshot.generation, sequence: snapshot.sequence, now: snapshot.clock.now };
    const required = new Set(this.config.rules.filter(({ enabled }) => enabled).flatMap(factIds));
    const unknown = this.config.facts.filter(({ id }) => required.has(id) && !this.fact(snapshot, id, now)).map(({ id }) => id).join(", ");
    if (unknown && unknown !== this.lastUnknown) this.diagnostic({ code: "source.unknown", reason: `Missing/stale/conflicting configured facts: ${unknown}` });
    this.lastUnknown = unknown;
    const issues = snapshot.sourceIssues?.join("; ") ?? "";
    if (issues && issues !== this.lastSourceIssues) this.diagnostic({ code: "source.incomplete", reason: issues });
    this.lastSourceIssues = issues;
    for (const entry of Object.values(this.state.occurrences)) entry.eligible = false;
    for (const rule of this.config.rules) {
      if (!rule.enabled) continue;
      if (rule.kind === "fridge" || rule.kind === "door") this.door(rule, snapshot, now);
      else if (rule.kind === "walk") this.walk(rule, snapshot, now);
      else this.calendar(rule, snapshot, now);
    }
    this.save();
  }

  claim(id: string, token: string): boolean {
    const entry = this.state.occurrences[id];
    if (!entry || entry.state !== "pending" || !entry.eligible || entry.token !== token) return false;
    const claim = this.db.prepare("INSERT INTO household_rule_claims VALUES (?, ?, 'attempted') ON CONFLICT(household, occurrence) DO NOTHING")
      .run(this.config.householdId, id);
    if (claim.changes === 0) {
      entry.state = "uncertain";
      entry.eligible = false;
      this.save();
      this.diagnostic({ code: "delivery.uncertain", reason: "An earlier host already claimed this occurrence; no replay.", occurrenceId: id });
      return false;
    }
    entry.state = "attempted";
    entry.eligible = false;
    this.save();
    this.diagnostic({ code: "delivery.attempt", reason: "Persisted before avatar handoff; automatic replay disabled.", occurrenceId: id });
    return true;
  }

  acknowledge(id: string, delivered: boolean): void {
    const entry = this.state.occurrences[id];
    if (entry?.state !== "attempted") return;
    entry.state = delivered ? "delivered" : "uncertain";
    this.db.prepare("UPDATE household_rule_claims SET state = ? WHERE household = ? AND occurrence = ?")
      .run(entry.state, this.config.householdId, id);
    this.save();
    this.diagnostic({ code: `delivery.${entry.state}`, reason: delivered ? "Avatar reports speech completion." : "Handoff was dropped/interrupted; no automatic retry.", occurrenceId: id });
  }

  fail(id: string, reason: string): void {
    const entry = this.state.occurrences[id];
    if (entry?.state !== "pending") return;
    entry.state = "failed";
    entry.reason = reason;
    this.save();
    this.diagnostic({ code: "delivery.failed", reason, occurrenceId: id });
  }

  close(): void { this.db.close(); }
  private save(): void {
    this.db.prepare("INSERT INTO household_rules VALUES (?, ?) ON CONFLICT(household) DO UPDATE SET state = excluded.state")
      .run(this.config.householdId, JSON.stringify(this.state));
  }
  private fact(snapshot: RuleSnapshot, id: string, now: number): RuleFact | undefined {
    const fact = snapshot.facts[id];
    const observed = fact?.observedAt ? Date.parse(fact.observedAt) : NaN;
    return fact && typeof fact.value === "boolean" && Number.isFinite(observed) && observed <= now &&
      now - observed <= this.config.freshnessMs ? fact : undefined;
  }
  private ensure(rule: Rule, snapshot: RuleSnapshot, token: string, openedAt: string, dueAt: string): RuleOccurrence {
    const key = JSON.stringify([this.config.householdId, snapshot.generation, rule.id, rule.subject, token]);
    const existing = this.state.occurrences[key];
    if (existing) return existing;
    this.diagnostic({ code: "trigger.created", reason: `Observed occurrence for ${rule.id}; source=${snapshot.sourceId}.`, occurrenceId: key });
    return this.state.occurrences[key] = {
      id: key, ruleId: rule.id, subject: rule.subject, generation: snapshot.generation, token,
      openedAt, dueAt, deferrals: 0, deferralHistory: [], state: "pending", eligible: false, reason: "", evidence: {},
    };
  }
  private evaluate(entry: RuleOccurrence, snapshot: RuleSnapshot, now: number, reason?: string): void {
    if (entry.state !== "pending" || Date.parse(entry.dueAt) > now) return;
    const quiet = this.config.quietHours;
    const local = householdMinute(snapshot.clock);
    const quietNow = quiet && (minute(quiet.start) < minute(quiet.end)
      ? local >= minute(quiet.start) && local < minute(quiet.end) : local >= minute(quiet.start) || local < minute(quiet.end));
    const why = reason ?? (quietNow ? "quiet_hours" : undefined);
    if (why) {
      entry.deferrals += 1;
      entry.deferralHistory = [...entry.deferralHistory, { at: snapshot.clock.now, reason: why }].slice(-16);
      entry.dueAt = iso(now + this.config.recheckMs);
      if (entry.reason !== why) this.diagnostic({ code: "trigger.deferred", reason: why, occurrenceId: entry.id });
      entry.reason = why;
    } else {
      entry.eligible = true;
      if (entry.reason !== "eligible") this.diagnostic({ code: "trigger.eligible", reason: "Due with fresh guards and outside quiet hours.", occurrenceId: entry.id });
      entry.reason = "eligible";
    }
  }
  private door(rule: Extract<Rule, { kind: "fridge" | "door" }>, snapshot: RuleSnapshot, now: number): void {
    const reading = this.fact(snapshot, rule.open, now);
    let door = this.state.doors[`rule:${rule.id}`];
    const older = door && reading?.observedAt && (Date.parse(reading.observedAt) < Date.parse(door.observedAt) ||
      (reading.observedAt === door.observedAt && reading.value !== door.open));
    if (reading && !older) {
      if (!door || reading.value !== door.open) {
        door = this.state.doors[`rule:${rule.id}`] = {
          open: reading.value!, since: snapshot.clock.now, serial: (door?.serial ?? 0) + 1, observedAt: reading.observedAt!,
        };
        if (!door.open) {
          for (const entry of Object.values(this.state.occurrences)) {
            if (entry.ruleId === rule.id && entry.state === "pending") entry.state = "cancelled";
          }
          this.diagnostic({ code: "trigger.closed", reason: "Observed closed; pending work invalidated." });
        }
      } else door.observedAt = reading.observedAt!;
    }
    if (!door?.open) return;
    const entry = this.ensure(rule, snapshot, String(door.serial), door.since, iso(Date.parse(door.since) + rule.delayMs));
    entry.evidence = { kind: rule.kind, doorFact: rule.open, opening: door.since, timing: "first_observed_open_not_exact_transition",
      durationMs: now - Date.parse(door.since), facts: Object.fromEntries(factIds(rule).map((id) => [id, snapshot.facts[id]])) };
    let reason = !reading || older ? "unknown_stale_or_reordered_door" : undefined;
    if (rule.kind === "fridge") {
      const occupied = this.fact(snapshot, rule.occupied, now);
      reason ??= !occupied ? "unknown_or_stale_occupancy" : occupied.value ? "kitchen_occupied" : undefined;
    } else {
      const nice = this.fact(snapshot, rule.nice, now);
      reason ??= !nice ? "unknown_or_stale_weather" : nice.value && householdMinute(snapshot.clock) < minute(rule.exemptBefore)
        ? "nice_weather_before_cutoff" : undefined;
    }
    this.evaluate(entry, snapshot, now, reason);
  }

  private walk(rule: Extract<Rule, { kind: "walk" }>, snapshot: RuleSnapshot, now: number): void {
    const date = householdDate(snapshot.clock);
    for (const entry of Object.values(this.state.occurrences)) {
      if (entry.ruleId === rule.id && entry.token !== date && entry.state === "pending") entry.state = "cancelled";
    }
    if (householdMinute(snapshot.clock) < minute(rule.at)) return;
    const entry = this.ensure(rule, snapshot, date, snapshot.clock.now, snapshot.clock.now);
    const noOuting = this.fact(snapshot, rule.noOuting, now);
    const raining = this.fact(snapshot, rule.raining, now);
    const proof = noOuting?.coverageDate === date;
    if (proof && noOuting.value === false) entry.state = "cancelled";
    entry.evidence = { kind: "walk", date, resident: rule.subject, noOuting, raining };
    this.evaluate(entry, snapshot, now, !proof ? "no_explicit_same_day_outing_coverage"
      : !raining ? "unknown_or_stale_weather" : raining.value ? "raining" : undefined);
  }

  private calendar(rule: Extract<Rule, { kind: "calendar" }>, snapshot: RuleSnapshot, now: number): void {
    const observed = Date.parse(snapshot.calendar.observedAt ?? "");
    const complete = snapshot.calendar.status === "ok" && Number.isFinite(observed) && observed <= now &&
      (!this.state.calendarObservedAt || observed >= Date.parse(this.state.calendarObservedAt)) &&
      now - observed <= this.config.freshnessMs &&
      new Set(snapshot.calendar.events.map(({ id }) => id)).size === snapshot.calendar.events.length;
    const active = new Set<string>();
    if (complete) {
      this.state.calendarObservedAt = snapshot.calendar.observedAt!;
      for (const event of snapshot.calendar.events) {
        if (!event.title.toLowerCase().includes(rule.titleIncludes.toLowerCase()) ||
            (event.resident && event.resident !== rule.subject)) continue;
        const start = Date.parse(event.start);
        if (!/(Z|[+-]\d{2}:\d{2})$/i.test(event.start) || !Number.isFinite(start)) continue;
        const entry = this.ensure(rule, snapshot, event.id, snapshot.clock.now, iso(start - rule.travelMs - rule.preparationMs));
        if (entry.state === "cancelled" && start > now) entry.state = "pending";
        active.add(entry.id);
        const token = JSON.stringify(event);
        if (entry.state === "pending" && entry.token !== token) {
          entry.token = token;
          entry.dueAt = iso(start - rule.travelMs - rule.preparationMs);
        }
        if (start <= now && entry.state === "pending") entry.state = "cancelled";
        entry.evidence = { kind: "calendar", event, travelMs: rule.travelMs, preparationMs: rule.preparationMs };
        this.evaluate(entry, snapshot, now);
      }
    }
    for (const entry of Object.values(this.state.occurrences)) {
      if (entry.ruleId !== rule.id || entry.state !== "pending") continue;
      if (complete && !active.has(entry.id)) entry.state = "cancelled";
      else if (!complete) this.evaluate(entry, snapshot, now, "unknown_stale_or_conflicting_calendar");
    }
  }
}
