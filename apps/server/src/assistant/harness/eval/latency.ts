import { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall, InMemoryCredentialStore } from "@earendil-works/pi-ai";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { performance } from "node:perf_hooks";
import { setImmediate as nextTick } from "node:timers/promises";
import { parseArgs } from "node:util";
import { createCompanionSession } from "../companionSession.js";
import { PreparedSession } from "../preparedSession.js";
import { createHomeTools } from "../tools.js";
import { CompanionWorkflows, WORKFLOW_LIMITS, type CompanionSessionInput } from "../workflow.js";
import type { CompanionAuditEvent } from "../audit.js";

const { values } = parseArgs({ options: { repetitions: { type: "string", default: "30" } } });
const repetitions = Number(values.repetitions);
if (!Number.isInteger(repetitions) || repetitions < 2 || repetitions > 100) {
  throw new Error("--repetitions must be an integer from 2 to 100.");
}

type Row = {
  workload: "conversation" | "sensor";
  mode: "cold" | "prepared";
  repetition: number;
  preparationMs: number;
  sessionMs: number;
  contextRefreshMs: number;
  answerMs: number;
  modelTurns: number;
  toolCalls: number;
};
const rows: Row[] = [];
const faux = fauxProvider();
const modelRuntime = await ModelRuntime.create({
  credentials: new InMemoryCredentialStore(), modelsPath: null, refreshOnCreate: false, allowModelNetwork: false,
});
modelRuntime.registerNativeProvider(faux.provider);
const model = { modelRuntime, model: faux.getModel(), thinkingLevel: "off" as const };
const staticContext = "Synthetic home: bedroom, kitchen. No real resident data.";

async function measure(workload: Row["workload"], mode: Row["mode"], repetition: number): Promise<Row> {
  const audit: CompanionAuditEvent[] = [];
  let sessionMs = 0;
  let contextRefreshMs = 0;
  let created = 0;
  let finishPreparation!: () => void;
  const preparationFinished = new Promise<void>((resolve) => { finishPreparation = resolve; });
  const create = async (input: CompanionSessionInput, isPreparing?: () => boolean) => {
    const started = performance.now();
    const session = await createCompanionSession({
      model, history: input.history, appendSystemPrompt: [staticContext],
      ...(isPreparing ? { isPreparing } : {}),
      refreshContext: async () => {
        const start = performance.now();
        const context = `${staticContext}\nSynthetic current state: bedroom temperature 19.2 C.`;
        contextRefreshMs += performance.now() - start;
        return context;
      },
      ...(input.observeModelRequest ? { observeModelRequest: input.observeModelRequest } : {}),
      tools: createHomeTools({
        budget: input.budget,
        graph: {
          findEntities: async () => ({ status: "ok", candidates: [
            { id: "home/bedroom", name: "Bedroom", kinds: ["Bedroom"] },
          ], truncated: false }),
          inspectNeighborhood: async () => ({
            status: "ok", entities: [{ id: "home/bedroom", name: "Bedroom", kinds: ["Bedroom"] }],
            relationships: [], externalData: [{ id: "external/temperature", name: "Temperature",
              ownerIds: ["home/bedroom"], readable: true }], notFound: [], truncated: false,
          }),
          resolveReference: async (id) => ({ status: "ok", reference: {
            id, name: "Temperature", adapter: "fixture", endpoint: "local://fixture", resource: "series", capabilities: [],
          } }),
          close: async () => {},
        },
        reader: {
          isReadable: () => true,
          read: async (reference) => ({ status: "ok", referenceId: reference.id, name: reference.name,
            latest: { value: 19.2, observedAt: "2026-12-13T10:00:00+01:00" },
            unit: "degree Celsius", freshness: "current", ageMinutes: 0 }),
        },
      }),
    });
    created++;
    sessionMs += performance.now() - started;
    if (isPreparing) {
      const unsubscribe = session.subscribe((event) => {
        if (event.type === "agent_end") { unsubscribe(); finishPreparation(); }
      });
    }
    return session;
  };
  const prepared = new PreparedSession(model, undefined, create);
  const workflows = new CompanionWorkflows({
    audit: { write: (event) => { audit.push(event); } },
    preparation: prepared,
    createSession: async (input) => await prepared.claim(input) ?? create(input),
  });
  const answer = "Synthetic fixture answer.";
  faux.setResponses([
    ...(mode === "prepared" ? [fauxAssistantMessage(fauxText("READY"))] : []),
    ...(workload === "sensor" ? [
      fauxAssistantMessage(fauxToolCall("find_entities", { query: "bedroom" })),
      fauxAssistantMessage(fauxToolCall("inspect_neighborhood", { entityIds: ["home/bedroom"] })),
      fauxAssistantMessage(fauxToolCall("read_external_data", { referenceId: "external/temperature" })),
    ] : []),
    fauxAssistantMessage(fauxText(answer)),
  ]);
  let preparationMs = 0;
  try {
    if (mode === "prepared") {
      const started = performance.now();
      if (workflows.prepare("resident", []) !== "preparing") throw new Error("Preparation was not admitted.");
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([preparationFinished, new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Preparation did not finish.")), 10_000);
        })]);
      } finally { clearTimeout(timer); }
      // agent_end precedes prompt completion and the reservation becoming claimable.
      await nextTick();
      preparationMs = performance.now() - started;
      sessionMs = 0;
    }
    const started = performance.now();
    const run = workflows.start({
      sessionId: "resident", workflowId: `latency-${workload}-${mode}-${repetition}`, inputId: "question",
      messages: [{ role: "user", content: workload === "sensor" ? "What is the bedroom temperature?" : "Hello." }],
    }, { onEvent: () => {} });
    if (run.status !== "started") throw new Error("Workflow was not admitted.");
    const terminal = await run.done;
    const answerMs = performance.now() - started;
    if (terminal.type !== "answer" || terminal.text !== answer || created !== 1) {
      throw new Error(`Invalid outcome or prepared-session reuse: ${JSON.stringify(terminal)}, created=${created}`);
    }
    const modelTurns = audit.filter((event) => event.event === "model.turn.started").length;
    const toolCalls = audit.filter((event) => event.event === "tool.dispatched").length;
    if (modelTurns !== (workload === "sensor" ? 4 : 1) || toolCalls !== (workload === "sensor" ? 3 : 0) ||
        audit.some((event) => event.event === "tool.result" && event.isError === true)) {
      throw new Error("Unexpected model/tool lifecycle or failed fixture tool.");
    }
    return {
      workload, mode, repetition, preparationMs, sessionMs, contextRefreshMs, answerMs,
      modelTurns, toolCalls,
    };
  } finally { await prepared.cancelAll(); }
}

