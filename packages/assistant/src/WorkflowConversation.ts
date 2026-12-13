import type {
  AssistantAppContext,
  ConversationAudioOutput,
  ConversationMessage,
  ConversationSnapshot,
} from "./index.js";
import type { AssistantActionResult, AssistantActionRuntime } from "./AssistantActions.js";
import type { CompanionWorkflowClient, CompanionWorkflowEvent, WorkflowActionResult } from "./ServerWorkflowClient.js";

/**
 * Desktop side of the Pi companion workflow.
 *
 * - Speech onset stops playback and queued speech, but keeps the workflow.
 * - A new message while a workflow runs is sent as steering; if the server
 *   reports the workflow already settled, a new workflow starts after the old
 *   terminal event is consumed, so the message is neither dropped nor sent twice.
 * - An answer is not spoken while a newer local utterance awaits transcription
 *   or submission; it is held and spoken only if that utterance is discarded.
 * - Only `cancelTurn` cancels the workflow.
 */

export interface WorkflowConversationOptions {
  readonly client: CompanionWorkflowClient;
  readonly audioOutput: ConversationAudioOutput;
  readonly actionRuntime?: AssistantActionRuntime;
  readonly getAppContext?: () => AssistantAppContext | undefined | Promise<AssistantAppContext | undefined>;
  readonly onChange?: (snapshot: ConversationSnapshot) => void;
  readonly createSessionId?: () => string;
  readonly createId?: (prefix: string) => string;
  readonly historyMessageLimit?: number;
  readonly language?: string;
}

interface ActiveWorkflow {
  readonly id: string;
  readonly stream: AbortController;
  readonly done: Promise<void>;
  latestInputId: string;
  /** Steering inputs sent but not yet acknowledged; an answer may already cover one. */
  readonly pendingInputIds: Set<string>;
  terminal: boolean;
  cancelled: boolean;
  sideSessionId?: string;
}

interface ActiveAction {
  readonly workflow: ActiveWorkflow;
  readonly sessionId: string;
  readonly requestId: string;
  confirmationId?: string;
  invalidated: boolean;
}

const MAX_MESSAGE_LENGTH = 12_000;
const MAX_HISTORY_MESSAGES = 24;
const PREPARATION_REFRESH_MS = 3 * 60_000;
let idSequence = 0;

