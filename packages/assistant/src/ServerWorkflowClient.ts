import type { AssistantAppContext, ConversationMessage } from "./index.js";
import type { AssistantActionInvocation, AvailableAppAction } from "./AssistantActions.js";

export interface WorkflowActionResult {
  readonly status: "completed" | "cancelled" | "failed" | "uncertain";
  readonly message: string;
}

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** Lifecycle events of one server-side companion workflow. */
export type CompanionWorkflowEvent =
  | { readonly type: "started"; readonly workflowId: string; readonly sequence: number }
  | { readonly type: "action"; readonly workflowId: string; readonly sequence: number; readonly sessionId: string; readonly requestId: string; readonly invocation: AssistantActionInvocation }
  | { readonly type: "action_cancelled"; readonly workflowId: string; readonly sequence: number; readonly requestId: string }
  | { readonly type: "session"; readonly workflowId: string; readonly sequence: number; readonly sessionId: string; readonly state: "paused" | "running" }
  | { readonly type: "side_result"; readonly workflowId: string; readonly sequence: number; readonly sessionId: string; readonly inputId: string; readonly outcome: "answer" | "failed" | "cancelled"; readonly text: string }
  | { readonly type: "answer"; readonly workflowId: string; readonly sequence: number; readonly inputId: string; readonly text: string }
  | { readonly type: "failed"; readonly workflowId: string; readonly sequence: number; readonly code: string; readonly residentMessage: string }
  | { readonly type: "cancelled"; readonly workflowId: string; readonly sequence: number };

export interface CompanionWorkflowStartRequest {
  readonly sessionId: string;
  readonly workflowId: string;
  readonly inputId: string;
  readonly messages: readonly ConversationMessage[];
  readonly availableActions?: readonly AvailableAppAction[];
  readonly appContext?: AssistantAppContext;
  readonly signal: AbortSignal;
}

export type CompanionSteerResult = "accepted" | "duplicate" | "not_running" | "conflict";

export interface CompanionWorkflowClient {
  prepare?(sessionId: string, actions: readonly AvailableAppAction[]): Promise<"preparing" | "busy" | "disabled">;
  cancelPreparation?(sessionId: string): Promise<void>;
  start(request: CompanionWorkflowStartRequest): AsyncIterable<CompanionWorkflowEvent>;
  steer(request: { readonly workflowId: string; readonly inputId: string; readonly text: string }): Promise<CompanionSteerResult>;
  cancel(workflowId: string): Promise<void>;
  resume(workflowId: string, sessionId: string): Promise<void>;
  cancelSide(workflowId: string, sessionId: string): Promise<void>;
  actionResult(workflowId: string, sessionId: string, requestId: string, result: WorkflowActionResult): Promise<"accepted" | "conflict">;
}

export interface ServerWorkflowClientOptions {
  readonly baseUrl?: string;
  readonly fetch?: FetchLike;
  readonly trace?: {
    readonly capture: () => ((record: Readonly<Record<string, unknown>>) => void) | undefined;
  };
}

