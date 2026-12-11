import { describe, expect, it, vi } from "vitest";
import { readAssistantMode } from "./assistantMode.js";

describe("assistant runtime mode", () => {
  it.each(["turn", "workflow"] as const)("reads %s from the configured server without caching", async (mode) => {
    const fetch = vi.fn(async () => Response.json({ mode }));
    expect(await readAssistantMode({ baseUrl: "https://sodalis.test/api/", fetch })).toBe(mode);
    expect(fetch).toHaveBeenCalledWith(
      "https://sodalis.test/api/assistant/config",
      expect.objectContaining({ cache: "no-store", signal: expect.any(AbortSignal) }),
    );
  });

  it.each([{}, null, { mode: "pi" }, { mode: "unknown" }])("rejects malformed configuration %j", async (value) => {
    await expect(readAssistantMode({ fetch: async () => Response.json(value) })).rejects.toThrow("invalid mode");
  });

  it("reports HTTP and network errors rather than falling back to turn mode", async () => {
    await expect(readAssistantMode({
      fetch: async () => new Response(null, { status: 404 }),
    })).rejects.toThrow("HTTP 404");
    await expect(readAssistantMode({
      fetch: async () => { throw new Error("offline"); },
    })).rejects.toThrow("offline");
  });

  it("recovers when the gateway briefly returns 502 during assistant startup", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockResolvedValueOnce(Response.json({ mode: "workflow" }));
    await expect(readAssistantMode({ fetch })).resolves.toBe("workflow");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("reports a persistent 502 after bounded retries", async () => {
    vi.useFakeTimers();
    try {
      const fetch = vi.fn(async () => new Response(null, { status: 502 }));
      const assertion = expect(readAssistantMode({ fetch })).rejects.toThrow("HTTP 502");
      await vi.runAllTimersAsync();
      await assertion;
      expect(fetch).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancels a pending retry", async () => {
    vi.useFakeTimers();
    try {
      const controller = new AbortController();
      const fetch = vi.fn(async () => new Response(null, { status: 502 }));
      const assertion = expect(readAssistantMode({ fetch, signal: controller.signal })).rejects.toThrow();
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
      controller.abort();
      await assertion;
      await vi.runAllTimersAsync();
      expect(fetch).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("propagates cancellation to discovery", async () => {
    const abort = new AbortController();
    const fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      abort.abort();
      init?.signal?.throwIfAborted();
      return Response.json({ mode: "turn" });
    });
    await expect(readAssistantMode({ fetch, signal: abort.signal })).rejects.toThrow();
    expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  });
});