function defaultId(prefix: string): string {
  idSequence += 1;
  return `${prefix}:${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${idSequence.toString(36)}`}`;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class WorkflowConversationOrchestrator {
  readonly sessionId: string;

  private readonly client: CompanionWorkflowClient;
  private readonly audioOutput: ConversationAudioOutput;
  private readonly actionRuntime: AssistantActionRuntime | undefined;
  private readonly getAppContext: WorkflowConversationOptions["getAppContext"];
  private readonly onChange: WorkflowConversationOptions["onChange"];
  private readonly createId: (prefix: string) => string;
  private readonly historyMessageLimit: number;
  private readonly language: string;
  private history: ConversationMessage[] = [];
  private active: ActiveWorkflow | undefined;
  private activeAction: ActiveAction | undefined;
  private speech: { readonly id: string; readonly abort: AbortController } | undefined;
  private heldAnswer: string | undefined;
  private sideContinuation: { active: ActiveWorkflow; sessionId: string; text: string; spoken: boolean } | undefined;
  private advancingSide = false;
  private utterancePending = false;
  private submissions = 0;
  private snapshot: ConversationSnapshot;
  private preparationEnabled = false;
  private preparationTimer: ReturnType<typeof setTimeout> | undefined;
  private preparationRequest: Promise<void> | undefined;
  private preparationCancellation: Promise<void> | undefined;
  private preparationUnavailableReported = false;

  constructor(options: WorkflowConversationOptions) {
    this.client = options.client;
    this.audioOutput = options.audioOutput;
    this.actionRuntime = options.actionRuntime;
    this.getAppContext = options.getAppContext;
    this.onChange = options.onChange;
    this.createId = options.createId ?? defaultId;
    this.sessionId = (options.createSessionId ?? (() => this.createId("session")))();
    this.historyMessageLimit = options.historyMessageLimit ?? MAX_HISTORY_MESSAGES;
    this.language = options.language ?? "nl-NL";
    if (!Number.isInteger(this.historyMessageLimit) || this.historyMessageLimit < 2 || this.historyMessageLimit > MAX_HISTORY_MESSAGES) {
      throw new RangeError(`Conversation history limit must be between two and ${MAX_HISTORY_MESSAGES}.`);
    }
    this.snapshot = { sessionId: this.sessionId, state: "idle", userTranscript: "", assistantText: "", interruptible: true };
  }

  get state(): ConversationSnapshot {
    return this.snapshot;
  }

  /** Called after the avatar and desktop actions are ready. */
  prepare(): void {
    if (this.preparationEnabled || !this.client.prepare) return;
    this.preparationEnabled = true;
    this.schedulePreparation(0);
  }

  pausePreparation(): void {
    if (!this.preparationEnabled) return;
    this.preparationEnabled = false;
    clearTimeout(this.preparationTimer);
    const request = this.preparationRequest ?? Promise.resolve();
    const cancellation = request.then(() => {
      if (!this.preparationEnabled) return this.client.cancelPreparation?.(this.sessionId);
      return undefined;
    }).catch((error: unknown) =>
      console.error("Cancelling companion preparation failed:", error))
      .finally(() => {
        if (this.preparationCancellation === cancellation) this.preparationCancellation = undefined;
        if (this.preparationEnabled) this.schedulePreparation(0);
      });
    this.preparationCancellation = cancellation;
  }

  dispose(): void {
    this.pausePreparation();
  }

  private schedulePreparation(delay: number): void {
    if (!this.preparationEnabled) return;
    if (this.preparationCancellation) return;
    clearTimeout(this.preparationTimer);
    this.preparationTimer = setTimeout(() => {
      if (!this.preparationEnabled) return;
      if (this.running || this.preparationRequest) {
        this.schedulePreparation(PREPARATION_REFRESH_MS);
        return;
      }
      try {
        const actions = this.actionRuntime?.getAvailableActions() ?? [];
        let nextDelay = PREPARATION_REFRESH_MS;
        const request = this.client.prepare!(this.sessionId, actions)
          .then((status) => {
            if (status === "busy") nextDelay = 5_000;
            if (status === "disabled" && !this.preparationUnavailableReported) {
              console.warn("Companion preparation is disabled for this model provider.");
              this.preparationUnavailableReported = true;
            } else if (status === "preparing") this.preparationUnavailableReported = false;
          })
          .catch((error: unknown) => console.error("Preparing the companion session failed:", error))
          .finally(() => {
            if (this.preparationRequest === request) this.preparationRequest = undefined;
            this.schedulePreparation(nextDelay);
          });
        this.preparationRequest = request;
      } catch (error) {
        console.error("Preparing the companion session failed:", error);
        this.schedulePreparation(PREPARATION_REFRESH_MS);
      }
    }, delay);
  }

  get notificationBusy(): boolean {
    return this.running || Boolean(this.speech || this.sideContinuation) || this.utterancePending ||
      this.submissions > 0 || this.snapshot.state !== "idle";
  }

  async notifyHousehold(text: string): Promise<boolean> {
    if (this.notificationBusy) return false;
    return this.speak(text);
  }

  private get running(): boolean {
    return Boolean(this.active && !this.active.terminal);
  }

  setListening(listening: boolean): void {
    if (this.running || this.speech) return;
    if (listening) this.update({ state: "listening", error: undefined });
    else if (this.snapshot.state === "listening") this.update({ state: "idle", error: undefined });
  }

  /** Speech onset: stop talking now, keep the workflow, and hold answers until the utterance resolves. */
  setTranscribing(): void {
    this.utterancePending = true;
    this.stopSpeech();
    this.update({ state: "transcribing", userTranscript: "", error: undefined });
  }

  /** The pending utterance produced no message; a held answer may now be spoken. */
  discardUtterance(): void {
    if (!this.utterancePending) return;
    this.utterancePending = false;
    this.releaseHeldAnswer();
    if (!this.speech) this.update({ state: this.snapshot.pendingConfirmation ? "awaiting-confirmation" : this.running ? "thinking" : "idle" });
  }

  /** Barge-in: stop speaking only. */
  setInterrupted(): void {
    this.stopSpeech();
    this.update({ state: this.running ? "thinking" : "interrupted", error: undefined });
  }

  /** Explicit task cancellation. */
  cancelTurn(all = false): void {
    this.stopSpeech();
    this.heldAnswer = undefined;
    const active = this.active;
    if (active && !active.terminal) {
      const actionMayHaveExecuted = Boolean(this.activeAction && !this.activeAction.confirmationId);
      if (!all && this.sideContinuation) {
        void this.continueAfterSide();
        return;
      }
      if (!all && active.sideSessionId) {
        this.invalidateAction();
        if (actionMayHaveExecuted) this.update({ assistantText: "The action may already have taken effect. Check before retrying." });
        void this.client.cancelSide(active.id, active.sideSessionId).catch((error: unknown) => this.reportError(error));
        return;
      }
      this.sideContinuation = undefined;
      this.invalidateAction();
      active.cancelled = true;
      active.terminal = true;
      void this.client.cancel(active.id).catch((error: unknown) => console.error("Cancelling the workflow failed:", error));
      active.stream.abort(new DOMException("Workflow cancelled.", "AbortError"));
      this.update({ state: "interrupted", sideSessionActive: false, error: undefined,
        ...(actionMayHaveExecuted ? { assistantText: "The action may already have taken effect. Check before retrying." } : {}) });
    }
  }

  reportError(error: unknown): void {
    this.cancelTurn(true);
    this.update({ state: "error", error: message(error) });
  }

  reportInputError(error: unknown): void {
    this.discardUtterance();
    if (this.running) return;
    this.update({ state: "error", error: message(error) });
  }

  notifyPlaybackState(speechId: string, speaking: boolean): void {
    if (this.speech?.id !== speechId) return;
    if (speaking) this.update({ state: "speaking", error: undefined });
  }

  async confirmPendingAction(confirmationId?: string): Promise<void> {
    const action = this.activeAction;
    if (!action || !this.actionRuntime || !confirmationId || action.confirmationId !== confirmationId) {
      throw new Error("No matching action confirmation is pending.");
    }
    this.stopSpeech();
    action.confirmationId = undefined;
    this.update({ state: "thinking", pendingConfirmation: undefined });
    try { await this.completeAction(action, await this.actionRuntime.confirm(confirmationId)); }
    catch (error) { await this.failAction(action, error); }
  }

  cancelPendingAction(confirmationId?: string): void {
    const action = this.activeAction;
    if (!action || !this.actionRuntime || !confirmationId || action.confirmationId !== confirmationId) {
      throw new Error("No matching action confirmation is pending.");
    }
    const result = this.actionRuntime.cancel(confirmationId);
    action.confirmationId = undefined;
    this.stopSpeech();
    void this.completeAction(action, result);
  }

  async submitUserMessage(text: string): Promise<void> {
    const userText = text.trim();
    this.utterancePending = false;
    if (!userText) {
      this.releaseHeldAnswer();
      return;
    }
    if (userText.length > MAX_MESSAGE_LENGTH) {
      this.invalidateAction();
      this.update({ state: "error", error: `Messages must be no longer than ${MAX_MESSAGE_LENGTH} characters.` });
      return;
    }
    this.stopSpeech();
    const action = this.activeAction;
    if (action?.confirmationId && this.actionRuntime) {
      try {
        const result = await this.actionRuntime.respondToConfirmation(userText);
        action.confirmationId = undefined;
        this.update({ pendingConfirmation: undefined, userTranscript: userText, state: "thinking" });
        if (result) {
          this.appendHistory({ role: "user", content: userText });
          await this.completeAction(action, result);
          return;
        }
        await this.completeAction(action, { status: "cancelled", message: "Action cancelled." });
      } catch (error) {
        await this.failAction(action, error);
        return;
      }
    }
    // An answer that arrived during this utterance stays in the history unspoken.
    this.heldAnswer = undefined;
    this.submissions += 1;
    this.update({ state: "thinking", userTranscript: userText, assistantText: "", error: undefined });
    try {
      const active = this.active;
      if (active && !active.terminal) {
        const inputId = this.createId("input");
        const entry: ConversationMessage = { role: "user", content: userText };
        // Recorded first so an answer covering this input follows it in the history.
        this.appendHistory(entry);
        active.pendingInputIds.add(inputId);
        let result: Awaited<ReturnType<CompanionWorkflowClient["steer"]>>;
        try {
          result = await this.client.steer({ workflowId: active.id, inputId, text: userText });
        } catch (error) {
          console.error("Steering the workflow failed:", error);
          result = "not_running";
        } finally {
          active.pendingInputIds.delete(inputId);
        }
        if (result === "accepted" || result === "duplicate") {
          if (!active.terminal) active.latestInputId = inputId;
          return;
        }
        // The workflow settled first: consume its terminal event, then start anew.
        await active.done;
        this.heldAnswer = undefined;
        this.history = this.history.filter((candidate) => candidate !== entry);
      }
      this.startWorkflow(userText);
    } finally {
      this.submissions -= 1;
      if (!this.utterancePending) this.releaseHeldAnswer();
    }
  }

  private startWorkflow(userText: string): void {
    const previous = this.active;
    if (previous && !previous.terminal) this.cancelTurn(true);
    const workflowId = this.createId("workflow");
    const inputId = this.createId("input");
    this.appendHistory({ role: "user", content: userText });
    const stream = new AbortController();
    let markDone!: () => void;
    const active: ActiveWorkflow = {
      id: workflowId,
      stream,
      done: new Promise<void>((resolve) => {
        markDone = resolve;
      }),
      latestInputId: inputId,
      pendingInputIds: new Set(),
      terminal: false,
      cancelled: false,
    };
    this.active = active;
    this.update({ turnId: workflowId, state: "thinking", sideSessionActive: false, error: undefined });
    void this.consume(active, [...this.history], inputId).finally(() => {
      active.terminal = true;
      markDone();
      this.schedulePreparation(0);
    });
  }

  private async consume(active: ActiveWorkflow, messages: ConversationMessage[], inputId: string): Promise<void> {
    try {
      const availableActions = this.actionRuntime?.getAvailableActions();
      const appContext = await this.getAppContext?.();
      if (active.cancelled || this.active !== active) return;
      for await (const event of this.client.start({
        sessionId: this.sessionId,
        workflowId: active.id,
        inputId,
        messages,
        ...(availableActions ? { availableActions } : {}),
        ...(appContext ? { appContext } : {}),
        signal: active.stream.signal,
      })) {
        if (active.cancelled || this.active !== active) return;
        if (event.type === "started") continue;
        if (event.type === "action") {
          void this.handleAction(active, event).catch((error: unknown) => this.reportError(error));
          continue;
        }
        if (event.type === "action_cancelled") {
          if (this.activeAction?.requestId === event.requestId) this.invalidateAction();
          continue;
        }
        if (event.type === "session") {
          if (event.state === "running") {
            active.sideSessionId = event.sessionId === this.sessionId ? undefined : event.sessionId;
            this.update({ sideSessionActive: Boolean(active.sideSessionId) });
          }
          continue;
        }
        if (event.type === "side_result") {
          this.update({ sideSessionActive: false });
          this.appendHistory({ role: "assistant", content: event.text });
          this.sideContinuation = { active, sessionId: event.sessionId, text: event.text, spoken: false };
          void this.continueAfterSide();
          continue;
        }
        this.invalidateAction();
        active.terminal = true;
        this.update({ sideSessionActive: false });
        if (event.type === "cancelled") {
          this.update({ state: "interrupted" });
        } else if (event.type === "answer") {
          if (event.inputId !== active.latestInputId && !active.pendingInputIds.has(event.inputId)) {
            throw new Error("Assistant answered an outdated message.");
          }
          active.latestInputId = event.inputId;
          this.deliver(event.text);
        } else {
          this.deliver(event.residentMessage);
        }
        return;
      }
      if (!active.cancelled && this.active === active) {
        throw new Error("The assistant workflow ended without a result.");
      }
    } catch (error) {
      if (active.cancelled || active.stream.signal.aborted || this.active !== active) return;
      this.invalidateAction();
      active.terminal = true;
      this.update({ state: "error", sideSessionActive: false, error: message(error) });
    }
  }

  private async handleAction(active: ActiveWorkflow, event: Extract<CompanionWorkflowEvent, { type: "action" }>): Promise<void> {
    const owner = active.sideSessionId ?? this.sessionId;
    if (this.utterancePending || this.submissions > 0) {
      try {
        await this.client.actionResult(active.id, event.sessionId, event.requestId,
          { status: "cancelled", message: "Action cancelled because newer resident input is pending." });
      } catch (error) { this.reportError(error); }
      return;
    }
    if (this.activeAction) {
      try {
        await this.client.actionResult(active.id, event.sessionId, event.requestId,
          { status: "uncertain", message: "Another action is still settling; its outcome may be uncertain." });
      } catch (error) { this.reportError(error); }
      return;
    }
    if (!this.actionRuntime || event.sessionId !== owner ||
        !this.actionRuntime.getAvailableActions().some(({ id }) => id === event.invocation.id)) {
      try {
        await this.client.actionResult(active.id, event.sessionId, event.requestId,
          { status: "failed", message: "The requested desktop action is unavailable." });
      } catch (error) { this.reportError(error); }
      return;
    }
    const action: ActiveAction = { workflow: active, sessionId: event.sessionId, requestId: event.requestId, invalidated: false };
    this.activeAction = action;
    try {
      const result = await this.actionRuntime.invoke(event.invocation);
      if (action.invalidated || this.activeAction !== action) {
        if (result.status === "confirmation-required") this.actionRuntime.cancel(result.pending.id);
        if (this.activeAction === action) this.activeAction = undefined;
        return;
      }
      if (result.status !== "confirmation-required") {
        await this.completeAction(action, result);
        return;
      }
      action.confirmationId = result.pending.id;
      const prompt = `${result.message}\nZeg "${result.pending.confirmationPhrase}" om te bevestigen.`;
      this.update({ state: "awaiting-confirmation", assistantText: prompt, pendingConfirmation: result.pending, error: undefined });
      void this.speak(prompt).then(() => {
        if (this.activeAction === action && action.confirmationId && !this.utterancePending)
          this.update({ state: "awaiting-confirmation", pendingConfirmation: result.pending });
      });
    } catch (error) { await this.failAction(action, error); }
  }

  private async completeAction(action: ActiveAction, result: AssistantActionResult): Promise<void> {
    if (action.invalidated || this.activeAction !== action) {
      if (this.activeAction === action) this.activeAction = undefined;
      return;
    }
    if (result.status === "confirmation-required") throw new Error("An action cannot require a second confirmation.");
    this.activeAction = undefined;
    this.update({ pendingConfirmation: undefined, state: "thinking", error: undefined });
    const response: WorkflowActionResult = { status: result.status, message: result.message };
    try {
      const status = await this.client.actionResult(action.workflow.id, action.sessionId, action.requestId, response);
      if (status !== "accepted") throw new Error("The action result was not accepted; its outcome may be uncertain.");
    } catch (error) { this.reportError(error); }
  }

  private async failAction(action: ActiveAction, error: unknown): Promise<void> {
    if (action.invalidated || this.activeAction !== action) {
      if (this.activeAction === action) this.activeAction = undefined;
      return;
    }
    console.error("Desktop action failed:", error);
    this.activeAction = undefined;
    this.update({ pendingConfirmation: undefined, state: "thinking" });
    try {
      await this.client.actionResult(action.workflow.id, action.sessionId, action.requestId,
        { status: "uncertain", message: "The desktop action failed; it may already have taken effect. Do not claim success or retry automatically." });
    } catch (resultError) { this.reportError(resultError); }
  }

  private invalidateAction(): void {
    const action = this.activeAction;
    if (!action) return;
    action.invalidated = true;
    if (action.confirmationId && this.actionRuntime) {
      this.actionRuntime.cancel(action.confirmationId);
      this.activeAction = undefined;
      this.stopSpeech();
    }
    this.update({ pendingConfirmation: undefined, state: this.running ? "thinking" : "idle" });
  }

  private deliver(text: string): void {
    this.appendHistory({ role: "assistant", content: text });
    if (this.utterancePending || this.submissions > 0) {
      this.heldAnswer = text;
      return;
    }
    void this.speak(text);
  }

  private releaseHeldAnswer(): void {
    const text = this.heldAnswer;
    this.heldAnswer = undefined;
    if (text !== undefined && this.submissions === 0) void this.speak(text);
    void this.continueAfterSide();
  }

  private async continueAfterSide(): Promise<void> {
    const side = this.sideContinuation;
    if (!side || this.advancingSide || this.utterancePending || this.submissions > 0) return;
    this.advancingSide = true;
    try {
      if (!side.spoken) {
        side.spoken = true;
        await this.speak(side.text);
      }
      if (this.sideContinuation !== side || side.active.cancelled || this.active !== side.active ||
          this.utterancePending || this.submissions > 0) return;
      await this.client.resume(side.active.id, side.sessionId);
      if (this.sideContinuation === side) this.sideContinuation = undefined;
    } catch (error) {
      console.error("Resuming the main conversation failed:", error);
      this.reportError(error);
    } finally { this.advancingSide = false; }
  }

  private async speak(text: string): Promise<boolean> {
    this.stopSpeech();
    const speech = { id: this.createId("speech"), abort: new AbortController() };
    this.speech = speech;
    this.update({ assistantText: text, state: "thinking", error: undefined });
    try {
      await this.audioOutput.speak(
        { sessionId: this.sessionId, speechId: speech.id, text, language: this.language },
        speech.abort.signal,
      );
      if (this.speech === speech) {
        this.speech = undefined;
        this.update({ state: this.running ? "thinking" : "idle" });
        return true;
      }
      return false;
    } catch (error) {
      if (this.speech !== speech || speech.abort.signal.aborted) return false;
      this.speech = undefined;
      this.update({ state: "error", error: message(error) });
      return false;
    }
  }

  private stopSpeech(): void {
    const speech = this.speech;
    this.speech = undefined;
    speech?.abort.abort(new DOMException("Speech stopped.", "AbortError"));
    this.audioOutput.stopPlayback();
    this.audioOutput.cancelTts();
  }

  private appendHistory(entry: ConversationMessage): void {
    this.history = [...this.history, entry].slice(-this.historyMessageLimit);
    while (this.history.length && this.history[0]!.role !== "user") this.history = this.history.slice(1);
  }

  private update(patch: Partial<Omit<ConversationSnapshot, "sessionId">>): void {
    this.snapshot = { ...this.snapshot, ...patch, sessionId: this.sessionId };
    this.onChange?.(this.snapshot);
  }
}
