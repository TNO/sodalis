import type { ConsolidationReport, Consolidator } from "./Consolidator.js";
import { redactCredentials } from "./credentials.js";
import type { DecisionGate } from "./DecisionGate.js";
import type { Extractor } from "./Extractor.js";
import { JobQueue, type JobQueueOptions } from "./JobQueue.js";
import type { Memory } from "./Memory.js";
import type { Reconciler } from "./Reconciler.js";
import { recallMemory, type RecallRequest, type RecallResult } from "./Recall.js";
import { retrieveMemories, type RetrievalOptions, type RetrievalResult } from "./Retriever.js";
import type { Turn } from "./types.js";
import { WritePipeline, type WriteTrace } from "./WritePipeline.js";

export interface MemoryServiceOptions {
  readonly memory: Memory;
  readonly gate: DecisionGate;
  readonly extractor: Extractor;
  readonly reconciler: Reconciler;
  readonly gateThreshold?: number;
  /** When true (default), nothing is stored or retrieved without memory consent. */
  readonly requireConsent?: boolean;
  readonly retrieval?: RetrievalOptions;
  readonly queue?: JobQueueOptions;
  readonly onTrace?: (trace: WriteTrace) => void;
  /** System 2 (task 0050); runs as a queued job when the write path is idle. */
  readonly consolidator?: Consolidator;
  /** Minimum time between consolidation runs (default 20 hours). */
  readonly consolidationIntervalMs?: number;
  readonly onConsolidation?: (report: ConsolidationReport) => void;
}

export interface TurnInput {
  readonly sessionId: string;
  readonly turnId: string;
  readonly text: string;
  readonly createdAt?: string;
}

export interface ObservationInput {
  /** Origin of the event, such as `home` or `app:calendar`. */
  readonly source: string;
  readonly text: string;
  readonly sessionId?: string;
  readonly eventId?: string;
  readonly createdAt?: string;
}

export type ForgetOutcome = "deleted" | "not_found" | "ambiguous" | "inactive";

const FORGET_REQUEST =
  /^\s*(?:(?:please|can you|could you|wil je|kun je|kan je|zou je)\s+)?(?:forget|delete|remove|vergeet|vergeten|wis|wissen|verwijder|verwijderen)\b(?!\s+(?:not|niet)\b)([\s\S]*)$/iu;
const FORGET_FILLER = new Set(
  "a an about after all also and are be by can could dat de dit doe do from graag het i ik in is je me mijn of please the this to uit van was wil with would you jouw geheugen memory".split(
    " ",
  ),
);

function forgetQuery(text: string): string | undefined {
  const match = FORGET_REQUEST.exec(text);
  if (!match) return undefined;
  return (match[1] ?? "")
    .replace(/\b(?:that\s+i|that\s+my|dat\s+ik|dat\s+mijn)\b/giu, " ")
    .replace(/\b(?:from\s+my\s+memory|from\s+memory|uit\s+(?:je|mijn)\s+geheugen)\b/giu, " ")
    .trim();
}

