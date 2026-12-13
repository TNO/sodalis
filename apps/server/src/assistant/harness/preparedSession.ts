import type { AgentSession } from "@earendil-works/pi-coding-agent";
import type { AvailableAppAction } from "@sodalis/assistant";
import type { MemoryService } from "@sodalis/memory";
import { appendCompanionHistory, refreshCompanionContext } from "./companionSession.js";
import type { CompanionModel } from "./companionModel.js";
import type { CompanionSessionInput } from "./workflow.js";

const WAIT_PROMPT = "There is nothing to do yet. Do not call any tools. Reply only READY and wait for the next user question.";
const PREPARATION_TIMEOUT_MS = 60_000;
const RESERVATION_MAX_AGE_MS = 5 * 60_000;

interface Reservation {
  readonly sessionId: string;
  readonly actions: string;
  readonly memory: MemoryService | undefined;
  current?: CompanionSessionInput;
  session?: AgentSession;
  ready: boolean;
  cancelled: boolean;
  readyAt?: number;
  timeout?: ReturnType<typeof setTimeout>;
}

/**
 * One unowned Pi session. Its tools stay inert until a matching workflow
 * claims it and supplies the real workflow's authority and callbacks.
 */
export class PreparedSession {
  private reservation: Reservation | undefined;
  private draining: Promise<void> = Promise.resolve();

  constructor(
    private readonly model: CompanionModel,
    private readonly memoryForSession: ((sessionId: string) => MemoryService | undefined) | undefined,
    private readonly create: (input: CompanionSessionInput, isPreparing: () => boolean) => Promise<AgentSession>,
  ) {}

  prepare(sessionId: string, actions: readonly AvailableAppAction[]): boolean {
    const existing = this.reservation;
    if (existing) {
      if (existing.sessionId !== sessionId) return false;
      if (existing.actions === JSON.stringify(actions) &&
          (!existing.readyAt || Date.now() - existing.readyAt < 2 * 60_000)) return true;
      void this.discard(existing);
    }
    const reservation: Reservation = {
      sessionId, actions: JSON.stringify(actions), memory: this.memoryForSession?.(sessionId),
      ready: false, cancelled: false,
    };
    this.reservation = reservation;
    reservation.timeout = setTimeout(() => {
      if (!reservation.ready) void this.discard(reservation);
    }, PREPARATION_TIMEOUT_MS);
    void this.draining.then(() => {
      if (!reservation.cancelled) return this.fill(reservation, actions);
      return undefined;
    }).catch((error: unknown) => {
      if (!reservation.cancelled) console.error("Preparing the companion session failed:", error);
      void this.discard(reservation);
    });
    return true;
  }

  cancel(sessionId: string): void {
    if (this.reservation?.sessionId === sessionId) void this.discard(this.reservation);
  }

  cancelAll(): Promise<void> {
    return this.discard();
  }

  async claim(input: CompanionSessionInput): Promise<AgentSession | undefined> {
    const reservation = this.reservation;
    if (!reservation) {
      await this.draining;
      return undefined;
    }
    const actions = input.desktopActions?.availableActions ?? [];
    if (!reservation.ready || reservation.sessionId !== input.sessionId ||
        reservation.actions !== JSON.stringify(actions) || reservation.memory !== input.memory) {
      await this.discard(reservation);
      return undefined;
    }
    this.reservation = undefined;
    clearTimeout(reservation.timeout);
    reservation.current = input;
    const session = reservation.session!;
    try {
      await refreshCompanionContext(session);
      appendCompanionHistory(session, this.model.model, input.history);
      return session;
    } catch (error) {
      session.dispose();
      throw error;
    }
  }

  private async fill(reservation: Reservation, actions: readonly AvailableAppAction[]): Promise<void> {
    const current = () => reservation.current;
    const desktopActions = actions.length ? {
      availableActions: actions,
      get appContext() { return current()?.desktopActions?.appContext; },
      request: (...args: Parameters<NonNullable<CompanionSessionInput["desktopActions"]>["request"]>) => {
        const desktop = current()?.desktopActions;
        if (!desktop) return Promise.resolve({ status: "failed" as const, message: "No workflow owns this action." });
        return desktop.request(...args);
      },
    } : undefined;
    const input: CompanionSessionInput = {
      get history() { return current()?.history ?? []; },
      get question() { return current()?.question ?? WAIT_PROMPT; },
      sessionId: reservation.sessionId,
      notificationOnly: false,
      budget: { onUnproductive: () => current()?.budget.onUnproductive() },
      ...(reservation.memory ? { memory: reservation.memory } : {}),
      ...(desktopActions ? { desktopActions } : {}),
      requestSideSession: (purpose) => current()?.requestSideSession?.(purpose) ?? "conflict",
      observeModelRequest: (observation) => current()?.observeModelRequest?.(observation),
    };
    const session = await this.create(input, () => !reservation.current);
    if (reservation.cancelled) { session.dispose(); return; }
    reservation.session = session;
    let attemptedTool = false;
    const unsubscribe = session.subscribe((event) => {
      if (event.type === "tool_execution_start") {
        attemptedTool = true;
        void session.abort().catch((error: unknown) => console.error("Stopping preparation failed:", error));
      }
    });
    let keep = false;
    try {
      await session.prompt(WAIT_PROMPT, { expandPromptTemplates: false });
      if (reservation.cancelled) return;
      const answer = [...session.state.messages].reverse().find((message) => message.role === "assistant");
      if (attemptedTool || !answer || answer.role !== "assistant" || answer.stopReason !== "stop" ||
          answer.content.some((part) => part.type === "toolCall") ||
          !answer.content.some((part) => part.type === "text" && part.text.trim())) {
        throw new Error("The preparation did not produce a tool-free response.");
      }
      clearTimeout(reservation.timeout);
      reservation.ready = true;
      reservation.readyAt = Date.now();
      reservation.timeout = setTimeout(() => void this.discard(reservation), RESERVATION_MAX_AGE_MS);
      keep = true;
    } finally {
      unsubscribe();
      if (!keep) {
        session.dispose();
        reservation.session = undefined;
      }
    }
  }

  private discard(reservation = this.reservation): Promise<void> {
    if (!reservation || reservation.cancelled) return this.draining;
    if (this.reservation === reservation) this.reservation = undefined;
    reservation.cancelled = true;
    clearTimeout(reservation.timeout);
    const session = reservation.session;
    if (session) {
      if (reservation.ready) session.dispose();
      else {
        const stopping = session.abort().catch((error: unknown) => console.error("Stopping preparation failed:", error));
        this.draining = Promise.all([this.draining, stopping]).then(() => {});
      }
    }
    return this.draining;
  }
}