const MAX_TEXT = 12_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function decodeEvent(json: string, workflowId: string, expectedSequence: number): CompanionWorkflowEvent {
  const value: unknown = JSON.parse(json);
  if (!isRecord(value) || value.workflowId !== workflowId || value.sequence !== expectedSequence) {
    throw new Error("Assistant server returned a stale or invalid workflow event.");
  }
  const base = { workflowId, sequence: expectedSequence };
  if (value.type === "started") return { type: "started", ...base };
  if (value.type === "cancelled") return { type: "cancelled", ...base };
  if (value.type === "action_cancelled" && typeof value.requestId === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(value.requestId)) {
    return { type: "action_cancelled", ...base, requestId: value.requestId };
  }
  if (value.type === "action" && typeof value.sessionId === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(value.sessionId) &&
      typeof value.requestId === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(value.requestId) &&
      isRecord(value.invocation) && typeof value.invocation.id === "string" && value.invocation.id.length <= 128 &&
      isRecord(value.invocation.arguments)) {
    return { type: "action", ...base, sessionId: value.sessionId, requestId: value.requestId,
      invocation: { id: value.invocation.id, arguments: value.invocation.arguments } };
  }
  if (value.type === "session" && typeof value.sessionId === "string" && (value.state === "paused" || value.state === "running")) {
    return { type: "session", ...base, sessionId: value.sessionId, state: value.state };
  }
  if (value.type === "side_result" && typeof value.sessionId === "string" && typeof value.inputId === "string" &&
      (value.outcome === "answer" || value.outcome === "failed" || value.outcome === "cancelled") &&
      typeof value.text === "string" && value.text.trim() && value.text.length <= MAX_TEXT) {
    return { type: "side_result", ...base, sessionId: value.sessionId, inputId: value.inputId, outcome: value.outcome, text: value.text };
  }
  if (
    value.type === "answer" &&
    typeof value.inputId === "string" &&
    typeof value.text === "string" &&
    value.text.trim() &&
    value.text.length <= MAX_TEXT
  ) {
    return { type: "answer", ...base, inputId: value.inputId, text: value.text };
  }
  if (
    value.type === "failed" &&
    typeof value.code === "string" &&
    typeof value.residentMessage === "string" &&
    value.residentMessage.length <= MAX_TEXT
  ) {
    return { type: "failed", ...base, code: value.code, residentMessage: value.residentMessage };
  }
  throw new Error("Assistant server returned an invalid workflow event.");
}

function frameData(frame: string): string | undefined {
  const data = frame
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");
  return data || undefined;
}

async function serverError(response: Response): Promise<Error> {
  const payload: unknown = await response.json().catch(() => undefined);
  return new Error(
    isRecord(payload) && typeof payload.error === "string"
      ? payload.error
      : `Assistant server returned HTTP ${response.status}.`,
  );
}

/** Talks to the assistant server's `/assistant/workflows` routes. */
export class ServerWorkflowClient implements CompanionWorkflowClient {
  private readonly endpoint: string;
  private readonly fetcher: FetchLike;
  private readonly trace: ServerWorkflowClientOptions["trace"];

  constructor(options: ServerWorkflowClientOptions = {}) {
    this.endpoint = `${(options.baseUrl ?? "/api").replace(/\/+$/, "")}/assistant/workflows`;
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.trace = options.trace;
  }

