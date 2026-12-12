import { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall, InMemoryCredentialStore, type FauxResponseStep } from "@earendil-works/pi-ai";
import { defineTool, ModelRuntime } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { describe, expect, it, vi } from "vitest";
import { Memory, MemoryService, MockEmbedder } from "@sodalis/memory";
import { ScriptedExtractor, ScriptedGate, ScriptedReconciler } from "@sodalis/memory/testing";
import type { AssistantActionInvocation } from "@sodalis/assistant";
import { createCompanionSession } from "./companionSession.js";
import { PreparedSession } from "./preparedSession.js";
import type { CompanionModel } from "./companionModel.js";
import type { CompanionSessionInput } from "./workflow.js";

async function setup(responses: FauxResponseStep[], memory?: MemoryService) {
  const faux = fauxProvider();
  const modelRuntime = await ModelRuntime.create({
    credentials: new InMemoryCredentialStore(), modelsPath: null, refreshOnCreate: false, allowModelNetwork: false,
  });
  modelRuntime.registerNativeProvider(faux.provider);
  faux.setResponses(responses);
  const model: CompanionModel = { modelRuntime, model: faux.getModel(), thinkingLevel: "off" };
  const execute = vi.fn(async () => ({ content: [{ type: "text" as const, text: "done" }], details: {} }));
  const tool = defineTool({ name: "test_action", label: "Test", description: "Test action",
    parameters: Type.Object({}), execute });
  const refresh = vi.fn(async () => "Current household context");
  const create = vi.fn((input: CompanionSessionInput, isPreparing: () => boolean) => createCompanionSession({
    model, history: input.history, tools: [tool], appendSystemPrompt: ["Static household context"],
    refreshContext: refresh, isPreparing,
    ...(input.memory ? { memory: input.memory } : {}),
    ...(input.desktopActions ? { desktopActions: input.desktopActions } : {}),
    ...(input.observeModelRequest ? { observeModelRequest: input.observeModelRequest } : {}),
  }));
  const prepared = new PreparedSession(model, memory ? () => memory : undefined, create);
  const input: CompanionSessionInput = {
    sessionId: "resident", history: [{ role: "user", content: "Earlier question" },
      { role: "assistant", content: "Earlier answer" }], question: "Current question",
    notificationOnly: false, budget: { onUnproductive: vi.fn() }, ...(memory ? { memory } : {}),
  };
  return { prepared, input, create, execute, refresh, faux };
}

