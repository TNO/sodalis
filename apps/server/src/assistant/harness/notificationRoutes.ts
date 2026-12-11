import type { Hono } from "hono";
import { ID_PATTERN, isRecord } from "../requestBody.js";
import { readJsonObject } from "./routes.js";
import type { ReactiveHouseholdRuntime } from "./reactiveRuntime.js";

export function registerNotificationRoutes(app: Hono, notifications?: Pick<ReactiveHouseholdRuntime, "poll">): void {
  app.post("/api/assistant/notifications/poll", async (context) => {
    const body = await readJsonObject(context);
    if (body instanceof Response) return body;
    if (typeof body.sessionId !== "string" || !ID_PATTERN.test(body.sessionId) || typeof body.busy !== "boolean" ||
        (body.receipt !== undefined && (!isRecord(body.receipt) || typeof body.receipt.id !== "string" ||
          !ID_PATTERN.test(body.receipt.id) || typeof body.receipt.delivered !== "boolean"))) {
      return context.json({ error: "Invalid avatar notification poll." }, 400);
    }
    context.header("cache-control", "no-store");
    if (!notifications) return context.json({ enabled: false });
    const receipt = isRecord(body.receipt) ? { id: String(body.receipt.id), delivered: body.receipt.delivered === true } : undefined;
    try {
      const notification = await notifications.poll(body.sessionId, body.busy, receipt);
      return context.json({ enabled: true, ...(notification ? { notification } : {}) });
    } catch (error) {
      console.error("Household notification delivery unavailable:", error);
      return context.json({ error: "Household notification delivery unavailable." }, 503);
    }
  });
}
