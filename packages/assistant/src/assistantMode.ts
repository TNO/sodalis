export type AssistantMode = "turn" | "workflow";

function waitForRetry(delay: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, delay);
    function onAbort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** Discovers the selected server mode without exposing provider settings or credentials. */
export async function readAssistantMode(options: {
  readonly baseUrl?: string;
  readonly fetch?: typeof globalThis.fetch;
  readonly signal?: AbortSignal;
} = {}): Promise<AssistantMode> {
  const timeout = AbortSignal.timeout(5_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  const fetcher = options.fetch ?? globalThis.fetch;
  const url = `${(options.baseUrl ?? "/api").replace(/\/+$/, "")}/assistant/config`;
  let response: Response;
  let retry = 0;
  for (;;) {
    response = await fetcher(url, {
      cache: "no-store",
      signal,
    });
    if (response.status !== 502 || retry === 3) break;
    await waitForRetry(500 * 2 ** retry, signal);
    retry++;
  }
  if (!response.ok) throw new Error(`Assistant configuration returned HTTP ${response.status}.`);
  const value: unknown = await response.json();
  if (
    typeof value !== "object" || value === null ||
    !("mode" in value) || (value.mode !== "turn" && value.mode !== "workflow")
  ) {
    throw new Error("Assistant server returned an invalid mode.");
  }
  return value.mode;
}