describe("prepared companion session", () => {
  it("keeps a tool-free waiting turn in the Pi session and refreshes context before claiming it", async () => {
    const requests: string[] = [];
    const h = await setup([
      (context) => { requests.push(JSON.stringify(context)); return fauxAssistantMessage(fauxText("READY")); },
      (context) => { requests.push(JSON.stringify(context)); return fauxAssistantMessage(fauxText("Answer")); },
    ]);
    expect(h.prepared.prepare("resident", [])).toBe(true);
    await vi.waitFor(() => expect(h.faux.state.callCount).toBe(1));
    await new Promise((resolve) => setTimeout(resolve, 10));
    const session = await h.prepared.claim(h.input);
    expect(session).toBeDefined();
    expect(h.create).toHaveBeenCalledOnce();
    expect(h.refresh).toHaveBeenCalledOnce();
    expect(h.execute).not.toHaveBeenCalled();
    const history = session!.state.messages.filter((message) => message.role === "user");
    expect(history.map((message) => typeof message.content === "string" ? message.content :
      message.content.map((part) => part.type === "text" ? part.text : "").join(""))).toEqual([
      expect.stringMatching(/nothing to do yet.*wait for the next user question/i), "Earlier question",
    ]);
    await session!.prompt("Current question", { expandPromptTemplates: false });
    expect(h.faux.state.callCount).toBe(2);
    expect(requests[0]).toContain("Static household context");
    expect(requests[1]).toContain("Current household context");
    expect(requests[1]).not.toContain("Static household context");
    session!.dispose();
  });

  it("never executes a tool requested during preparation", async () => {
    const h = await setup([fauxAssistantMessage(fauxToolCall("test_action", {}))]);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      h.prepared.prepare("resident", []);
      await vi.waitFor(() => expect(h.faux.state.callCount).toBe(1));
      await vi.waitFor(() => expect(error).toHaveBeenCalled());
      expect(h.execute).not.toHaveBeenCalled();
      expect(await h.prepared.claim(h.input)).toBeUndefined();
    } finally { h.prepared.cancel("resident"); error.mockRestore(); }
  });

  it("does not retrieve memory until the resident asks a question", async () => {
    const memory = await Memory.open({ path: ":memory:", embedder: new MockEmbedder() });
    memory.store.recordConsent("memory", true, "test");
    const service = new MemoryService({
      memory, gate: new ScriptedGate(() => ({ worthy: 0 })),
      extractor: new ScriptedExtractor(() => []), reconciler: new ScriptedReconciler(() => ({ action: "ADD" })),
    });
    const retrieve = vi.spyOn(service, "retrieve");
    try {
      const h = await setup([fauxAssistantMessage(fauxText("READY")), fauxAssistantMessage(fauxText("Answer"))], service);
      h.prepared.prepare("resident", []);
      await vi.waitFor(() => expect(h.faux.state.callCount).toBe(1));
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(retrieve).not.toHaveBeenCalled();
      const session = await h.prepared.claim(h.input);
      expect(session).toBeDefined();
      await session!.prompt("Current question", { expandPromptTemplates: false });
      expect(retrieve).toHaveBeenCalledOnce();
      expect(retrieve).toHaveBeenCalledWith("Current question");
      session!.dispose();
    } finally { await service.stop(); memory.close(); }
  });

  it("discards a reservation belonging to another session", async () => {
    const h = await setup([fauxAssistantMessage(fauxText("READY"))]);
    h.prepared.prepare("resident", []);
    await vi.waitFor(() => expect(h.faux.state.callCount).toBe(1));
    expect(await h.prepared.claim({ ...h.input, sessionId: "other" })).toBeUndefined();
    expect(h.refresh).not.toHaveBeenCalled();
    h.prepared.cancel("resident");
  });

  it("discards a reservation when the offered desktop actions change", async () => {
    const h = await setup([fauxAssistantMessage(fauxText("READY"))]);
    h.prepared.prepare("resident", []);
    await vi.waitFor(() => expect(h.faux.state.callCount).toBe(1));
    const desktopActions: NonNullable<CompanionSessionInput["desktopActions"]> = {
      availableActions: [{ id: "mail.read", description: "Read mail", risk: "read", requiresConfirmation: false,
        inputSchema: { type: "object", properties: {} } }],
      request: vi.fn(async () => ({ status: "completed" as const, message: "done" })),
    };
    expect(await h.prepared.claim({ ...h.input, desktopActions })).toBeUndefined();
    expect(h.refresh).not.toHaveBeenCalled();
    h.prepared.cancel("resident");
  });

  it("binds a prepared desktop action to the claiming workflow, not the preparer", async () => {
    const h = await setup([
      fauxAssistantMessage(fauxText("READY")),
      fauxAssistantMessage(fauxToolCall("invoke_desktop_action", { id: "mail.read", arguments: {} })),
      fauxAssistantMessage(fauxText("Done")),
    ]);
    const request = vi.fn(async (_invocation: AssistantActionInvocation) => ({ status: "completed" as const, message: "done" }));
    const desktopActions: NonNullable<CompanionSessionInput["desktopActions"]> = {
      availableActions: [{ id: "mail.read", description: "Read mail", risk: "read", requiresConfirmation: false,
        inputSchema: { type: "object", properties: {} } }],
      request,
    };
    h.prepared.prepare("resident", desktopActions.availableActions);
    await vi.waitFor(() => expect(h.faux.state.callCount).toBe(1));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(request).not.toHaveBeenCalled();
    const session = await h.prepared.claim({ ...h.input, desktopActions });
    expect(session).toBeDefined();
    await session!.prompt("Read mail", { expandPromptTemplates: false });
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]![0]).toEqual({ id: "mail.read", arguments: {} });
    session!.dispose();
  });
});
