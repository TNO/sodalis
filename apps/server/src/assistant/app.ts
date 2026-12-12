import { Hono, type Context } from "hono";
import { formatRecallResult, isRecallReply, mayBeRecallReply, parseRecallCall, type MemoryService } from "@sodalis/memory";
import { registerWorkflowRoutes } from "./harness/routes.js";
import { registerNotificationRoutes } from "./harness/notificationRoutes.js";
import type { ReactiveHouseholdRuntime } from "./harness/reactiveRuntime.js";
import type { CompanionWorkflows } from "./harness/workflow.js";
import { registerMemoryRoutes } from "./memoryRoutes.js";
import { BodyLimitError, ID_PATTERN, isRecord, readAppContext, readAvailableActions, readBoundedBody, readMessages } from "./requestBody.js";
import type {
  LlmGenerationRequest,
  LlmTextGenerationProvider,
} from "./OpenAiCompatibleLlmProvider.js";

interface AssistantAppOptions {
  readonly provider?: LlmTextGenerationProvider;
  readonly maxConcurrentRequests?: number;
  /** Long-term memory; omit to switch memory off. */
  readonly memory?: MemoryService;
  /** Sources allowed to post observations to `/api/memory/observations`. */
  readonly observationSources?: readonly string[];
  /** Pi companion workflows; omit to leave the workflow routes off. */
  readonly workflows?: CompanionWorkflows;
  readonly notifications?: ReactiveHouseholdRuntime;
}

/**
 * Generates one reply. With memory, the model may first answer with a
 * `recall_memory` request; the start of the stream is held back until that is
 * ruled out, and a recall triggers a second generation with the excerpts.
 */
async function* generateReply(
  provider: LlmTextGenerationProvider,
  request: LlmGenerationRequest,
  memory: MemoryService | undefined,
): AsyncIterable<string> {
  if (!memory) {
    yield* provider.generate(request);
    return;
  }
  let buffer = "";
  let streaming = false;
  for await (const delta of provider.generate({ ...request, recallAvailable: true })) {
    if (streaming) {
      yield delta;
      continue;
    }
    buffer += delta;
    if (mayBeRecallReply(buffer)) continue;
    streaming = true;
    yield buffer;
  }
  if (streaming) return;
  if (!isRecallReply(buffer)) {
    if (buffer) yield buffer;
    return;
  }
  const call = parseRecallCall(buffer);
  const result = call?.query.trim()
    ? await memory.recall({ ...call, signal: request.signal })
    : { excerpts: [] };
  request.signal.throwIfAborted();
  yield* provider.generate({
    ...request,
    recallAvailable: false,
    recalledContext: { query: call?.query ?? "", excerpts: formatRecallResult(result) },
  });
}

/** The caption text of a JSON utterance, or the raw reply when it is not JSON. */
function utteranceText(reply: string): string {
  try {
    const payload: unknown = JSON.parse(reply);
    if (isRecord(payload) && typeof payload.text === "string") return payload.text;
  } catch {
    // Not a JSON utterance; keep the raw text.
  }
  return reply;
}

function errorResponse(
  context: Context,
  message: string,
  status: 400 | 413 | 415 | 503,
) {
  return context.json({ error: message }, status);
}

function forgetResponse(sessionId: string, turnId: string, message: string): Response {
  const reply = JSON.stringify({
    text: message,
    affect: { expression: "neutral", valence: 0, arousal: 0.1, intensity: 0.1 },
    interruptible: true,
  });
  return new Response(
    `data: ${JSON.stringify({ sessionId, turnId, sequence: 0, text: reply })}\n\n`,
    {
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-store",
        "x-sodalis-session-id": sessionId,
        "x-sodalis-turn-id": turnId,
      },
    },
  );
}

