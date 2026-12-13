import { describe, expect, it, vi } from "vitest";
import { createAssistantActionRuntime, type AssistantActionRuntime, type ConversationAudioOutput, type ConversationMessage } from "./index.js";
import type {
  CompanionSteerResult,
  CompanionWorkflowClient,
  CompanionWorkflowEvent,
  CompanionWorkflowStartRequest,
} from "./ServerWorkflowClient.js";
import { WorkflowConversationOrchestrator } from "./WorkflowConversation.js";

/** A workflow stream whose events the test pushes. */
class FakeWorkflow {
  readonly events: CompanionWorkflowEvent[] = [];
  private wake: (() => void) | undefined;
  private sequence = 0;
  ended = false;

  constructor(readonly request: CompanionWorkflowStartRequest) {
    this.push({ type: "started", workflowId: request.workflowId, sequence: 0 });
  }

  answer(text: string, inputId = this.request.inputId) {
    this.push({ type: "answer", workflowId: this.request.workflowId, sequence: ++this.sequence, inputId, text });
  }

  cancelled() {
    this.push({ type: "cancelled", workflowId: this.request.workflowId, sequence: ++this.sequence });
  }

  sideResult(text: string) {
    this.push({ type: "side_result", workflowId: this.request.workflowId, sequence: ++this.sequence,
      sessionId: "side-1", inputId: this.request.inputId, outcome: "answer", text });
  }

  sideStarted() {
    this.push({ type: "session", workflowId: this.request.workflowId, sequence: ++this.sequence, sessionId: "side-1", state: "running" });
  }

  close() {
    this.ended = true;
    this.wake?.();
  }

  action(id: string, arguments_: Record<string, unknown>, sessionId = this.request.sessionId) {
    this.push({ type: "action", workflowId: this.request.workflowId, sequence: ++this.sequence,
      sessionId, requestId: `request-${this.sequence}`, invocation: { id, arguments: arguments_ } });
  }

  cancelAction(requestId: string) {
    this.push({ type: "action_cancelled", workflowId: this.request.workflowId, sequence: ++this.sequence, requestId });
  }

  private push(event: CompanionWorkflowEvent) {
    this.events.push(event);
    this.wake?.();
  }

  async *stream(): AsyncIterable<CompanionWorkflowEvent> {
    let index = 0;
    while (true) {
      while (index < this.events.length) {
        const event = this.events[index++]!;
        yield event;
        if (event.type === "answer" || event.type === "failed" || event.type === "cancelled") return;
      }
      if (this.ended) return;
      if (this.request.signal.aborted) throw this.request.signal.reason;
      await new Promise<void>((resolve) => {
        this.wake = resolve;
        this.request.signal.addEventListener("abort", () => resolve(), { once: true });
      });
    }
  }
}

