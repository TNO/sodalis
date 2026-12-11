import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ReactiveHouseholdRules, type ReactiveRulesConfig, type RuleSnapshot } from "./reactiveRules.js";

const directories: string[] = [];
afterEach(() => { for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function config(): ReactiveRulesConfig {
  return {
    householdId: "synthetic", sourceId: "replay", generation: "scenario-1",
    timeZone: "Europe/Amsterdam", pollMs: 5_000, freshnessMs: 120_000, recheckMs: 30_000,
    quietHours: null,
    facts: ["fridge", "kitchen", "door", "nice", "noOuting", "rain"].map((id) => ({
      id, source: "reading", sensor: id, property: "state", field: "value", observedAtField: "timestamp",
      trueWhen: { kind: "equals", values: [true] }, falseWhen: { kind: "equals", values: [false] },
    })),
    calendar: { idField: "id", titleField: "activity", startField: "start" },
    rules: [{ id: "fridge-rule", enabled: true, kind: "fridge", subject: "fridge-door",
      open: "fridge", occupied: "kitchen", delayMs: 60_000 }],
  };
}

function fixture(settings = config()) {
  const dir = mkdtempSync(join(tmpdir(), "sodalis-rules-"));
  directories.push(dir);
  const file = join(dir, "rules.sqlite");
  const diagnostics: string[] = [];
  const engine = new ReactiveHouseholdRules(file, settings, (entry) => diagnostics.push(entry.code));
  let sequence = 0;
  const frame = (now: string, values: Record<string, boolean> = {}, extra: Partial<RuleSnapshot> = {}): RuleSnapshot => ({
    sourceId: settings.sourceId, generation: settings.generation, sequence: ++sequence,
    clock: { now, timeZone: settings.timeZone },
    facts: Object.fromEntries(Object.entries(values).map(([id, value]) => [id, { value, observedAt: now, source: "fixture" }])),
    calendar: { status: "ok", observedAt: now, events: [] },
    ...extra,
  });
  return { engine, frame, file, diagnostics };
}

describe("reactive household rules", () => {
  it("uses the supplied future calendar horizon for departure before local midnight", () => {
    const settings = config();
    settings.rules = [{ id: "bingo", enabled: true, kind: "calendar", subject: "resident-1",
      titleIncludes: "Bingo", travelMs: 20 * 60_000, preparationMs: 10 * 60_000 }];
    const { engine, frame } = fixture(settings);
    engine.reconcile(frame("2026-12-10T22:40:00Z", {}, { calendar: {
      status: "ok", observedAt: "2026-12-10T22:40:00Z", events: [
        { id: "next-day-bingo", title: "Bingo", start: "2026-12-11T00:10:00+01:00" },
      ],
    } }));
    expect(engine.pending()).toHaveLength(1);
    engine.close();
  });

  it.each([
    ["2026-12-10T20:54:00Z", "2026-12-10T20:59:00Z", "2026-12-10T21:00:00Z"],
    ["2026-03-29T19:54:00Z", "2026-03-29T19:59:00Z", "2026-03-29T20:00:00Z"],
  ])("reevaluates the nice-weather exception at local 22:00 across DST (%s)", (opened, exempt, cutoff) => {
    const settings = config();
    settings.rules = [{ id: "door-rule", enabled: true, kind: "door", subject: "outside-door",
      open: "door", nice: "nice", exemptBefore: "22:00", delayMs: 300_000 }];
    const { engine, frame } = fixture(settings);
    engine.reconcile(frame(opened, { door: true, nice: true }));
    engine.reconcile(frame(exempt, { door: true, nice: true }));
    expect(engine.pending()).toEqual([]);
    engine.reconcile(frame(cutoff, { door: true, nice: true }));
    expect(engine.pending()).toHaveLength(1);
    engine.close();
  });

  it("defers unknown/stale guards and quiet hours, then freshly reevaluates after the DST night", () => {
    const settings = config();
    settings.quietHours = { start: "22:00", end: "07:00" };
    const { engine, frame } = fixture(settings);
    engine.reconcile(frame("2026-03-29T00:58:00Z", { fridge: true }));
    engine.reconcile(frame("2026-03-29T00:59:00Z", { fridge: true }));
    expect(engine.pending()).toEqual([]);
    engine.reconcile(frame("2026-03-29T01:00:00Z", { fridge: true, kitchen: false }));
    expect(engine.pending()).toEqual([]);
    engine.reconcile(frame("2026-03-29T05:00:00Z", { fridge: true, kitchen: false }));
    expect(engine.pending()).toHaveLength(1);
    engine.reconcile(frame("2026-03-29T05:00:01Z", {}, { facts: {
      fridge: { value: true, observedAt: "2026-03-29T04:00:00Z", source: "old" },
      kitchen: { value: false, observedAt: "2026-03-29T05:00:01Z", source: "current" },
    } }));
    expect(engine.pending()).toEqual([]);
    engine.close();
  });

  it("restores overdue pending work but never retries a persisted uncertain handoff", () => {
    const { engine, frame, file } = fixture();
    engine.reconcile(frame("2026-12-10T12:00:00Z", { fridge: true, kitchen: false }));
    engine.close();
    const resumed = new ReactiveHouseholdRules(file, config(), () => {});
    expect(resumed.pending()).toEqual([]);
    resumed.reconcile(frame("2026-12-10T12:02:00Z", { fridge: true, kitchen: false }));
    const due = resumed.pending()[0]!;
    expect(resumed.claim(due.id, due.token)).toBe(true);
    resumed.close();
    const diagnostics: string[] = [];
    const crashed = new ReactiveHouseholdRules(file, config(), ({ code }) => diagnostics.push(code));
    crashed.reconcile(frame("2026-12-10T12:03:00Z", { fridge: true, kitchen: false }));
    expect(crashed.pending()).toEqual([]);
    expect(crashed.inspect()[0]!.state).toBe("uncertain");
    expect(diagnostics).toContain("delivery.uncertain");
    crashed.close();
  });

  it("allows only one persisted handoff claim even if a replacement host opened the same pending state", () => {
    const { engine, frame, file } = fixture();
    engine.reconcile(frame("2026-12-10T12:00:00Z", { fridge: true, kitchen: false }));
    const replacement = new ReactiveHouseholdRules(file, config(), () => {});
    const due = frame("2026-12-10T12:01:00Z", { fridge: true, kitchen: false });
    engine.reconcile(due);
    replacement.reconcile(due);
    const entry = engine.pending()[0]!;
    expect(engine.claim(entry.id, entry.token)).toBe(true);
    expect(replacement.claim(entry.id, entry.token)).toBe(false);
    engine.close();
    replacement.close();
  });

  it("ignores reordered observations and retired generations without resurrecting closed triggers", () => {
    const { engine, frame, diagnostics } = fixture();
    const old = frame("2026-12-10T12:00:00Z", { fridge: true, kitchen: false });
    engine.reconcile(old);
    engine.reconcile(frame("2026-12-10T12:01:00Z", { fridge: false, kitchen: false }));
    engine.reconcile(old);
    expect(engine.pending()).toEqual([]);
    engine.reconcile(frame("2026-12-10T09:00:00Z", { fridge: true, kitchen: false }, { generation: "scenario-2", sequence: 1 }));
    engine.reconcile({ ...old, sequence: 99 });
    expect(engine.cursor?.generation).toBe("scenario-2");
    expect(diagnostics).toContain("source.reordered");
    expect(diagnostics).toContain("source.reset");
    engine.close();
  });

  it("reschedules a calendar departure on edits and invalidates queued output on cancellation", () => {
    const settings = config();
    settings.rules = [{ id: "bingo", enabled: true, kind: "calendar", subject: "resident-1",
      titleIncludes: "Bingo", travelMs: 20 * 60_000, preparationMs: 10 * 60_000 }];
    const { engine, frame } = fixture(settings);
    const calendar = (observedAt: string, start: string, cancelled = false): RuleSnapshot["calendar"] => ({
      status: "ok", observedAt, events: cancelled ? [] : [{ id: "bingo-occurrence-1", title: "Bingo club", start }],
    });

    engine.reconcile(frame("2026-12-10T12:29:59Z", {}, { calendar: calendar("2026-12-10T12:29:59Z", "2026-12-10T13:00:00Z") }));
    expect(engine.pending()).toEqual([]);
    engine.reconcile(frame("2026-12-10T12:30:00Z", {}, { calendar: calendar("2026-12-10T12:30:00Z", "2026-12-10T13:00:00Z") }));
    const original = engine.pending()[0]!;
    engine.reconcile(frame("2026-12-10T12:30:01Z", {}, { calendar: calendar("2026-12-10T12:30:01Z", "2026-12-10T14:00:00Z") }));
    expect(engine.claim(original.id, original.token)).toBe(false);
    engine.reconcile(frame("2026-12-10T12:30:02Z", {}, { calendar: calendar("2026-12-10T12:30:00Z", "2026-12-10T13:00:00Z") }));
    expect(engine.pending()).toEqual([]);
    engine.reconcile(frame("2026-12-10T13:30:00Z", {}, { calendar: calendar("2026-12-10T13:30:00Z", "2026-12-10T14:00:00Z") }));
    const edited = engine.pending()[0]!;
    expect(edited.id).toBe(original.id);
    expect(edited.token).not.toBe(original.token);
    engine.reconcile(frame("2026-12-10T13:30:01Z", {}, { calendar: calendar("2026-12-10T13:30:01Z", "2026-12-10T14:00:00Z", true) }));
    expect(engine.claim(edited.id, edited.token)).toBe(false);
    engine.reconcile(frame("2026-12-10T11:30:00Z", {}, {
      generation: "rewound-calendar", sequence: 1, calendar: calendar("2026-12-10T11:30:00Z", "2026-12-10T12:00:00Z"),
    }));
    expect(engine.pending()).toHaveLength(1);
    engine.close();
  });

  it("nudges only with explicit same-day no-outing evidence and fresh non-rainy weather, once per resident/day", () => {
    const settings = config();
    settings.rules = [{ id: "walk-rule", enabled: true, kind: "walk", subject: "resident-1",
      noOuting: "noOuting", raining: "rain", at: "16:00" }];
    const { engine, frame, diagnostics } = fixture(settings);
    engine.reconcile(frame("2026-12-10T14:59:59Z", { noOuting: true, rain: false }));
    expect(engine.pending()).toEqual([]);
    engine.reconcile(frame("2026-12-10T15:00:00Z", { noOuting: true, rain: false }));
    expect(engine.pending()).toEqual([]);
    const proof = { noOuting: { value: true, observedAt: "2026-12-10T15:00:30Z", coverageDate: "2026-12-10", source: "daily-counter" },
      rain: { value: true, observedAt: "2026-12-10T15:00:30Z", source: "weather" } };
    engine.reconcile(frame("2026-12-10T15:00:30Z", {}, { facts: proof }));
    expect(engine.pending()).toEqual([]);
    engine.reconcile(frame("2026-12-10T15:01:00Z", {}, { facts: {
      noOuting: { ...proof.noOuting, observedAt: "2026-12-10T15:01:00Z" },
      rain: { ...proof.rain, value: false, observedAt: "2026-12-10T15:01:00Z" },
    } }));
    const reminder = engine.pending()[0]!;
    expect(reminder.subject).toBe("resident-1");
    expect(engine.claim(reminder.id, reminder.token)).toBe(true);
    expect(engine.claim(reminder.id, reminder.token)).toBe(false);
    engine.acknowledge(reminder.id, true);
    expect(diagnostics).toContain("trigger.deferred");
    engine.reconcile(frame("2026-12-10T15:02:00Z", {}, { facts: proof }));
    expect(engine.pending()).toEqual([]);
    engine.reconcile(frame("2026-12-10T23:00:00Z", {}, { facts: proof }));
    expect(engine.pending()).toEqual([]);
    engine.reconcile(frame("2026-12-11T15:00:00Z", {}, { facts: {
      noOuting: { ...proof.noOuting, coverageDate: "2026-12-11", observedAt: "2026-12-11T15:00:00Z" },
      rain: { ...proof.rain, value: false, observedAt: "2026-12-11T15:00:00Z" },
    } }));
    expect(engine.pending()[0]!.id).not.toBe(reminder.id);
    engine.close();
  });

  it("defers an occupied-kitchen fridge reminder, then cancels on close and starts a fresh delay on reopening", () => {
    const { engine, frame } = fixture();
    engine.reconcile(frame("2026-12-10T12:00:00Z", { fridge: true, kitchen: true }));
    engine.reconcile(frame("2026-12-10T12:00:59Z", { fridge: true, kitchen: false }));
    expect(engine.pending()).toEqual([]);
    engine.reconcile(frame("2026-12-10T12:01:00Z", { fridge: true, kitchen: true }));
    expect(engine.pending()).toEqual([]);
    engine.reconcile(frame("2026-12-10T12:01:30Z", { fridge: true, kitchen: false }));
    const first = engine.pending()[0]!;
    expect(first).toMatchObject({ subject: "fridge-door", deferrals: 1 });
    engine.reconcile(frame("2026-12-10T12:01:31Z", { fridge: false, kitchen: false }));
    expect(engine.claim(first.id, first.token)).toBe(false);
    engine.reconcile(frame("2026-12-10T12:01:32Z", { fridge: true, kitchen: false }));
    engine.reconcile(frame("2026-12-10T12:02:31Z", { fridge: true, kitchen: false }));
    expect(engine.pending()).toEqual([]);
    engine.reconcile(frame("2026-12-10T12:02:32Z", { fridge: true, kitchen: false }));
    expect(engine.pending()[0]!.id).not.toBe(first.id);
    engine.close();
  });
});
