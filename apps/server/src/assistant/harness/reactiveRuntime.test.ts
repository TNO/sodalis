import { describe, expect, it, vi } from "vitest";
import { ReactiveHouseholdRules, parseReactiveRulesConfig, type RuleSnapshot } from "./reactiveRules.js";
import { ReactiveHouseholdRuntime } from "./reactiveRuntime.js";
import type { CompanionWorkflows, WorkflowStartInput, WorkflowStartOptions, TerminalWorkflowEvent } from "./workflow.js";

function setup() {
  const config = parseReactiveRulesConfig({
    householdId: "test", sourceId: "replay", generation: "fixture", timeZone: "Europe/Amsterdam",
    pollMs: 5_000, freshnessMs: 120_000, recheckMs: 30_000, quietHours: null,
    calendar: { idField: "id", titleField: "activity", startField: "start" },
    facts: ["open", "occupied"].map((id) => ({ id, source: "reading", sensor: id, property: "state",
      field: "value", observedAtField: "timestamp", trueWhen: { kind: "equals", values: [true] },
      falseWhen: { kind: "equals", values: [false] } })),
    rules: [{ id: "fridge", enabled: true, kind: "fridge", subject: "fridge",
      open: "open", occupied: "occupied", delayMs: 60_000 }],
  });
  const engine = new ReactiveHouseholdRules(":memory:", config, () => {});
  const queued: { input: WorkflowStartInput; valid: () => Promise<boolean>; options: WorkflowStartOptions }[] = [];
  const workflows: Pick<CompanionWorkflows, "enqueueNotification" | "cancelNotification" | "setPresentationBlocked" | "activeCount" | "recordNotificationDelivery"> = {
    activeCount: 0, cancelNotification: vi.fn(), setPresentationBlocked: vi.fn(),
    recordNotificationDelivery: vi.fn(),
    enqueueNotification: (input, valid, options) => {
      queued.push({ input, valid, options });
      return { status: "queued", done: new Promise<TerminalWorkflowEvent>(() => {}) };
    },
  };
  let now = "2026-12-10T12:00:00Z";
  let open = true;
  let sequence = 0;
  const source = async (): Promise<RuleSnapshot> => ({
    sourceId: "replay", generation: "fixture", sequence: ++sequence,
    clock: { now, timeZone: config.timeZone },
    facts: { open: { value: open, observedAt: now, source: "fixture" },
      occupied: { value: false, observedAt: now, source: "fixture" } },
    calendar: { status: "ok", observedAt: now, events: [] },
  });
  const runtime = new ReactiveHouseholdRuntime(engine, workflows, source, () => {});
  return { runtime, engine, workflows, queued, setTime: (value: string) => { now = value; }, closeDoor: () => { open = false; } };
}

describe("reactive avatar delivery", () => {
  it("records notification memory only after an owned successful speech receipt, with a unique idempotent identity", async () => {
    const h = setup();
    await h.runtime.tick();
    h.setTime("2026-12-10T12:01:00Z");
    await h.runtime.tick();
    await h.runtime.poll("avatar", false);
    const job = h.queued[0]!;
    job.options.onEvent({ type: "answer", workflowId: job.input.workflowId, inputId: "trigger", sequence: 1, text: "The fridge is open." });
    const notification = await h.runtime.poll("avatar", false);
    expect(notification?.text).toBe("The fridge is open.");
    await h.runtime.poll("other-avatar", false, { id: notification!.id, delivered: true });
    expect(h.workflows.recordNotificationDelivery).not.toHaveBeenCalled();
    await h.runtime.poll("avatar", false, { id: notification!.id, delivered: true });
    await h.runtime.poll("avatar", false, { id: notification!.id, delivered: true });
    expect(h.workflows.recordNotificationDelivery).toHaveBeenCalledExactlyOnceWith(
      "notification:test", notification!.id, "The fridge is open.",
    );
    h.runtime.close();
  });

  it("waits while busy, uses notification-only authority, and suppresses closure during generation before claiming", async () => {
    const h = setup();
    await h.runtime.tick();
    h.setTime("2026-12-10T12:01:00Z");
    await h.runtime.tick();
    await h.runtime.poll("avatar", true);
    expect(h.queued).toHaveLength(0);
    await h.runtime.poll("avatar", false);
    expect(h.queued).toHaveLength(1);
    const job = h.queued[0]!;
    expect(job.input.notificationOnly).toBe(true);
    expect(job.input.messages[0]!.content).toContain("first_observed_open");
    expect(await job.valid()).toBe(true);
    h.closeDoor();
    expect(await job.options.beforeDelivery!()).toBe(false);
    job.options.onEvent({ type: "answer", workflowId: job.input.workflowId, inputId: "trigger", sequence: 1, text: "Close the fridge." });
    expect(await h.runtime.poll("avatar", false)).toBeUndefined();
    expect(h.engine.inspect().every(({ state }) => state !== "attempted")).toBe(true);
    h.runtime.close();
  });

  it("persists one claim before handing text to the owning avatar and records interrupted delivery without replay", async () => {
    const h = setup();
    await h.runtime.tick();
    h.setTime("2026-12-10T12:01:00Z");
    await h.runtime.tick();
    await h.runtime.poll("avatar", false);
    const job = h.queued[0]!;
    job.options.onEvent({ type: "answer", workflowId: job.input.workflowId, inputId: "trigger", sequence: 1, text: "The fridge is open." });
    expect(await h.runtime.poll("other-avatar", false)).toBeUndefined();
    const delivery = await h.runtime.poll("avatar", false);
    expect(delivery?.text).toBe("The fridge is open.");
    expect(h.engine.inspect()[0]!.state).toBe("attempted");
    await h.runtime.poll("avatar", false, { id: delivery!.id, delivered: false });
    expect(h.engine.inspect()[0]!.state).toBe("uncertain");
    expect(h.workflows.recordNotificationDelivery).not.toHaveBeenCalled();
    expect(await h.runtime.poll("avatar", false)).toBeUndefined();
    h.runtime.close();
  });
});