// One discarded warm-up per condition. Alternate order to reduce order bias.
for (const workload of ["conversation", "sensor"] as const) {
  for (const mode of ["cold", "prepared"] as const) await measure(workload, mode, 0);
}
for (let repetition = 1; repetition <= repetitions; repetition++) {
  for (const workload of ["conversation", "sensor"] as const) {
    for (const mode of repetition % 2 ? ["cold", "prepared"] as const : ["prepared", "cold"] as const) {
      rows.push(await measure(workload, mode, repetition));
    }
  }
}
const percentile = (input: number[], fraction: number) => {
  const sorted = [...input].sort((a, b) => a - b);
  return Number(sorted[Math.ceil(sorted.length * fraction) - 1]!.toFixed(3));
};
const groups = (["conversation", "sensor"] as const).flatMap((workload) =>
  (["cold", "prepared"] as const).map((mode) => {
    const subset = rows.filter((row) => row.workload === workload && row.mode === mode);
    return {
      workload, mode, samples: subset.length,
      answerP50Ms: percentile(subset.map((row) => row.answerMs), 0.5),
      answerP95Ms: percentile(subset.map((row) => row.answerMs), 0.95),
      preparationP50Ms: percentile(subset.map((row) => row.preparationMs), 0.5),
      sessionP50Ms: percentile(subset.map((row) => row.sessionMs), 0.5),
      contextRefreshP50Ms: percentile(subset.map((row) => row.contextRefreshMs), 0.5),
      modelTurns: [...new Set(subset.map((row) => row.modelTurns))],
      toolCalls: [...new Set(subset.map((row) => row.toolCalls))],
    };
  }));
console.log(JSON.stringify({
  date: new Date().toISOString(), provider: "faux (no external requests)",
  node: process.version, platform: process.platform, arch: process.arch, limits: WORKFLOW_LIMITS,
  boundary: "Workflow start to terminal text; excludes microphone, STT, network, model inference and TTS/playback.",
  groups, rows,
}, null, 2));