function setup(steerResults: CompanionSteerResult[] = [], actionRuntime?: AssistantActionRuntime) {
  const workflows: FakeWorkflow[] = [];
  const steer = vi.fn(async (_request: { workflowId: string; inputId: string; text: string }) => steerResults.shift() ?? "accepted");
  const client: CompanionWorkflowClient = {
    start: (request) => {
      const workflow = new FakeWorkflow(request);
      workflows.push(workflow);
      return workflow.stream();
    },
    steer,
    cancel: vi.fn(async () => {}),
    resume: vi.fn(async () => {}),
    cancelSide: vi.fn(async () => {}),
    actionResult: vi.fn(async () => "accepted" as const),
  };
  const spoken: string[] = [];
  const audioOutput: ConversationAudioOutput = {
    speak: vi.fn(async (request) => {
      spoken.push(request.text);
    }),
    stopPlayback: vi.fn(),
    cancelTts: vi.fn(),
  };
  let id = 0;
  const conversation = new WorkflowConversationOrchestrator({
    client,
    audioOutput,
    actionRuntime,
    createSessionId: () => "session-1",
    createId: (prefix) => `${prefix}-${++id}`,
  });
  return { conversation, client, steer, workflows, spoken, audioOutput };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function contents(messages: readonly ConversationMessage[]) {
  return messages.map((message) => `${message.role}:${message.content}`);
}

describe("workflow conversation", () => {
  it("prepares after readiness, replenishes after a workflow and cancels on disposal", async () => {
    const h = setup();
    const prepare = vi.fn(async () => "preparing" as const);
    const cancelPreparation = vi.fn(async () => {});
    h.client.prepare = prepare;
    h.client.cancelPreparation = cancelPreparation;
    h.conversation.prepare();
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledTimes(1));
    expect(prepare).toHaveBeenCalledWith("session-1", []);
    await h.conversation.submitUserMessage("Hallo");
    h.workflows[0]!.answer("Hoi");
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledTimes(2));
    h.conversation.dispose();
    await vi.waitFor(() => expect(cancelPreparation).toHaveBeenCalledWith("session-1"));
  });

  it("keeps all details of a multi-step appointment in subsequent workflow requests", async () => {
    const { conversation, workflows } = setup();
    const turns = [
      ["Maak een afspraak voor bingo.", "Op welke dag?"],
      ["Volgende maandag.", "Hoe laat begint het?"],
      ["Om tien uur.", "Hoe lang duurt het?"],
      ["Een uur.", "Waar is het?"],
      ["In de bibliotheek.", "Met wie?"],
      ["Met Anne.", "Nog aantekeningen?"],
      ["Neem een pen mee.", "Ik zal de afspraak voorbereiden."],
    ];
    for (const [index, [question, answer]] of turns.entries()) {
      await conversation.submitUserMessage(question!);
      await vi.waitFor(() => expect(workflows).toHaveLength(index + 1));
      workflows[index]!.answer(answer!);
      await vi.waitFor(() => expect(conversation.state.assistantText).toBe(answer));
    }
    const last = contents(workflows.at(-1)!.request.messages);
    expect(last).toContain("user:Maak een afspraak voor bingo.");
    expect(last).toContain("user:Een uur.");
    expect(last).toContain("user:In de bibliotheek.");
    expect(last).toContain("user:Met Anne.");
  });

  it("reports an isolated session while it runs and clears it when it finishes", async () => {
    const { conversation, workflows } = setup();
    await conversation.submitUserMessage("Help met de post.");
    expect(conversation.state.sideSessionActive).toBeFalsy();
    workflows[0]!.sideStarted();
    await vi.waitFor(() => expect(conversation.state.sideSessionActive).toBe(true));
    workflows[0]!.sideResult("De gordijnen zijn gesloten.");
    await vi.waitFor(() => expect(conversation.state.sideSessionActive).toBe(false));
    conversation.cancelTurn(true);
  });

  it("clears the isolated-session indicator if the workflow stream ends unexpectedly", async () => {
    const { conversation, workflows } = setup();
    await conversation.submitUserMessage("Help met de post.");
    workflows[0]!.sideStarted();
    await vi.waitFor(() => expect(conversation.state.sideSessionActive).toBe(true));
    workflows[0]!.close();
    await vi.waitFor(() => expect(conversation.state.state).toBe("error"));
    expect(conversation.state.sideSessionActive).toBe(false);
  });

  it("uses the trusted runtime and never executes a consequential action before exact GUI confirmation", async () => {
    const execute = vi.fn(async () => "Sent the mock message.");
    const runtime = createAssistantActionRuntime([{
      id: "mail.send", description: "Send mock mail", risk: "external-effect", requiresConfirmation: true,
      inputSchema: { type: "object", properties: { to: { type: "string" }, body: { type: "string" } }, required: ["to", "body"] },
      confirmationPhrase: "confirm send", confirmationSummary: (args) => `Send ${args.body} to ${args.to}`,
      execute,
    }]);
    const { conversation, workflows, client } = setup([], runtime);
    await conversation.submitUserMessage("Send a message.");
    expect(workflows[0]!.request.availableActions?.map(({ id }) => id)).toEqual(["mail.send"]);
    workflows[0]!.action("mail.send", { to: "alice", body: "hello" });
    await vi.waitFor(() => expect(conversation.state.pendingConfirmation?.summary).toContain("hello"));
    expect(execute).not.toHaveBeenCalled();
    expect(client.actionResult).not.toHaveBeenCalled();
    await expect(conversation.confirmPendingAction("wrong-id")).rejects.toThrow();
    expect(execute).not.toHaveBeenCalled();
    await conversation.confirmPendingAction(conversation.state.pendingConfirmation!.id);
    expect(execute).toHaveBeenCalledExactlyOnceWith({ to: "alice", body: "hello" });
    expect(client.actionResult).toHaveBeenCalledWith(workflows[0]!.request.workflowId, "session-1", "request-1",
      { status: "completed", message: "Sent the mock message." });
    conversation.cancelTurn(true);
  });

  it("speaks a notification only while idle without opening listening or learning a synthetic user message", async () => {
    const { conversation, workflows, spoken } = setup();
    conversation.setListening(true);
    expect(await conversation.notifyHousehold("The fridge is open.")).toBe(false);
    expect(spoken).toEqual([]);
    conversation.setListening(false);
    expect(await conversation.notifyHousehold("The fridge is open.")).toBe(true);
    expect(spoken).toEqual(["The fridge is open."]);
    expect(conversation.state.state).toBe("idle");
    await conversation.submitUserMessage("Help with mail.");
    expect(contents(workflows[0]!.request.messages)).toEqual(["user:Help with mail."]);
    expect(await conversation.notifyHousehold("Walk reminder.")).toBe(false);
    conversation.cancelTurn(true);
  });

  it("acknowledges a side session only after its speech ends, without ending the foreground workflow", async () => {
    const { conversation, workflows, client, audioOutput } = setup();
    let finishSpeech!: () => void;
    vi.mocked(audioOutput.speak).mockImplementationOnce(() => new Promise<void>((resolve) => { finishSpeech = resolve; }));
    await conversation.submitUserMessage("Help with mail, then close the curtains.");
    workflows[0]!.sideResult("Curtain control is unavailable.");
    await vi.waitFor(() => expect(audioOutput.speak).toHaveBeenCalledOnce());
    expect(client.resume).not.toHaveBeenCalled();
    finishSpeech();
    await vi.waitFor(() => expect(client.resume).toHaveBeenCalledWith(workflows[0]!.request.workflowId, "side-1"));
    workflows[0]!.answer("Continuing mail.");
    await vi.waitFor(() => expect(audioOutput.speak).toHaveBeenCalledTimes(2));
  });

  it("starts a workflow, speaks the answer and carries history into the next workflow", async () => {
    const { conversation, workflows, spoken } = setup();
    await conversation.submitUserMessage("Hoe warm is het?");
    expect(conversation.state.state).toBe("thinking");
    workflows[0]!.answer("Het is 19 graden.");
    await vi.waitFor(() => expect(spoken).toEqual(["Het is 19 graden."]));
    await vi.waitFor(() => expect(conversation.state.state).toBe("idle"));

    await conversation.submitUserMessage("En buiten?");
    expect(contents(workflows[1]!.request.messages)).toEqual([
      "user:Hoe warm is het?",
      "assistant:Het is 19 graden.",
      "user:En buiten?",
    ]);
  });

  it("steers a running workflow instead of starting another", async () => {
    const { conversation, workflows, steer, spoken } = setup(["accepted"]);
    await conversation.submitUserMessage("Hoe warm is het in de slaapkamer?");
    await conversation.submitUserMessage("En in de keuken?");
    expect(workflows).toHaveLength(1);
    expect(steer).toHaveBeenCalledWith({ workflowId: workflows[0]!.request.workflowId, inputId: expect.any(String), text: "En in de keuken?" });
    workflows[0]!.answer("Slaapkamer 19, keuken 21 graden.", steer.mock.calls[0]![0].inputId);
    await vi.waitFor(() => expect(spoken).toEqual(["Slaapkamer 19, keuken 21 graden."]));
  });

  it("treats a duplicate steering acknowledgement as accepted", async () => {
    const { conversation, workflows } = setup(["duplicate"]);
    await conversation.submitUserMessage("Eerste vraag");
    await conversation.submitUserMessage("Tweede vraag");
    expect(workflows).toHaveLength(1);
  });

  it("starts exactly one new workflow when steering loses the race with settlement", async () => {
    let releaseSteer!: (result: CompanionSteerResult) => void;
    const { conversation, workflows, steer, spoken } = setup();
    steer.mockImplementationOnce(() => new Promise((resolve) => {
      releaseSteer = resolve;
    }));
    await conversation.submitUserMessage("Hoe warm is het?");
    const submitting = conversation.submitUserMessage("Nee, ik bedoel de keuken.");
    await flush();
    // The old answer is in transit while the newer message is being submitted.
    workflows[0]!.answer("Het is 19 graden.");
    await flush();
    releaseSteer("not_running");
    await submitting;

    expect(spoken).toEqual([]);
    expect(workflows).toHaveLength(2);
    expect(contents(workflows[1]!.request.messages)).toEqual([
      "user:Hoe warm is het?",
      "assistant:Het is 19 graden.",
      "user:Nee, ik bedoel de keuken.",
    ]);
    workflows[1]!.answer("De keuken is 21 graden.");
    await vi.waitFor(() => expect(spoken).toEqual(["De keuken is 21 graden."]));
  });

  it("speaks an answer that covers steering acknowledged after the answer arrived", async () => {
    let releaseSteer!: (result: CompanionSteerResult) => void;
    const { conversation, workflows, steer, spoken } = setup();
    steer.mockImplementationOnce(() => new Promise((resolve) => {
      releaseSteer = resolve;
    }));
    await conversation.submitUserMessage("Hoe warm is het?");
    const submitting = conversation.submitUserMessage("En in de keuken?");
    await flush();
    workflows[0]!.answer("Slaapkamer 19, keuken 21.", steer.mock.calls[0]![0].inputId);
    await flush();
    releaseSteer("accepted");
    await submitting;
    await vi.waitFor(() => expect(spoken).toEqual(["Slaapkamer 19, keuken 21."]));
    expect(workflows).toHaveLength(1);
  });

  it("stops speech on speech onset without cancelling, and holds an answer until the utterance resolves", async () => {
    const { conversation, client, workflows, spoken, audioOutput } = setup();
    await conversation.submitUserMessage("Hoe warm is het?");
    conversation.setInterrupted();
    conversation.setTranscribing();
    expect(audioOutput.stopPlayback).toHaveBeenCalled();
    expect(audioOutput.cancelTts).toHaveBeenCalled();
    expect(client.cancel).not.toHaveBeenCalled();

    workflows[0]!.answer("Het is 19 graden.");
    await flush();
    expect(spoken).toEqual([]);
    conversation.discardUtterance();
    await vi.waitFor(() => expect(spoken).toEqual(["Het is 19 graden."]));
  });

  it("cancels only on explicit cancel and ignores late output", async () => {
    const { conversation, client, workflows, spoken } = setup();
    await conversation.submitUserMessage("Hoe warm is het?");
    conversation.cancelTurn();
    expect(client.cancel).toHaveBeenCalledWith(workflows[0]!.request.workflowId);
    expect(workflows[0]!.request.signal.aborted).toBe(true);
    expect(conversation.state.state).toBe("interrupted");
    workflows[0]!.answer("Te laat.");
    await flush();
    expect(spoken).toEqual([]);

    await conversation.submitUserMessage("Nieuwe vraag");
    expect(workflows).toHaveLength(2);
  });

  it.each(["resolve", "reject"] as const)("ignores a late TTS %s and playback callback after newer speech starts", async (outcome) => {
    const { conversation, workflows, audioOutput, client } = setup();
    let finishOld!: () => void;
    let finishNew!: () => void;
    const speechIds: string[] = [];
    const signals: AbortSignal[] = [];
    audioOutput.speak = vi.fn((request, signal) => {
      speechIds.push(request.speechId);
      signals.push(signal);
      return new Promise<void>((resolve, reject) => {
        if (speechIds.length === 1) finishOld = () => outcome === "resolve"
          ? resolve() : reject(new Error("Late old synthesis failure."));
        else finishNew = resolve;
      });
    });
    try {
      await conversation.submitUserMessage("Eerste vraag");
      workflows[0]!.answer("Eerste antwoord.");
      await vi.waitFor(() => expect(speechIds).toHaveLength(1));
      conversation.notifyPlaybackState(speechIds[0]!, true);
      conversation.setTranscribing();
      expect(signals[0]!.aborted).toBe(true);
      expect(client.cancel).not.toHaveBeenCalled();
      await conversation.submitUserMessage("Tweede vraag");
      workflows[1]!.answer("Tweede antwoord.");
      await vi.waitFor(() => expect(speechIds).toHaveLength(2));
      conversation.notifyPlaybackState(speechIds[1]!, true);
      finishOld();
      await flush();
      conversation.notifyPlaybackState(speechIds[0]!, true);
      expect(conversation.state).toMatchObject({ state: "speaking", assistantText: "Tweede antwoord.", error: undefined });
      expect(signals[1]!.aborted).toBe(false);
      finishNew();
      await vi.waitFor(() => expect(conversation.state.state).toBe("idle"));
    } finally {
      finishOld?.();
      finishNew?.();
      conversation.dispose();
    }
  });

  it("refuses confirmation when no action is pending", async () => {
    const { conversation } = setup();
    await expect(conversation.confirmPendingAction()).rejects.toThrow(/No matching/);
    expect(() => conversation.cancelPendingAction()).toThrow(/No matching/);
  });

  it("requires the exact voice phrase and cancels stale approvals on unrelated speech", async () => {
    const execute = vi.fn(async () => "Sent.");
    const runtime = createAssistantActionRuntime([{
      id: "mail.send", description: "Send", risk: "external-effect", requiresConfirmation: true,
      inputSchema: { type: "object", properties: { body: { type: "string" } }, required: ["body"] },
      confirmationPhrase: "confirm send", confirmationSummary: ({ body }) => `Send ${body}`, execute,
    }]);
    const { conversation, workflows, client } = setup([], runtime);
    await conversation.submitUserMessage("Send.");
    workflows[0]!.action("mail.send", { body: "first" });
    await vi.waitFor(() => expect(conversation.state.pendingConfirmation).toBeDefined());
    await conversation.submitUserMessage("yes");
    expect(execute).not.toHaveBeenCalled();
    expect(runtime.getPendingConfirmation()).toBeUndefined();
    expect(client.actionResult).toHaveBeenCalledWith(expect.any(String), "session-1", "request-1",
      { status: "cancelled", message: "Action cancelled." });
    workflows[0]!.action("mail.send", { body: "second" });
    await vi.waitFor(() => expect(conversation.state.pendingConfirmation?.summary).toContain("second"));
    await conversation.submitUserMessage("confirm send");
    expect(execute).toHaveBeenCalledExactlyOnceWith({ body: "second" });
    conversation.cancelTurn(true);
  });

  it("explains appointment confirmation in Dutch and accepts the stated phrase", async () => {
    const execute = vi.fn(async () => "Afspraak opgeslagen.");
    const runtime = createAssistantActionRuntime([{
      id: "calendar.create", description: "Create", risk: "external-effect", requiresConfirmation: true,
      inputSchema: { type: "object", properties: { title: { type: "string" } }, required: ["title"] },
      confirmationPhrase: "bevestig afspraak", confirmationSummary: ({ title }) => `Afspraak toevoegen: ${title}`, execute,
    }]);
    const { conversation, workflows, spoken } = setup([], runtime);
    await conversation.submitUserMessage("Maak een afspraak.");
    workflows[0]!.action("calendar.create", { title: "Bingo" });
    await vi.waitFor(() => expect(spoken).toHaveLength(1));
    expect(spoken[0]).toContain("Zeg");
    expect(spoken[0]).toContain("bevestig afspraak");
    expect(spoken[0]).not.toContain("To approve");
    await conversation.submitUserMessage("Bevestig afspraak.");
    expect(execute).toHaveBeenCalledExactlyOnceWith({ title: "Bingo" });
    conversation.cancelTurn(true);
  });

  it("cancels a proposed appointment when the resident says annuleer", async () => {
    const execute = vi.fn(async () => "Afspraak opgeslagen.");
    const runtime = createAssistantActionRuntime([{
      id: "calendar.create", description: "Create", risk: "external-effect", requiresConfirmation: true,
      inputSchema: { type: "object", properties: {} },
      confirmationPhrase: "bevestig afspraak", confirmationSummary: () => "Afspraak toevoegen: Bingo", execute,
    }]);
    const { conversation, workflows, client } = setup([], runtime);
    await conversation.submitUserMessage("Maak een afspraak.");
    workflows[0]!.action("calendar.create", {});
    await vi.waitFor(() => expect(conversation.state.pendingConfirmation).toBeDefined());
    await conversation.submitUserMessage("Annuleer.");
    expect(execute).not.toHaveBeenCalled();
    expect(client.actionResult).toHaveBeenCalledWith(expect.any(String), "session-1", "request-1",
      expect.objectContaining({ status: "cancelled" }));
    expect(client.steer).not.toHaveBeenCalled();
    conversation.cancelTurn(true);
  });

  it("revokes a pending confirmation on server cancellation and refuses unsupported actions", async () => {
    const execute = vi.fn(async () => "Sent.");
    const runtime = createAssistantActionRuntime([{
      id: "mail.send", description: "Send", risk: "external-effect", requiresConfirmation: true,
      inputSchema: { type: "object", properties: {} },
      confirmationPhrase: "confirm send", confirmationSummary: () => "Send mail?", execute,
    }]);
    const { conversation, workflows, client } = setup([], runtime);
    await conversation.submitUserMessage("Send.");
    workflows[0]!.action("mail.send", {});
    await vi.waitFor(() => expect(conversation.state.pendingConfirmation).toBeDefined());
    const id = conversation.state.pendingConfirmation!.id;
    workflows[0]!.cancelAction("request-1");
    await vi.waitFor(() => expect(conversation.state.pendingConfirmation).toBeUndefined());
    await expect(conversation.confirmPendingAction(id)).rejects.toThrow();
    expect(execute).not.toHaveBeenCalled();
    workflows[0]!.action("desktop.arbitrary-code", {});
    await vi.waitFor(() => expect(client.actionResult).toHaveBeenCalledWith(expect.any(String), "session-1", "request-3",
      expect.objectContaining({ status: "failed" })));
    conversation.cancelTurn(true);
  });

  it("binds a side-session confirmation to its owner and revokes it on side cancellation", async () => {
    const execute = vi.fn(async () => "Sent.");
    const runtime = createAssistantActionRuntime([{
      id: "mail.send", description: "Send", risk: "external-effect", requiresConfirmation: true,
      inputSchema: { type: "object", properties: {} },
      confirmationPhrase: "confirm send", confirmationSummary: () => "Send mail?", execute,
    }]);
    const { conversation, workflows, client } = setup([], runtime);
    await conversation.submitUserMessage("Do a side task.");
    workflows[0]!.sideStarted();
    workflows[0]!.action("mail.send", {}, "side-1");
    await vi.waitFor(() => expect(conversation.state.pendingConfirmation).toBeDefined());
    const confirmationId = conversation.state.pendingConfirmation!.id;
    conversation.cancelTurn();
    expect(client.cancelSide).toHaveBeenCalledWith(workflows[0]!.request.workflowId, "side-1");
    await expect(conversation.confirmPendingAction(confirmationId)).rejects.toThrow();
    expect(execute).not.toHaveBeenCalled();
    conversation.cancelTurn(true);
  });

  it("does not execute an action while a newer utterance is being transcribed", async () => {
    const execute = vi.fn(async () => "Opened.");
    const runtime = createAssistantActionRuntime([{
      id: "desktop.open-app", description: "Open", risk: "navigate", requiresConfirmation: false,
      inputSchema: { type: "object", properties: {} }, execute,
    }]);
    const { conversation, workflows, client } = setup([], runtime);
    await conversation.submitUserMessage("Open the app.");
    conversation.setTranscribing();
    workflows[0]!.action("desktop.open-app", {});
    await vi.waitFor(() => expect(client.actionResult).toHaveBeenCalledWith(expect.any(String), "session-1", "request-1",
      expect.objectContaining({ status: "cancelled" })));
    expect(execute).not.toHaveBeenCalled();
    conversation.cancelTurn(true);
  });

  it("does not resend or report an action result after cancellation while execution is in flight", async () => {
    let finish!: (value: string) => void;
    const execute = vi.fn(() => new Promise<string>((resolve) => { finish = resolve; }));
    const runtime = createAssistantActionRuntime([{
      id: "mail.read-message", description: "Read", risk: "read", requiresConfirmation: false,
      inputSchema: { type: "object", properties: {} }, execute,
    }]);
    const { conversation, workflows, client } = setup([], runtime);
    await conversation.submitUserMessage("Read mail.");
    workflows[0]!.action("mail.read-message", {});
    await vi.waitFor(() => expect(execute).toHaveBeenCalledOnce());
    workflows[0]!.cancelAction("request-1");
    await flush();
    workflows[0]!.action("mail.read-message", {});
    await vi.waitFor(() => expect(client.actionResult).toHaveBeenCalledWith(expect.any(String), "session-1", "request-3",
      expect.objectContaining({ status: "uncertain" })));
    finish("Read completed.");
    await flush();
    expect(client.actionResult).not.toHaveBeenCalledWith(expect.any(String), "session-1", "request-1", expect.anything());
    expect(execute).toHaveBeenCalledOnce();
    conversation.cancelTurn(true);
  });
});
