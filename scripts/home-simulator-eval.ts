import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile, writeFile, mkdir, lstat } from "node:fs/promises";
import { createServer, isIP } from "node:net";
import { dirname, resolve } from "node:path";
import { parseArgs, parseEnv } from "node:util";
import { parseCompanionAuditJsonl } from "../apps/server/src/assistant/harness/auditReport.js";
import { sanitizeCompanionAuditRecord } from "../apps/server/src/assistant/harness/audit.js";
import { readSessionHandoff } from "./home-simulator/session.js";

type Question = { id: string; category: string; checkpoint: string; question: string; rubric: string };
type Checkpoint = { id: string; clock: string };
type Row = {
  id: string; repetition: number; workflowId: string; sessionId: string;
  outcome: string; durationMs?: number; answer?: string; modelCalls?: number; modelCallsBoundary?: string; toolCalls?: number;
  audit?: string; pass: boolean | null; labels: string[]; notes: string;
};
type Run = { plan: Record<string, unknown>; submissions: number; rows: Row[]; stopped?: string };
const root = resolve(import.meta.dirname, "..");
const logs = resolve(root, "logs");
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

async function localOrigin(input: string): Promise<string> {
  const url = new URL(input);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const octets = host.split(".").map(Number);
  const privateAddress = isIP(host) === 4
    ? octets[0] === 127 || octets[0] === 10 ||
      (octets[0] === 172 && octets[1]! >= 16 && octets[1]! <= 31) ||
      (octets[0] === 192 && octets[1] === 168)
    : isIP(host) === 6 && (host === "::1" || /^(fc|fd)[0-9a-f]{2}:/i.test(host));
  if (url.protocol !== "http:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
      !privateAddress) {
    throw new Error("Endpoints must be plain HTTP origins on a local interface, without credentials or paths.");
  }
  await new Promise<void>((resolve, reject) => {
    const server = createServer();
    server.once("error", () => reject(new Error("Endpoint address is not locally bindable.")));
    server.listen({ host, port: 0 }, () => server.close((error) => error ? reject(error) : resolve()));
  });
  return url.origin;
}

function checkpoints(value: unknown): Checkpoint[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 8) {
    throw new Error("Manifest must declare 1 to 8 checkpoints.");
  }
  const result = value.map((item): Checkpoint => {
    if (!object(item) || typeof item.id !== "string" || !/^[a-zA-Z0-9._-]{1,64}$/.test(item.id) ||
        typeof item.clock !== "string" || !Number.isFinite(Date.parse(item.clock))) {
      throw new Error("Each checkpoint needs a safe id and an exact replay clock.");
    }
    return { id: item.id, clock: item.clock };
  });
  if (new Set(result.map((item) => item.id)).size !== result.length ||
      new Set(result.map((item) => Date.parse(item.clock))).size !== result.length) {
    throw new Error("Checkpoint ids and clocks must be unique.");
  }
  return result;
}

function questions(value: unknown, declared: Checkpoint[]): Question[] {
  if (!Array.isArray(value) || value.length < 10 || value.length > 15) {
    throw new Error("Manifest must contain 10 to 15 questions.");
  }
  const result = value.map((item): Question => {
    if (!object(item) || !["id", "category", "checkpoint", "question", "rubric"].every((key) =>
      typeof item[key] === "string" && (item[key] as string).trim().length > 0) ||
      typeof item.question !== "string" || item.question.length > 12_000 ||
      typeof item.id !== "string" || !/^[a-zA-Z0-9._-]{1,64}$/.test(item.id)) {
      throw new Error("Each question needs a safe id, category, checkpoint, bounded question and rubric.");
    }
    if (!declared.some((checkpoint) => checkpoint.id === item.checkpoint)) {
      throw new Error(`Question ${item.id} names an undeclared checkpoint.`);
    }
    return { id: item.id, category: String(item.category), checkpoint: String(item.checkpoint),
      question: item.question, rubric: String(item.rubric) };
  });
  if (new Set(result.map((item) => item.id)).size !== result.length) throw new Error("Question ids must be unique.");
  return result;
}

async function jsonRequest(origin: string, path: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(origin + path, { ...init, redirect: "error", signal: AbortSignal.timeout(5_000) });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  const text = await response.text();
  if (text.length > 1_048_576) throw new Error(`${path}: response too large`);
  return JSON.parse(text) as unknown;
}

