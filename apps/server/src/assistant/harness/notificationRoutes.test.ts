import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { registerNotificationRoutes } from "./notificationRoutes.js";

const request = (body: unknown) => new Request("http://local/api/assistant/notifications/poll", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

describe("notification poll transport", () => {
  it("reports disabled delivery explicitly and validates channel state and receipt ownership inputs", async () => {
    const app = new Hono();
    registerNotificationRoutes(app);
    expect(await (await app.fetch(request({ sessionId: "avatar", busy: false }))).json()).toEqual({ enabled: false });
    for (const body of [{ busy: false }, { sessionId: "avatar", busy: "false" },
      { sessionId: "avatar", busy: false, receipt: { id: "receipt", delivered: "yes" } }]) {
      expect((await app.fetch(request(body))).status).toBe(400);
    }
  });

  it("forwards valid busy/receipt state, returns no-store handoffs, and exposes adapter failure instead of success", async () => {
    const app = new Hono();
    const poll = vi.fn(async (_id: string, _busy: boolean, _receipt?: { id: string; delivered: boolean }) => ({ id: "receipt", text: "The fridge is open." }));
    registerNotificationRoutes(app, { poll });
    const receipt = { id: "previous", delivered: false };
    const response = await app.fetch(request({ sessionId: "avatar", busy: false, receipt }));
    expect(poll).toHaveBeenCalledWith("avatar", false, receipt);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ enabled: true, notification: { id: "receipt" } });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      poll.mockRejectedValueOnce(new Error("source offline"));
      expect((await app.fetch(request({ sessionId: "avatar", busy: false }))).status).toBe(503);
      expect(error).toHaveBeenCalled();
    } finally { error.mockRestore(); }
  });
});