  async prepare(sessionId: string, actions: readonly AvailableAppAction[]): Promise<"preparing" | "busy" | "disabled"> {
    const response = await this.fetcher(`${this.endpoint}/prepare`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId, availableActions: actions }),
    });
    if (!response.ok) throw await serverError(response);
    const result: unknown = await response.json();
    if (!isRecord(result) || (result.status !== "preparing" && result.status !== "busy" && result.status !== "disabled")) {
      throw new Error("Assistant server returned an invalid preparation status.");
    }
    return result.status;
  }

  async cancelPreparation(sessionId: string): Promise<void> {
    const response = await this.fetcher(`${this.endpoint}/prepare/cancel`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId }),
    });
    if (!response.ok) throw await serverError(response);
  }

  async *start(request: CompanionWorkflowStartRequest): AsyncIterable<CompanionWorkflowEvent> {
    request.signal.throwIfAborted();
    const trace = this.trace?.capture();
    const response = await this.fetcher(this.endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sessionId: request.sessionId,
        workflowId: request.workflowId,
        inputId: request.inputId,
        messages: request.messages,
        ...(trace ? { captureTrace: true } : {}),
        ...(request.availableActions ? { availableActions: request.availableActions } : {}),
        ...(request.appContext ? { appContext: request.appContext } : {}),
      }),
      signal: request.signal,
    });
    if (!response.ok) throw await serverError(response);
    if (response.headers.get("x-sodalis-workflow-id") !== request.workflowId) {
      throw new Error("Assistant server returned a mismatched workflow ID.");
    }
    if (!(response.headers.get("content-type") ?? "").toLowerCase().startsWith("text/event-stream") || !response.body) {
      throw new Error("Assistant server returned an unsupported response format.");
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let sequence = 0;
    const cancelReader = () => void reader.cancel(request.signal.reason).catch(() => {});
    request.signal.addEventListener("abort", cancelReader, { once: true });
    try {
      while (true) {
        const result = await reader.read();
        request.signal.throwIfAborted();
        buffer += decoder.decode(result.value, { stream: !result.done });
        if (result.done) buffer += "\n\n";
        let delimiter = buffer.search(/\r?\n\r?\n/);
        while (delimiter >= 0) {
          const frame = buffer.slice(0, delimiter);
          const data = frameData(frame);
          buffer = buffer.slice(delimiter + (buffer[delimiter] === "\r" ? 4 : 2));
          if (data) {
            if (/^event:\s*trace\s*$/m.test(frame)) {
              const record: unknown = JSON.parse(data);
              if (!isRecord(record) || typeof record.event !== "string") {
                throw new Error("Assistant server returned an invalid diagnostic record.");
              }
              trace?.(record);
              delimiter = buffer.search(/\r?\n\r?\n/);
              continue;
            }
            const event = decodeEvent(data, request.workflowId, sequence++);
            yield event;
            if (event.type === "answer" || event.type === "failed" || event.type === "cancelled") return;
          }
          delimiter = buffer.search(/\r?\n\r?\n/);
        }
        if (result.done) return;
      }
    } finally {
      request.signal.removeEventListener("abort", cancelReader);
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  }

  async steer(request: { readonly workflowId: string; readonly inputId: string; readonly text: string }): Promise<CompanionSteerResult> {
    const response = await this.fetcher(`${this.endpoint}/${encodeURIComponent(request.workflowId)}/steer`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ inputId: request.inputId, text: request.text }),
    });
    const payload: unknown = await response.json().catch(() => undefined);
    const status = isRecord(payload) ? payload.status : undefined;
    if (status === "accepted" || status === "duplicate" || status === "not_running" || status === "conflict") {
      return status;
    }
    throw response.ok ? new Error("Assistant server returned an invalid steering result.") : await serverError(response);
  }

  async cancel(workflowId: string): Promise<void> {
    const response = await this.fetcher(`${this.endpoint}/${encodeURIComponent(workflowId)}/cancel`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    if (!response.ok && response.status !== 409) throw await serverError(response);
  }

  async resume(workflowId: string, sessionId: string): Promise<void> {
    const response = await this.fetcher(`${this.endpoint}/${encodeURIComponent(workflowId)}/resume`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId }),
    });
    if (!response.ok) throw await serverError(response);
    const result: unknown = await response.json();
    if (!isRecord(result) || result.status !== "accepted") throw new Error("Invalid resume acknowledgement.");
  }

  async cancelSide(workflowId: string, sessionId: string): Promise<void> {
    const response = await this.fetcher(`${this.endpoint}/${encodeURIComponent(workflowId)}/side/cancel`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId }),
    });
    if (!response.ok && response.status !== 409) throw await serverError(response);
  }

  async actionResult(workflowId: string, sessionId: string, requestId: string, result: WorkflowActionResult): Promise<"accepted" | "conflict"> {
    const response = await this.fetcher(`${this.endpoint}/${encodeURIComponent(workflowId)}/actions/result`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId, requestId, result }),
    });
    const payload: unknown = await response.json();
    if (response.ok && isRecord(payload) && payload.status === "accepted") return "accepted";
    if (response.status === 409 && isRecord(payload) && payload.status === "conflict") return "conflict";
    throw new Error("The desktop action result could not be acknowledged; its outcome may be uncertain.");
  }
}