async function readiness(bridge: string, expectedClock: string): Promise<void> {
  const health = await jsonRequest(bridge, "/health");
  const clock = await jsonRequest(bridge, "/clock");
  const context = await jsonRequest(bridge, "/tools/get_context", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ limit: 1 }),
  });
  if (!object(health) || health.ok !== true || !object(clock) || clock.simulationTime !== expectedClock ||
      !object(context) || !Array.isArray(context.entities) || context.entities.length === 0 ||
      typeof context.has_more !== "boolean") {
    throw new Error("Bridge readiness, replay clock, or context data check failed.");
  }
}

async function workflowReadiness(origin: string): Promise<void> {
  const ready = await jsonRequest(origin, "/readyz");
  const config = await jsonRequest(origin, "/api/assistant/config");
  if (!object(ready) || ready.status !== "ready" || !object(config) || config.mode !== "workflow") {
    throw new Error("AI is not ready in workflow mode.");
  }
}

async function submit(origin: string, row: Row, question: string): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 70_000);
  const started = Date.now();
  try {
    const response = await fetch(`${origin}/api/assistant/workflows`, {
      method: "POST", headers: { "content-type": "application/json" }, redirect: "error", signal: controller.signal,
      body: JSON.stringify({ sessionId: row.sessionId, workflowId: row.workflowId, inputId: randomUUID(),
        messages: [{ role: "user", content: question }] }),
    });
    if (!response.ok || !response.body || !response.headers.get("content-type")?.startsWith("text/event-stream")) {
      throw new Error(`Workflow HTTP ${response.status} or invalid stream`);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        text += decoder.decode(chunk.value, { stream: true });
        if (text.length > 1_048_576) throw new Error("Workflow stream too large");
      }
      text += decoder.decode();
    } finally { reader.releaseLock(); }
    const events: unknown[] = text.split(/\r?\n/).filter((line) => line.startsWith("data: "))
      .map((line) => JSON.parse(line.slice(6)) as unknown);
    const terminal = events.find((event) => object(event) && ["answer", "failed", "cancelled"].includes(String(event.type)));
    if (!object(terminal) || terminal.workflowId !== row.workflowId) throw new Error("Missing workflow terminal event");
    row.outcome = terminal.type === "failed" ? `failed:${String(terminal.code)}` : String(terminal.type);
    if (typeof terminal.text === "string") row.answer = String(sanitizeCompanionAuditRecord(terminal.text));
  } catch (error) {
    controller.abort();
    try {
      const cancellation = await fetch(`${origin}/api/assistant/workflows/${row.workflowId}/cancel`, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(3_000),
      });
      if (!cancellation.ok) console.error(`Cancellation of ${row.workflowId} returned HTTP ${cancellation.status}.`);
    } catch (cancelError) {
      console.error(`Cancellation of ${row.workflowId} failed: ${cancelError instanceof Error ? cancelError.message : String(cancelError)}`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
    row.durationMs = Date.now() - started;
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: {
    help: { type: "boolean", short: "h", default: false },
    manifest: { type: "string" }, "base-env": { type: "string" }, env: { type: "string" },
    handoff: { type: "string" }, bridge: { type: "string" }, workflow: { type: "string" },
    clock: { type: "string" }, repetitions: { type: "string", default: "1" },
    execute: { type: "boolean", default: false }, approve: { type: "string" },
    review: { type: "string" }, audit: { type: "string" },
  } });
  if (values.help) {
    console.log(`Home Simulator workflow evaluation (no network calls without --execute)

Plan: pnpm home-simulator:eval --manifest <file> --bridge <local-http-origin>
  --workflow <local-http-origin> --clock <exact-bridge-clock>
  [--base-env <file>] [--env <overlay>] [--handoff <file>] [--repetitions 1|3]
Execute: repeat the plan arguments with --execute --approve <plan-digest>.
  Obtain explicit consent per invocation before submitting Azure questions.
Review: pnpm home-simulator:eval --review <logs/run.json> --audit <logs/audit.jsonl>

Only questions whose manifest checkpoint equals --clock exactly are planned or
submitted; the others are listed as not applicable. A clock matching no
checkpoint is refused. Advance the replay between checkpoint invocations.
Default files are .env and logs/home-simulator/session.json. The plan discloses
the questions, selected configuration, replay and maximum call envelope; verify
the running AI and bridge match it. Results and audits stay private in logs/.`);
    return;
  }
  if (values.review) {
    if (!values.audit) throw new Error("--review requires --audit.");
    const runPath = resolve(values.review);
    const auditPath = resolve(values.audit);
    if (dirname(runPath) !== logs || dirname(auditPath) !== logs || !auditPath.endsWith(".jsonl")) {
      throw new Error("Run and audit must be direct children of logs/.");
    }
    for (const path of [runPath, auditPath]) {
      const entry = await lstat(path);
      if (!entry.isFile() || entry.isSymbolicLink() || (entry.mode & 0o077) !== 0) {
        throw new Error("Run and audit must be private regular files, not symlinks.");
      }
    }
    const run = JSON.parse(await readFile(runPath, "utf8")) as Run;
    const parsed = parseCompanionAuditJsonl(await readFile(auditPath, "utf8"));
    for (const row of run.rows) {
      const events = parsed.events.filter((event) => event.workflowId === row.workflowId);
      row.audit = `${auditPath}#workflow=${row.workflowId}`;
      const complete = events.some((event) => event.event === "workflow.terminal");
      delete row.modelCalls;
      delete row.modelCallsBoundary;
      delete row.toolCalls;
      if (events.some((event) => event.event === "model.request.provider_context")) {
        row.modelCalls = events.filter((event) => event.event === "model.request.provider_context").length;
        row.modelCallsBoundary = "SDK-converted provider request context, not wire";
      }
      if (complete) {
        row.toolCalls = events.filter((event) => event.event === "tool.dispatched").length;
      }
      if (!events.length) row.notes = "No matching audit records; verify audit configuration.";
      else if (!complete) row.notes = "Incomplete audit: counts may be partial.";
    }
    await writeFile(runPath, `${JSON.stringify(run, null, 2)}\n`, { mode: 0o600 });
    console.log("Review rubrics and audit evidence; fill pass, labels and notes in", runPath);
    console.log("| Question | Rep | Outcome | Pass | SDK provider contexts / tool calls | Duration ms | Audit workflow |");
    console.log("| --- | --- | --- | --- | --- | --- | --- |");
    for (const row of run.rows) {
      console.log(`| ${row.id} | ${row.repetition} | ${row.outcome} | ${row.pass ?? "pending"} | ${row.modelCalls ?? "?"} / ${row.toolCalls ?? "?"} | ${row.durationMs ?? "?"} | ${row.workflowId} |`);
    }
    if (parsed.warnings.length) console.warn(parsed.warnings.join("\n"));
    return;
  }
  if (!values.manifest || !values.bridge || !values.workflow || !values.clock) {
    throw new Error("Provide --manifest, --bridge, --workflow and --clock; optionally --env, --handoff and --repetitions.");
  }
  const manifestFile: unknown = JSON.parse(await readFile(resolve(values.manifest), "utf8"));
  if (!object(manifestFile) || typeof manifestFile.datasetId !== "string" ||
      typeof manifestFile.scenario !== "string") {
    throw new Error("Manifest needs datasetId, scenario, checkpoints and questions.");
  }
  const declared = checkpoints(manifestFile.checkpoints);
  const allQuestions = questions(manifestFile.questions, declared);
  const checkpoint = declared.find((item) => item.clock === values.clock);
  if (!checkpoint) {
    throw new Error(`Clock ${values.clock} matches no manifest checkpoint; use the exact bridge clock, one of: ${
      declared.map((item) => item.clock).join(", ")}.`);
  }
  const manifest = allQuestions.filter((item) => item.checkpoint === checkpoint.id);
  if (manifest.length === 0) throw new Error(`Checkpoint ${checkpoint.id} has no questions.`);
  const notApplicable = allQuestions.filter((item) => item.checkpoint !== checkpoint.id)
    .map((item) => ({ id: item.id, checkpoint: item.checkpoint }));
  const settings = { ...parseEnv(await readFile(resolve(values["base-env"] ?? resolve(root, ".env")), "utf8")),
    ...(values.env ? parseEnv(await readFile(resolve(values.env), "utf8")) : {}) };
  const repetitions = Number(values.repetitions);
  if (![1, 3].includes(repetitions)) throw new Error("Repetitions must be 1 or 3.");
  if (!["azure", "mock"].includes(settings.LLM_PROVIDER ?? "") || settings.HOME_PROVIDER !== "simulator" ||
      settings.COMPANION_HARNESS !== "pi" || settings.COMPANION_AUDIT !== "true" ||
      (settings.MEMORY_ENABLED || "false") !== "false" || (settings.EMAIL_PROVIDER || "off") !== "off") {
    throw new Error("Select Azure or mock LLM, simulator, pi, audit=true, memory=false and email=off.");
  }
  if (settings.LLM_PROVIDER === "azure" && (!settings.AZURE_LLM_DEPLOYMENT || !settings.AZURE_LLM_URL)) {
    throw new Error("Azure deployment and URL are required.");
  }
  const handoff = readSessionHandoff(resolve(values.handoff ?? resolve(logs, "home-simulator/session.json")));
  const bridge = await localOrigin(values.bridge);
  const workflow = await localOrigin(values.workflow);
  if (!Number.isFinite(Date.parse(values.clock))) throw new Error("Provide a valid replay clock.");
  if (manifestFile.datasetId !== handoff.datasetId || manifestFile.scenario !== handoff.scenario) {
    throw new Error("Manifest dataset or scenario does not match the selected handoff.");
  }
  const plan = {
    checkpoint, manifest, notApplicable, repetitions, submissions: manifest.length * repetitions, maxModelCalls: manifest.length * repetitions * 8,
    maxToolCallsPerTask: 16, taskTimeoutMs: 60_000, clientTimeoutMs: 70_000,
    provider: settings.LLM_PROVIDER, deployment: settings.AZURE_LLM_DEPLOYMENT ?? "",
    reasoningEffort: settings.AZURE_LLM_REASONING_EFFORT ?? "",
    configurationFingerprint: digest({ provider: settings.LLM_PROVIDER, url: settings.AZURE_LLM_URL ?? "",
      deployment: settings.AZURE_LLM_DEPLOYMENT ?? "", reasoning: settings.AZURE_LLM_REASONING_EFFORT ?? "" }),
    replay: { datasetId: handoff.datasetId, sessionId: handoff.sessionId, scenario: handoff.scenario, clock: values.clock },
    bridge, workflow,
    evaluatorCheckout: {
      commit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
      trackedDiffFingerprint: digest(execFileSync("git", ["diff", "HEAD", "--binary"], { cwd: root, encoding: "utf8" })),
    },
    disclosure: "Questions, production guidance and generated simulator tool results may be sent to the selected LLM; speech is not called. Runtime configuration and bridge/handoff identity must be verified by the operator.",
  };
  const approval = digest(plan);
  console.log(JSON.stringify({ plan, approval }, null, 2));
  if (!values.execute) return;
  if (values.approve !== approval) throw new Error("Execution requires --execute --approve <current plan digest> and explicit per-invocation consent.");
  await workflowReadiness(workflow);
  await readiness(bridge, values.clock);
  await mkdir(logs, { recursive: true, mode: 0o700 });
  const path = resolve(logs, `home-simulator-eval-${randomUUID()}.json`);
  const run: Run = { plan, submissions: 0, rows: [] };
  const save = async () => writeFile(path, `${JSON.stringify(run, null, 2)}\n`, { mode: 0o600 });
  await writeFile(path, `${JSON.stringify(run, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  console.log(`Run file: ${path}`);
  for (let repetition = 1; repetition <= repetitions; repetition += 1) {
    for (const item of manifest) {
      const row: Row = { id: item.id, repetition, workflowId: randomUUID(), sessionId: randomUUID(),
        outcome: "submitted", pass: null, labels: [], notes: "" };
      try {
        await readiness(bridge, values.clock);
        const currentHandoff = readSessionHandoff(resolve(values.handoff ?? resolve(logs, "home-simulator/session.json")));
        if (JSON.stringify(currentHandoff) !== JSON.stringify(handoff)) throw new Error("Replay handoff changed during the run.");
        run.rows.push(row);
        run.submissions += 1;
        await save();
        console.log(`Submitting ${run.submissions}/${plan.submissions}: ${item.id} (${row.workflowId})`);
        await submit(workflow, row, item.question);
        await readiness(bridge, values.clock);
        if (["failed:model_error", "failed:internal", "cancelled"].includes(row.outcome)) {
          throw new Error(`Workflow infrastructure outcome: ${row.outcome}`);
        }
      } catch (error) {
        if (row.outcome === "submitted") row.outcome = "infrastructure_failure";
        run.stopped = error instanceof Error ? error.message : String(error);
        await save();
        throw new Error(`Run stopped: ${run.stopped}; see ${path}`);
      }
      await save();
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
