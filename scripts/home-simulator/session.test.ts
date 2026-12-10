import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, expect, it } from "vitest";
import { createReplaySession, readSessionHandoff } from "./session.js";

const directories: string[] = [];
afterEach(() => { for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function setup(state: object = {}) {
  const root = mkdtempSync(resolve(".test-home-simulator-"));
  directories.push(root);
  writeFileSync(resolve(root, "fixture.json"), JSON.stringify(state));
  return {
    root, stateDir: root, handoffPath: resolve(root, "session.json"), pollIntervalMs: 1,
    launch: { command: process.execPath, args: [resolve("scripts/home-simulator/fixtures/mcp-server.mjs")] },
  };
}

function coordinatorCalls(stateDir: string): string[] {
  const state = JSON.parse(readFileSync(resolve(stateDir, "fixture.json"), "utf8"));
  return state.calls.filter((call: { role: string }) => call.role === "coordinator")
    .map((call: { name: string }) => call.name);
}

it("generates the scenario's dataset on every start and ignores a stale same-name dataset", async () => {
  const options = setup({ datasets: [
    { dataset_id: "dataset-0-stale", metadata: { plan: "avatar-support" } },
    { dataset_id: "dataset-other", metadata: { plan: "other" } },
  ] });
  const first = await createReplaySession(options);
  expect(first).toMatchObject({ root: options.root, stateDir: options.stateDir,
    datasetId: "dataset-avatar-support", scenario: "avatar-support" });
  expect(readSessionHandoff(options.handoffPath)).toEqual(first);
  const second = await createReplaySession(options);
  expect(second.datasetId).toBe("dataset-avatar-support");
  expect(second.sessionId).not.toBe(first.sessionId);
  expect(readSessionHandoff(options.handoffPath)).toEqual(second);
  expect(coordinatorCalls(options.stateDir).filter((name) => name === "generate_dataset")).toHaveLength(2);
});

it("opens the replay session on the dataset ID returned by the configured scenario's job", async () => {
  const options = { ...setup(), scenario: "another-home" };
  const handoff = await createReplaySession(options);
  expect(handoff).toMatchObject({ datasetId: "dataset-another-home", scenario: "another-home" });
  const state = JSON.parse(readFileSync(resolve(options.stateDir, "fixture.json"), "utf8"));
  expect(state.sessions[handoff.sessionId].dataset_id).toBe("dataset-another-home");
});

for (const status of ["failed", "interrupted", "cancelled"]) {
  it(`fails clearly on a ${status} generation and leaves the existing handoff untouched`, async () => {
    const options = setup({ jobStatus: status });
    writeFileSync(options.handoffPath, "previous session");
    await expect(createReplaySession(options)).rejects.toThrow(new RegExp(`${status}.*Fixture generation stopped`));
    expect(readFileSync(options.handoffPath, "utf8")).toBe("previous session");
  });
}
