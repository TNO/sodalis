import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Memory } from "../src/Memory.js";
import { MemoryService } from "../src/MemoryService.js";
import { MockEmbedder } from "../src/Embedder.js";
import { fact, ScriptedExtractor, ScriptedGate, ScriptedReconciler } from "../src/testing.js";

interface Check {
  readonly name: string;
  readonly passed: boolean;
  readonly durationMs: number;
}

/** Real SQLite, ingestion, retrieval and restart; scripted model roles, no provider calls. */
export async function runMemoryDemo() {
  const directory = await mkdtemp(join(tmpdir(), "sodalis-memory-demo-"));
  const path = join(directory, "memory.sqlite");
  let now = new Date("2026-12-13T11:00:00Z");
  const checks: Check[] = [];
  const statements = {
    tea: "Mijn drankvoorkeur is thee.",
    coffee: "Mijn drankvoorkeur is koffie.",
    bingo: "Ik speel iedere maandag Bingo.",
  };
  const forget = "Vergeet mijn drankvoorkeur.";
  const extractor = new ScriptedExtractor(({ userTurn }) => {
    if (userTurn === statements.tea || userTurn === statements.coffee) {
      return [fact(userTurn, { layer: "L4", subject: "drankvoorkeur" })];
    }
    if (userTurn === statements.bingo) return [fact(userTurn, { layer: "L4", subject: "bingo" })];
    return [];
  });
  const gate = new ScriptedGate((state) => ({
    worthy: Object.values(statements).some((text) => state.includes(text)) ? 1 : 0,
    correction: state.includes(statements.coffee) ? 1 : 0,
  }));
  const reconciler = new ScriptedReconciler(({ item, neighbours }) => {
    const previous = neighbours.find((entry) => entry.subject === item.subject);
    return previous ? { action: "SUPERSEDE", targetId: previous.id } : { action: "ADD" };
  });
  const open = async () => {
    const memory = await Memory.open({
      path, embedder: new MockEmbedder(), clock: () => now,
    });
    const service = new MemoryService({
      memory, gate, extractor, reconciler, retrieval: { minSimilarity: 0 },
      queue: { retryDelayMs: 1, maxAttempts: 1 },
    });
    return { memory, service };
  };
  let current: Awaited<ReturnType<typeof open>> | undefined;
  const check = async (name: string, predicate: () => boolean | Promise<boolean>) => {
    const started = performance.now();
    checks.push({ name, passed: await predicate(), durationMs: performance.now() - started });
  };
  try {
    current = await open();
    let { memory, service } = current;
    await check("consent_required_by_default", () => !service.active() &&
      service.recordUserTurn({ sessionId: "no-consent", turnId: "1", text: statements.tea }) === undefined &&
      memory.store.countTurns() === 0);
    memory.store.recordConsent("memory", true, "synthetic-demo");
    service.recordUserTurn({ sessionId: "learn", turnId: "1", text: statements.tea });
    service.recordAssistantTurn({ sessionId: "learn", turnId: "1", text: "Ik heb je drankvoorkeur genoteerd." });
    service.recordUserTurn({ sessionId: "learn", turnId: "2", text: statements.bingo });
    await service.drain();
    await check("ingests_preference_and_unrelated_fact", () =>
      memory.store.listItems().some(({ text }) => text === statements.tea) &&
      memory.store.listItems().some(({ text }) => text === statements.bingo));
    await service.stop();
    memory.close();
    current = undefined;
    current = await open();
    ({ memory, service } = current);
    await check("recalls_preference_after_restart_without_conversation_history", async () =>
      service.active() && (await service.retrieve("Wat is mijn drankvoorkeur?")).block.includes(statements.tea));
    now = new Date("2026-12-13T11:01:00Z");
    service.recordUserTurn({ sessionId: "correct", turnId: "1", text: statements.coffee });
    await service.drain();
    await check("correction_replaces_active_preference_in_fresh_retrieval", async () => {
      const retrieved = await service.retrieve("Wat is mijn drankvoorkeur?");
      return retrieved.items.some(({ item, chain }) => item.text === statements.coffee &&
        chain.some((old) => old.text === statements.tea && old.status === "superseded")) &&
        !retrieved.items.some(({ item }) => item.text === statements.tea) &&
        memory.store.listItems({ statuses: ["active"] }).filter(({ subject }) => subject === "drankvoorkeur").length === 1;
    });
    await check("forget_request_is_not_ingested", () =>
      service.recordUserTurn({ sessionId: "forget", turnId: "1", text: forget }) === undefined &&
      !memory.store.listTurns().some(({ text }) => text === forget));
    await check("forget_deletes_active_preference", async () =>
      await service.forgetRequest(forget) === "deleted" &&
      !(await service.retrieve("Wat is mijn drankvoorkeur?")).block.includes(statements.coffee));
    await check("forget_preserves_unrelated_bingo_fact", () =>
      memory.store.listItems().some(({ text }) => text === statements.bingo));
    await check("forgotten_preference_cannot_return_through_transcript_recall", async () =>
      !(await service.recall({ query: "drankvoorkeur" })).excerpts.some(({ text }) =>
        text.includes(statements.tea) || text.includes(statements.coffee)));
    await service.stop();
    memory.close();
    current = undefined;
    current = await open();
    ({ memory, service } = current);
    await check("forgetting_survives_a_second_restart", async () =>
      !(await service.retrieve("Wat is mijn drankvoorkeur?")).items.some(({ item }) => item.subject === "drankvoorkeur") &&
      (await service.recall({ query: "drankvoorkeur" })).excerpts.length === 0 &&
      memory.store.listItems({ statuses: ["active"] }).some(({ text }) => text === statements.bingo));
    await check("assistant_acknowledgement_is_not_a_fact_source", () =>
      extractor.requests.every(({ userTurn }) => !userTurn.includes("genoteerd")));
    return {
      date: new Date().toISOString(), status: checks.every(({ passed }) => passed) ? "passed" : "needs-work",
      roles: "scripted gate/extractor/reconciler, mock embedder; no answer model",
      boundary: "MemoryService public interfaces with real file-backed SQLite and a reopened service.",
      checks, passed: checks.filter(({ passed }) => passed).length, total: checks.length,
    };
  } finally {
    if (current) { await current.service.stop(); current.memory.close(); }
    await rm(directory, { recursive: true, force: true });
  }
}