function contentWords(text: string): Set<string> {
  return new Set(
    (text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
      .map((word) => word.length > 5 && word.endsWith("en") ? word.slice(0, -2) : word)
      .map((word) => word.length > 4 && word.endsWith("s") ? word.slice(0, -1) : word)
      .map((word) => word.length > 4 && word.endsWith("t") ? word.slice(0, -1) : word)
      .filter((word) => word.length > 2 && !FORGET_FILLER.has(word)),
  );
}

const DUTCH = /\b(de|het|een|ik|je|jij|niet|wel|ook|mijn|morgen|vandaag|graag|dochter|zoon)\b/giu;
const ENGLISH = /\b(the|a|an|i|you|not|also|my|tomorrow|today|please|daughter|son)\b/giu;

/** A tiny nl/en guess for the L1 `language` column; undefined when unclear. */
export function guessLanguage(text: string): "nl" | "en" | undefined {
  const dutch = text.match(DUTCH)?.length ?? 0;
  const english = text.match(ENGLISH)?.length ?? 0;
  if (dutch === english) return undefined;
  return dutch > english ? "nl" : "en";
}

/**
 * The long-term memory service: stores turns (L1), runs the asynchronous write
 * path in a durable queue, and retrieves a memory block for each turn.
 */
export class MemoryService {
  readonly memory: Memory;
  readonly queue: JobQueue;
  private readonly options: MemoryServiceOptions;
  private maintenanceTimer: ReturnType<typeof setInterval> | undefined;

  constructor(options: MemoryServiceOptions) {
    this.options = options;
    this.memory = options.memory;
    this.queue = new JobQueue(options.memory.store, options.queue);
    const pipeline = new WritePipeline({
      memory: options.memory,
      gate: options.gate,
      extractor: options.extractor,
      reconciler: options.reconciler,
      ...(options.gateThreshold === undefined ? {} : { gateThreshold: options.gateThreshold }),
      ...(options.onTrace ? { onTrace: options.onTrace } : {}),
      isActive: () => this.active(),
    });
    // Jobs queued before consent was revoked finish without being processed.
    this.queue.register("turn", async (job, finish, signal) => {
      if (this.active()) await pipeline.process(job, finish, signal);
    });
    const consolidator = options.consolidator;
    if (consolidator) {
      this.queue.register("consolidate", async (_job, finish, signal) => {
        if (!this.active()) return;
        const report = await consolidator.run(signal, finish);
        options.onConsolidation?.(report);
      });
    }
  }

  get store() {
    return this.memory.store;
  }

  get consentRequired(): boolean {
    return this.options.requireConsent !== false;
  }

  /** Whether turns may be stored and memories used. */
  active(): boolean {
    return !this.consentRequired || this.store.hasConsent("memory");
  }

  /** Recovers interrupted jobs, purges expired transcripts, and resumes the queue. */
  start(maintenanceIntervalMs = 3_600_000): void {
    this.queue.recover();
    this.maintenance();
    this.queue.kick();
    this.maintenanceTimer = setInterval(() => this.maintenance(), maintenanceIntervalMs);
    this.maintenanceTimer.unref?.();
  }

  async stop(): Promise<void> {
    if (this.maintenanceTimer) clearInterval(this.maintenanceTimer);
    await this.queue.stop();
  }

  maintenance(): void {
    this.store.purgeExpiredTurns();
    this.store.database.db
      .prepare("DELETE FROM jobs WHERE status = 'done' AND updated_at < ?")
      .run(new Date(Date.parse(this.store.now()) - 7 * 86_400_000).toISOString());
    if (this.consolidationDue()) this.consolidate();
  }

  /** True when System 2 has not run recently and no turns wait for the write path. */
  consolidationDue(): boolean {
    const consolidator = this.options.consolidator;
    if (!consolidator || !this.active() || this.queue.pendingCount() > 0) return false;
    const lastRun = consolidator.lastRun();
    const interval = this.options.consolidationIntervalMs ?? 20 * 3_600_000;
    return !lastRun || Date.parse(this.store.now()) - Date.parse(lastRun) >= interval;
  }

  /** Queues a consolidation run unless one is already queued. Returns false without System 2. */
  consolidate(): boolean {
    if (!this.options.consolidator || !this.active()) return false;
    const queued = this.store.database.db
      .prepare("SELECT 1 FROM jobs WHERE kind = 'consolidate' AND status IN ('pending', 'running') LIMIT 1")
      .get();
    if (!queued) this.queue.enqueue("consolidate", {});
    this.queue.kick();
    return true;
  }

  /**
   * Stores a user turn as L1 (credentials removed) and queues the write path.
   * Call `flush()` after the reply so extraction never competes with it.
   */
  recordUserTurn(input: TurnInput): Turn | undefined {
    if (!this.active()) return undefined;
    if (forgetQuery(input.text) !== undefined) return undefined;
    const existing = this.store.findTurn(input.sessionId, input.turnId, "user");
    if (existing) return existing;
    const { text, found } = redactCredentials(input.text);
    return this.store.database.transaction(() => {
      const language = guessLanguage(text);
      const turn = this.store.appendTurn({
        sessionId: input.sessionId,
        turnId: input.turnId,
        role: "user",
        text,
        ...(language ? { language } : {}),
        ...(input.createdAt ? { createdAt: input.createdAt } : {}),
      });
      if (found) this.store.audit("turn.credential-removed", undefined, { turnId: turn.id });
      this.queue.enqueue("turn", {}, turn.id);
      return turn;
    });
  }

  /**
   * Handles an explicit forget command without storing its text. Deletes only
   * when one candidate has a clearly stronger lexical match than the rest.
   */
  async forgetRequest(text: string, signal?: AbortSignal): Promise<ForgetOutcome | undefined> {
    const query = forgetQuery(text);
    if (query === undefined) return undefined;
    if (!this.active()) return "inactive";
    const queryWords = contentWords(query);
    if (queryWords.size === 0) return "ambiguous";

    const candidates = await this.memory.search(query, { limit: 20 });
    signal?.throwIfAborted();
    const ranked = candidates
      .map(({ item }) => {
        const itemWords = contentWords(`${item.subject} ${item.text}`);
        const overlap = [...queryWords].filter((word) => itemWords.has(word)).length;
        return { id: item.id, score: overlap / queryWords.size };
      })
      .filter((candidate) => candidate.score >= 0.75)
      .sort((left, right) => right.score - left.score || left.id - right.id);

    const best = ranked[0];
    if (!best) return "not_found";
    if (ranked[1] && best.score - ranked[1].score < 0.25) return "ambiguous";
    signal?.throwIfAborted();
    return this.store.database.transaction(() => {
      if (!this.store.getItem(best.id)) return "not_found";
      const ids = this.store.database.db.prepare(`
        WITH RECURSIVE forgotten(id) AS (
          SELECT ?
          UNION
          SELECT l.to_id FROM item_links l JOIN forgotten f ON l.from_id = f.id
          WHERE l.kind = 'supersedes'
        )
        SELECT id FROM forgotten
      `).all(best.id).map((row) => Number(row.id));
      const sources = ids.flatMap((id) => this.store.sourceTurns(id));
      let transcripts = 0;
      // Remove linked source turns and their paired replies, not whole sessions.
      // Otherwise recall can restore the forgotten fact or its previous version.
      for (const source of sources) {
        transcripts += Number(this.store.database.db.prepare(`
          DELETE FROM turns WHERE id = ? OR
            (session_id = ? AND turn_id = ? AND role IN ('user', 'assistant'))
        `).run(source.id, source.sessionId, source.turnId).changes);
      }
      for (const id of ids) this.memory.deleteItem(id, "conversational-forget");
      this.store.audit("transcripts.forget", undefined, { count: transcripts });
      return "deleted";
    });
  }

  /** Stores an assistant turn as L1. Assistant text is context only, never a fact source. */
  recordAssistantTurn(input: TurnInput): Turn | undefined {
    if (!this.active()) return undefined;
    const existing = this.store.findTurn(input.sessionId, input.turnId, "assistant");
    if (existing) return existing;
    const { text } = redactCredentials(input.text);
    const language = guessLanguage(text);
    return this.store.appendTurn({
      sessionId: input.sessionId,
      turnId: input.turnId,
      role: "assistant",
      text,
      ...(language ? { language } : {}),
      ...(input.createdAt ? { createdAt: input.createdAt } : {}),
    });
  }

  /** Stores an app or home event as an observation and queues extraction. */
  recordObservation(input: ObservationInput): Turn | undefined {
    if (!this.active()) return undefined;
    if (!/^[a-z][a-z0-9._:-]{0,63}$/.test(input.source)) {
      throw new RangeError("Observation source must be a short lowercase identifier.");
    }
    const sessionId = input.sessionId ?? `observations:${input.source}`;
    const turnId = input.eventId ?? `${input.source}:${this.store.now()}`;
    const existing = this.store.findTurn(sessionId, turnId, "observation");
    if (existing) return existing;
    const { text } = redactCredentials(input.text);
    return this.store.database.transaction(() => {
      const turn = this.store.appendTurn({
        sessionId,
        turnId,
        role: "observation",
        text,
        source: input.source,
        ...(input.createdAt ? { createdAt: input.createdAt } : {}),
      });
      this.queue.enqueue("turn", {}, turn.id);
      return turn;
    });
  }

  /** Starts the write path for queued turns in the background. */
  flush(): void {
    this.queue.kick();
  }

  /** Processes all queued work and resolves when idle (tests, evaluation). */
  drain(): Promise<void> {
    return this.queue.drain();
  }

  async retrieve(userTurn: string, previousAssistantTurn?: string, signal?: AbortSignal): Promise<RetrievalResult> {
    if (!this.active()) return { block: "", items: [], estimatedTokens: 0 };
    return retrieveMemories(
      this.memory,
      {
        userTurn,
        ...(previousAssistantTurn ? { previousAssistantTurn } : {}),
        now: new Date(this.store.now()),
        ...(signal ? { signal } : {}),
      },
      { ...this.options.retrieval, includeHealth: this.store.hasConsent("health") },
    );
  }

  async recall(request: RecallRequest): Promise<RecallResult> {
    if (!this.active()) return { excerpts: [] };
    return recallMemory(this.memory, request, { includeHealth: this.store.hasConsent("health") });
  }
}