export function createAssistantApp(options: AssistantAppOptions = {}) {
  const maxConcurrentRequests = options.maxConcurrentRequests ?? 4;
  if (!Number.isInteger(maxConcurrentRequests) || maxConcurrentRequests < 1) {
    throw new RangeError("Assistant concurrency must be a positive integer.");
  }
  let activeRequests = 0;
  const app = new Hono();
  app.get("/api/assistant/config", (context) => {
    context.header("cache-control", "no-store");
    return context.json({ mode: options.workflows ? "workflow" : "turn" });
  });
  app.get("/healthz", (context) =>
    context.json({ status: "ok", service: "ai" }),
  );
  app.get("/readyz", (context) =>
    options.provider
      ? context.json({ status: "ready", service: "ai" })
      : errorResponse(context, "LLM is not configured.", 503),
  );

  if (options.workflows) {
    registerWorkflowRoutes(app, options.workflows);
    registerNotificationRoutes(app, options.notifications);
  }

  if (options.memory) {
    registerMemoryRoutes(app, {
      memory: options.memory,
      ...(options.observationSources ? { observationSources: options.observationSources } : {}),
    });
  }

  app.post("/api/assistant/turns", async (context) => {
    const provider = options.provider;
    if (!provider) return errorResponse(context, "LLM is not configured.", 503);
    if (
      (context.req.header("content-type") ?? "")
        .split(";")[0]
        .trim()
        .toLowerCase() !== "application/json"
    ) {
      return errorResponse(
        context,
        "Request content type must be application/json.",
        415,
      );
    }

    let rawBody: Uint8Array;
    try {
      rawBody = await readBoundedBody(context.req.raw);
    } catch (error) {
      if (error instanceof BodyLimitError) {
        return errorResponse(context, error.message, 413);
      }
      throw error;
    }
    let payload: unknown;
    try {
      payload = JSON.parse(new TextDecoder().decode(rawBody));
    } catch {
      return errorResponse(context, "Request body must be valid JSON.", 400);
    }
    if (!isRecord(payload)) {
      return errorResponse(context, "Assistant turn is required.", 400);
    }
    const sessionId = payload.sessionId;
    const turnId = payload.turnId;
    const messages = readMessages(payload.messages);
    const appContext = readAppContext(payload.appContext);
    const availableActions = readAvailableActions(payload.availableActions);
    const shortSentences = payload.shortSentences;
    if (
      typeof sessionId !== "string" ||
      !ID_PATTERN.test(sessionId) ||
      typeof turnId !== "string" ||
      !ID_PATTERN.test(turnId) ||
      !messages ||
      appContext === null ||
      availableActions === null ||
      (shortSentences !== undefined && typeof shortSentences !== "boolean")
    ) {
      return errorResponse(context, "Assistant turn is invalid.", 400);
    }
    if (activeRequests >= maxConcurrentRequests) {
      return errorResponse(context, "Assistant is at capacity.", 503);
    }

    const forgetOutcome = await options.memory?.forgetRequest(messages.at(-1)!.content, context.req.raw.signal);
    if (forgetOutcome) {
      const message = {
        deleted: "Ik heb één passende herinnering verwijderd.",
        not_found: "Ik heb geen passende herinnering gevonden en niets verwijderd.",
        ambiguous: "Welke herinnering bedoel je? Ik heb niets verwijderd.",
        inactive: "Het geheugen staat uit; ik heb niets gewijzigd.",
      }[forgetOutcome];
      return forgetResponse(sessionId, turnId, message);
    }

    const abortController = new AbortController();
    const requestSignal = context.req.raw.signal;
    const onRequestAbort = () =>
      abortController.abort(
        requestSignal.reason ??
          new DOMException("Assistant turn cancelled.", "AbortError"),
      );
    requestSignal.addEventListener("abort", onRequestAbort, { once: true });
    if (requestSignal.aborted) onRequestAbort();
    activeRequests += 1;
    const memory = options.memory;
    const body = new ReadableStream<Uint8Array>({
      async start(streamController) {
        const encoder = new TextEncoder();
        let sequence = 0;
        let reply = "";
        try {
          let memoryContext = "";
          if (memory?.active()) {
            const userText = messages.at(-1)!.content;
            const previous = messages.at(-2);
            try {
              memory.recordUserTurn({ sessionId, turnId, text: userText });
              memoryContext = (
                await memory.retrieve(
                  userText,
                  previous?.role === "assistant" ? utteranceText(previous.content) : undefined,
                  abortController.signal,
                )
              ).block;
            } catch (error) {
              abortController.signal.throwIfAborted();
              console.error(`Memory retrieval failed for "${sessionId}/${turnId}":`, error);
            }
          }
          for await (const text of generateReply(
            provider,
            {
              messages,
              ...(appContext ? { appContext } : {}),
              ...(availableActions ? { availableActions } : {}),
              ...(memoryContext ? { memoryContext } : {}),
              ...(typeof shortSentences === "boolean" ? { shortSentences } : {}),
              signal: abortController.signal,
            },
            memory?.active() ? memory : undefined,
          )) {
            abortController.signal.throwIfAborted();
            if (!text) continue;
            reply += text;
            streamController.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  sessionId,
                  turnId,
                  sequence: sequence++,
                  text,
                })}\n\n`,
              ),
            );
          }
          if (!abortController.signal.aborted) {
            streamController.close();
            if (memory && reply) {
              try {
                memory.recordAssistantTurn({ sessionId, turnId, text: utteranceText(reply) });
              } catch (error) {
                console.error(`Memory recording failed for "${sessionId}/${turnId}":`, error);
              }
            }
          }
        } catch (error) {
          if (!abortController.signal.aborted) {
            console.error(
              `Assistant generation failed for "${sessionId}/${turnId}":`,
              error,
            );
            streamController.error(error);
          }
        } finally {
          requestSignal.removeEventListener("abort", onRequestAbort);
          activeRequests -= 1;
          memory?.flush();
        }
      },
      cancel(reason) {
        abortController.abort(
          reason ??
            new DOMException("Assistant stream cancelled.", "AbortError"),
        );
      },
    });

    return new Response(body, {
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-store",
        "x-sodalis-session-id": sessionId,
        "x-sodalis-turn-id": turnId,
      },
    });
  });

  app.onError((error, context) => {
    console.error("Assistant API request failed:", error);
    return context.json({ error: "Assistant API request failed." }, 500);
  });
  return app;
}
