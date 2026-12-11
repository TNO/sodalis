// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { createConversationTrace } from "./ConversationTrace.js";
import { mountConversationTraceApp } from "./ConversationTraceApp.js";

it("records only while explicitly enabled, and clears private data on close", () => {
  const body = document.createElement("div");
  document.body.append(body);
  const trace = createConversationTrace(vi.fn());
  const close = mountConversationTraceApp(body, trace);
  expect(trace.capture()).toBeUndefined();
  expect(trace.entries()).toHaveLength(0);
  body.querySelector<HTMLButtonElement>("button")!.click();
  trace.capture()!({ event: "user.message", text: "private input" });
  expect(trace.entries()[0]!.details).toContain("private input");
  close();
  expect(trace.enabled()).toBe(false);
  expect(trace.entries()).toHaveLength(0);
  expect(body.textContent).not.toContain("private input");
  body.remove();
});

it("keeps old workflows out of restarted recordings and bounds retained data", () => {
  const trace = createConversationTrace(vi.fn());
  trace.start();
  const old = trace.capture()!;
  old({ event: "user.message", text: "first" });
  trace.stop();
  trace.start();
  old({ event: "user.message", text: "stale" });
  expect(trace.entries()).toHaveLength(1);
  const current = trace.capture()!;
  current({ event: "user.message", text: "x".repeat(900_000) });
  current({ event: "user.message", text: "x".repeat(900_000) });
  current({ event: "user.message", text: "x".repeat(900_000) });
  expect(trace.entries()[0]!.details.includes("first")).toBe(true);
  expect(trace.omitted()).toBe(0);
  for (let i = 0; i < 21; i++) current({ event: "user.message", text: "x".repeat(900_000) });
  expect(trace.entries().reduce((sum, entry) => sum + entry.details.length, 0)).toBeLessThanOrEqual(20_000_000);
  expect(trace.omitted()).toBeGreaterThan(0);
  trace.close();
  trace.start();
  current({ event: "user.message", text: "stale after close" });
  expect(trace.entries()).toHaveLength(0);
});
