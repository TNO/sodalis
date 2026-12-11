import { describe, expect, it, vi } from "vitest";
import { HouseholdNotificationPoller, ServerNotificationClient } from "./HouseholdNotifications.js";

describe("household notification presentation", () => {
  it("drops a handoff if input becomes busy during the request and acknowledges it without starting speech", async () => {
    let busy = false;
    const fetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      busy = true;
      return Response.json({ enabled: true, notification: { id: "receipt-1", text: "The fridge is open." } });
    });
    const deliver = vi.fn(async () => true);
    const poller = new HouseholdNotificationPoller({
      client: new ServerNotificationClient({ fetch }), sessionId: "avatar", busy: () => busy, deliver, onError: () => {},
    });
    await poller.pollOnce();
    expect(deliver).not.toHaveBeenCalled();
    fetch.mockResolvedValueOnce(Response.json({ enabled: true }));
    await poller.pollOnce();
    expect(JSON.parse(String(fetch.mock.calls[1]![1]?.body))).toMatchObject({
      busy: true, receipt: { id: "receipt-1", delivered: false },
    });
    poller.dispose();
  });

  it("keeps the channel busy and heartbeats throughout speech, then acknowledges completion", async () => {
    let finish!: (value: boolean) => void;
    const fetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => Response.json({ enabled: true }));
    fetch.mockResolvedValueOnce(Response.json({ enabled: true, notification: { id: "receipt-1", text: "The fridge is open." } }));
    const deliver = vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve; }));
    const poller = new HouseholdNotificationPoller({
      client: new ServerNotificationClient({ fetch }), sessionId: "avatar", busy: () => false, deliver, onError: () => {},
    });
    await poller.pollOnce();
    expect(deliver).toHaveBeenCalledWith("The fridge is open.");
    await poller.pollOnce();
    expect(JSON.parse(String(fetch.mock.calls[1]![1]?.body)).busy).toBe(true);
    finish(true);
    await vi.waitFor(() => expect(deliver).toHaveBeenCalledOnce());
    await poller.pollOnce();
    expect(JSON.parse(String(fetch.mock.calls[2]![1]?.body)).receipt).toEqual({ id: "receipt-1", delivered: true });
    poller.dispose();
  });
});
