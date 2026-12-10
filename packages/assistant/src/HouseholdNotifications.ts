interface Receipt { readonly id: string; readonly delivered: boolean }
interface PollRequest { readonly sessionId: string; readonly busy: boolean; readonly receipt?: Receipt; readonly signal: AbortSignal }
interface PollReply { readonly enabled: boolean; readonly notification?: { readonly id: string; readonly text: string } }

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export class ServerNotificationClient {
  private readonly endpoint: string;
  private readonly fetcher: typeof fetch;
  constructor(options: { readonly baseUrl?: string; readonly fetch?: typeof fetch } = {}) {
    this.endpoint = `${(options.baseUrl ?? "/api").replace(/\/+$/, "")}/assistant/notifications/poll`;
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  async poll(request: PollRequest): Promise<PollReply> {
    const response = await this.fetcher(this.endpoint, {
      method: "POST", headers: { "content-type": "application/json" }, signal: request.signal,
      body: JSON.stringify({ sessionId: request.sessionId, busy: request.busy, ...(request.receipt ? { receipt: request.receipt } : {}) }),
    });
    if (!response.ok) throw new Error(`Household notifications unavailable (HTTP ${response.status}).`);
    const reply: unknown = await response.json();
    if (!isRecord(reply) || typeof reply.enabled !== "boolean") throw new Error("Invalid notification response.");
    if (reply.notification === undefined) return { enabled: reply.enabled };
    const notification = reply.notification;
    if (!reply.enabled || !isRecord(notification) || typeof notification.id !== "string" ||
        !/^[a-zA-Z0-9][a-zA-Z0-9:_.-]{0,127}$/.test(notification.id) || typeof notification.text !== "string" ||
        !notification.text.trim() || notification.text.length > 12_000) throw new Error("Invalid household notification.");
    return { enabled: true, notification: { id: notification.id, text: notification.text } };
  }
}

export interface HouseholdNotificationPollerOptions {
  readonly client: Pick<ServerNotificationClient, "poll">;
  readonly sessionId: string;
  readonly busy: () => boolean;
  readonly deliver: (text: string) => Promise<boolean>;
  readonly onError: (error: unknown) => void;
}

/** Transport and presentation only: never starts a workflow or microphone window. */
export class HouseholdNotificationPoller {
  private readonly abort = new AbortController();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private started = false;
  private polling = false;
  private delivering = false;
  private enabled = true;
  private receipt: Receipt | undefined;

  constructor(private readonly options: HouseholdNotificationPollerOptions) {}

  start(): void {
    if (this.started || this.abort.signal.aborted) return;
    this.started = true;
    const run = async () => {
      try { await this.pollOnce(); }
      catch (error) { if (!this.abort.signal.aborted) this.options.onError(error); }
      if (!this.abort.signal.aborted && this.enabled) this.timer = setTimeout(() => { void run(); }, 1_000);
    };
    void run();
  }

  async pollOnce(): Promise<void> {
    if (this.polling || !this.enabled || this.abort.signal.aborted) return;
    this.polling = true;
    const receipt = this.receipt;
    try {
      const reply = await this.options.client.poll({
        sessionId: this.options.sessionId, busy: this.options.busy() || this.delivering,
        signal: this.abort.signal, ...(receipt ? { receipt } : {}),
      });
      if (this.receipt === receipt) this.receipt = undefined;
      this.enabled = reply.enabled;
      const notification = reply.notification;
      if (!notification || this.abort.signal.aborted) return;
      if (this.options.busy() || this.delivering) {
        this.receipt = { id: notification.id, delivered: false };
        return;
      }
      this.delivering = true;
      void this.options.deliver(notification.text).then((delivered) => {
        this.receipt = { id: notification.id, delivered };
      }).catch((error: unknown) => {
        this.receipt = { id: notification.id, delivered: false };
        this.options.onError(error);
      }).finally(() => { this.delivering = false; });
    } finally { this.polling = false; }
  }

  dispose(): void {
    this.abort.abort();
    clearTimeout(this.timer);
  }
}
