// @vitest-environment jsdom

import m from "mithril";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as speech from "@sodalis/speech";
import {
  ServerSpeechToTextProvider,
  type SpeechInputAudioCallbacks,
  type SpeechInputController,
  type SpeechInputControllerOptions,
} from "@sodalis/speech";
import {
  ConversationOrchestrator,
  createAssistantActionRuntime,
  readAssistantMode,
  WorkflowConversationOrchestrator,
  ServerWorkflowClient,
  ServerNotificationClient,
  type AppActionDefinition,
} from "@sodalis/assistant";
import type { AvatarBehaviorController } from "@sodalis/avatar";
import {
  createAvatarScene,
  type AvatarSceneHandle,
} from "@sodalis/avatar/internal/scene";
import { createAvatarPresentationController } from "./AvatarPresentationController.js";
import { DesktopAvatarOverlay } from "./DesktopAvatarOverlay.js";
import * as playback from "./SpeechPlaybackController.js";
import { AVATAR_CATALOGUE } from "./avatarCatalogue.js";

const humanEntry = AVATAR_CATALOGUE.find(
  (entry) => entry.asset.id === "sodalis-male-thuiszorg",
);
if (!humanEntry) throw new Error("The human test avatar is unavailable.");
const humanAsset = humanEntry.asset;

vi.mock("@sodalis/avatar/internal/scene", () => ({
  createAvatarScene: vi.fn(),
}));

vi.mock("@sodalis/assistant", async (importOriginal) => ({
  ...await importOriginal<typeof import("@sodalis/assistant")>(),
  readAssistantMode: vi.fn(async () => "turn"),
}));

function createSceneHandle(): AvatarSceneHandle {
  const controller: AvatarBehaviorController = {
    load: vi.fn(async () => undefined),
    unload: vi.fn(async () => undefined),
    setState: vi.fn(),
    setAffect: vi.fn(),
    lookAt: vi.fn(),
    resetGaze: vi.fn(),
    playGesture: vi.fn(async () => undefined),
    setViseme: vi.fn(),
    update: vi.fn(),
    dispose: vi.fn(),
    setReducedMotion: vi.fn(),
    startMockSpeech: vi.fn(),
    interrupt: vi.fn(),
  };
  return {
    controller,
    fps: undefined,
    setFraming: vi.fn(),
    setQuality: vi.fn(),
    dispose: vi.fn(),
  };
}

describe("DesktopAvatarOverlay", () => {
  let mountedHost: HTMLElement | undefined;
  beforeEach(() => {
    vi.mocked(readAssistantMode).mockResolvedValue("turn");
    vi.spyOn(ServerNotificationClient.prototype, "poll").mockResolvedValue({ enabled: false });
  });

  afterEach(() => {
    if (mountedHost) m.mount(mountedHost, null);
    mountedHost = undefined;
    vi.clearAllMocks();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it("uses the server-selected workflow without invoking turn actions", async () => {
    vi.mocked(readAssistantMode).mockResolvedValue("workflow");
    const workflow = vi.spyOn(WorkflowConversationOrchestrator.prototype, "submitUserMessage")
      .mockResolvedValue(undefined);
    const turn = vi.spyOn(ConversationOrchestrator.prototype, "submitUserMessage");
    const onSpeechInput = vi.fn();
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    m.mount(host, { view: () => m(DesktopAvatarOverlay, { onSpeechInput }) });
    await vi.waitFor(() => expect(onSpeechInput.mock.calls.at(-1)?.[0]).toBeDefined());
    expect(readAssistantMode).toHaveBeenCalledWith(expect.objectContaining({
      baseUrl: "/api", signal: expect.any(AbortSignal),
    }));
    host.querySelector<HTMLButtonElement>('[aria-label="Begin een gesprek met Sodalis"]')?.click();
    await vi.waitFor(() => expect(host.querySelector("#avatar-conversation-input")).not.toBeNull());
    const input = host.querySelector<HTMLInputElement>("#avatar-conversation-input")!;
    input.value = "Hoe warm is het?";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(workflow).toHaveBeenCalledWith("Hoe warm is het?"));
    expect(turn).not.toHaveBeenCalled();
    expect(ServerNotificationClient.prototype.poll).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: expect.any(String), signal: expect.any(AbortSignal),
    }));
  });

  it("prepares the workflow only after the avatar has finished loading", async () => {
    vi.mocked(readAssistantMode).mockResolvedValue("workflow");
    const scene = createSceneHandle();
    let finishLoading!: () => void;
    vi.mocked(scene.controller.load).mockImplementation(() => new Promise<void>((resolve) => { finishLoading = resolve; }));
    vi.mocked(createAvatarScene).mockReturnValue(scene);
    const prepare = vi.spyOn(WorkflowConversationOrchestrator.prototype, "prepare").mockImplementation(() => {});
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    m.mount(host, { view: () => m(DesktopAvatarOverlay, { asset: humanAsset }) });
    await vi.waitFor(() => expect(scene.controller.load).toHaveBeenCalledOnce());
    expect(prepare).not.toHaveBeenCalled();
    finishLoading();
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledOnce());
  });

  it("accepts household notifications when the non-3D avatar is ready", async () => {
    vi.mocked(readAssistantMode).mockResolvedValue("workflow");
    vi.mocked(ServerNotificationClient.prototype.poll).mockResolvedValue({ enabled: true });
    vi.spyOn(WorkflowConversationOrchestrator.prototype, "prepare").mockImplementation(() => {});
    vi.spyOn(WorkflowConversationOrchestrator.prototype, "pausePreparation").mockImplementation(() => {});
    const dots = AVATAR_CATALOGUE.find((entry) => entry.asset.id === "sodalis-dots")!.asset;
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    m.mount(host, { view: () => m(DesktopAvatarOverlay, { asset: dots }) });
    await vi.waitFor(() => expect(ServerNotificationClient.prototype.poll).toHaveBeenCalledWith(
      expect.objectContaining({ busy: false }),
    ), { timeout: 2_500 });
  });

  it("offers a workflow action's exact confirmation through the desktop UI", async () => {
    vi.mocked(readAssistantMode).mockResolvedValue("workflow");
    const sent = vi.fn(async () => "Sent mock mail.");
    const actionRuntime = createAssistantActionRuntime([{
      id: "mail.send", description: "Send", risk: "external-effect", requiresConfirmation: true,
      inputSchema: { type: "object", properties: { to: { type: "string" } }, required: ["to"] },
      confirmationPhrase: "confirm send", confirmationSummary: ({ to }) => `Send to ${to}?`, execute: sent,
    }]);
    vi.spyOn(ServerWorkflowClient.prototype, "start").mockImplementation(async function* (request) {
      yield { type: "started", workflowId: request.workflowId, sequence: 0 };
      yield { type: "action", workflowId: request.workflowId, sequence: 1, sessionId: request.sessionId,
        requestId: "action-1", invocation: { id: "mail.send", arguments: { to: "anne@example.test" } } };
      await new Promise<void>((resolve) => request.signal.addEventListener("abort", () => resolve(), { once: true }));
    });
    const receipt = vi.spyOn(ServerWorkflowClient.prototype, "actionResult").mockResolvedValue("accepted");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "TTS unavailable" }, { status: 503 })));
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    m.mount(host, { view: () => m(DesktopAvatarOverlay, { actionRuntime }) });
    await vi.waitFor(() => expect(host.querySelector('[aria-label="Begin een gesprek met Sodalis"]')).not.toBeNull());
    host.querySelector<HTMLButtonElement>('[aria-label="Begin een gesprek met Sodalis"]')!.click();
    await vi.waitFor(() => expect(host.querySelector("#avatar-conversation-input")).not.toBeNull());
    const input = host.querySelector<HTMLInputElement>("#avatar-conversation-input")!;
    input.value = "Send mail";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(host.textContent).toContain("Send to anne@example.test?"));
    expect(sent).not.toHaveBeenCalled();
    host.querySelector<HTMLButtonElement>(".avatar-conversation-confirmation-actions button")!.click();
    await vi.waitFor(() => expect(sent).toHaveBeenCalledWith({ to: "anne@example.test" }));
    await vi.waitFor(() => expect(receipt).toHaveBeenCalledWith(expect.any(String), expect.any(String), "action-1",
      { status: "completed", message: "Sent mock mail." }));
  });

  it("shows configuration failure without enabling a microphone or falling back to turn mode", async () => {
    vi.mocked(readAssistantMode).mockRejectedValue(new Error("offline"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const createInput = vi.spyOn(speech, "createSpeechInputController");
    const turn = vi.spyOn(ConversationOrchestrator.prototype, "submitUserMessage");
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    m.mount(host, { view: () => m(DesktopAvatarOverlay) });
    await vi.waitFor(() => expect(host.querySelector('[aria-label="Begin een gesprek met Sodalis"]')).not.toBeNull());
    host.querySelector<HTMLButtonElement>('[aria-label="Begin een gesprek met Sodalis"]')?.click();
    await vi.waitFor(() => expect(host.textContent).toContain("De assistent kon niet worden ingesteld: offline"));
    expect(host.querySelector<HTMLButtonElement>(".avatar-conversation-listening")?.disabled).toBe(true);
    expect(host.querySelector<HTMLInputElement>("#avatar-conversation-input")?.disabled).toBe(true);
    expect(createInput).not.toHaveBeenCalled();
    expect(turn).not.toHaveBeenCalled();
  });

  it("recovers automatically when the assistant becomes available after a configuration error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(readAssistantMode)
      .mockRejectedValueOnce(new Error("Assistant configuration returned HTTP 502."))
      .mockResolvedValueOnce("workflow");
    const onSpeechInput = vi.fn();
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    m.mount(host, { view: () => m(DesktopAvatarOverlay, { onSpeechInput }) });
    await vi.waitFor(() => expect(host.querySelector('[aria-label="Begin een gesprek met Sodalis"]')).not.toBeNull());
    host.querySelector<HTMLButtonElement>('[aria-label="Begin een gesprek met Sodalis"]')!.click();
    await vi.waitFor(() => expect(host.textContent).toContain("Opnieuw proberen volgt automatisch."));
    expect(host.querySelector<HTMLInputElement>("#avatar-conversation-input")?.disabled).toBe(true);

    await vi.waitFor(() => expect(readAssistantMode).toHaveBeenCalledTimes(2), { timeout: 7_000 });
    await vi.waitFor(() => expect(host.querySelector<HTMLInputElement>("#avatar-conversation-input")?.disabled).toBe(false));
    expect(onSpeechInput.mock.calls.at(-1)?.[0]).toBeDefined();
    expect(host.textContent).not.toContain("De assistent kon niet worden ingesteld");
  }, 8_000);

  it("does not retry configuration after the overlay is removed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const timer = vi.spyOn(globalThis, "setTimeout");
    const clear = vi.spyOn(globalThis, "clearTimeout");
    vi.mocked(readAssistantMode).mockRejectedValue(new Error("offline"));
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    m.mount(host, { view: () => m(DesktopAvatarOverlay) });
    await vi.waitFor(() => expect(timer.mock.calls.some(([, delay]) => delay === 5_000)).toBe(true));
    const retryIndex = timer.mock.calls.findIndex(([, delay]) => delay === 5_000);
    const retryTimer = timer.mock.results[retryIndex]?.value;
    m.mount(host, null);
    mountedHost = undefined;
    expect(clear).toHaveBeenCalledWith(retryTimer);
    expect(readAssistantMode).toHaveBeenCalledTimes(1);
  });

  it("keeps conversation input disabled until runtime discovery succeeds", async () => {
    let resolve!: (mode: "turn") => void;
    vi.mocked(readAssistantMode).mockImplementation(() => new Promise((done) => { resolve = done; }));
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    m.mount(host, { view: () => m(DesktopAvatarOverlay) });
    await vi.waitFor(() => expect(host.querySelector('[aria-label="Begin een gesprek met Sodalis"]')).not.toBeNull());
    host.querySelector<HTMLButtonElement>('[aria-label="Begin een gesprek met Sodalis"]')!.click();
    await vi.waitFor(() => expect(host.textContent).toContain("Verbinden met de assistent."));
    expect(host.querySelector<HTMLInputElement>("#avatar-conversation-input")?.disabled).toBe(true);
    resolve("turn");
    await vi.waitFor(() => expect(host.querySelector<HTMLInputElement>("#avatar-conversation-input")?.disabled).toBe(false));
    expect(host.querySelector<HTMLButtonElement>(".avatar-conversation-listening")?.disabled).toBe(false);
  });

  it("aborts pending configuration on unmount and never initializes late speech input", async () => {
    let resolve!: (mode: "turn") => void;
    vi.mocked(readAssistantMode).mockImplementation(() => new Promise((done) => { resolve = done; }));
    const createInput = vi.spyOn(speech, "createSpeechInputController");
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    m.mount(host, { view: () => m(DesktopAvatarOverlay) });
    const signal = vi.mocked(readAssistantMode).mock.calls.at(-1)?.[0]?.signal;
    m.mount(host, null);
    mountedHost = undefined;
    expect(signal?.aborted).toBe(true);
    resolve("turn");
    await Promise.resolve();
    expect(createInput).not.toHaveBeenCalled();
  });

  it("shows three dots by default without loading a 3D scene", async () => {
    const presentation = createAvatarPresentationController({
      storage: { getItem: () => null, setItem: vi.fn() },
    });
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    m.mount(host, { view: () => m(DesktopAvatarOverlay, { presentation }) });

    expect(host.querySelector(".avatar-dots")).not.toBeNull();
    expect(host.querySelector("canvas")).toBeNull();
    expect(createAvatarScene).not.toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(host.querySelector(".avatar-interaction-target")).not.toBeNull();
    });
    host.querySelector<HTMLButtonElement>(
      '[aria-label="Begin een gesprek met Sodalis"]',
    )?.click();
    await vi.waitFor(() => {
      expect(host.querySelector("#avatar-conversation-card")).not.toBeNull();
    });
  });

  it("keeps the avatar scene mounted while desktop applications open and close", async () => {
    const scene = createSceneHandle();
    vi.mocked(createAvatarScene).mockReturnValue(scene);
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    let activeApplication: string | undefined;
    const onScene = vi.fn();

    m.mount(host, {
      view: () =>
        m(".desktop-shell", [
          m("button", {
            onclick: () => {
              activeApplication = activeApplication ? undefined : "Mail";
            },
          }, activeApplication ? `Close ${activeApplication}` : "Open Mail"),
          m(DesktopAvatarOverlay, { asset: humanAsset, onScene }),
        ]),
    });

    await vi.waitFor(() => {
      expect(scene.controller.load).toHaveBeenCalledOnce();
    });
    const canvas = host.querySelector("canvas");
    expect(canvas).not.toBeNull();
    expect(host.querySelector('[aria-label="Desktopassistent"]')).not.toBeNull();
    expect(onScene).toHaveBeenCalledWith(scene);

    (host.querySelector("button") as HTMLButtonElement).click();
    await vi.waitFor(() => expect(host.textContent).toContain("Close Mail"));
    expect(host.querySelector("canvas")).toBe(canvas);
    expect(scene.controller.load).toHaveBeenCalledOnce();

    (host.querySelector("button") as HTMLButtonElement).click();
    await vi.waitFor(() => expect(host.textContent).toContain("Open Mail"));
    expect(host.querySelector("canvas")).toBe(canvas);
    expect(scene.controller.load).toHaveBeenCalledOnce();

    m.mount(host, null);
    mountedHost = undefined;
    expect(scene.dispose).toHaveBeenCalledOnce();
  });

  it.each([
    ["ja", false, 5],
    ["nee", true, 5],
    ["Hoe gaat het?", false, 20],
  ])("sends a recognized %s utterance, including short speech", async (text, release, frames) => {
    let audio: SpeechInputAudioCallbacks | undefined;
    let controller: SpeechInputController | undefined;
    const createInput = speech.createSpeechInputController;
    vi.spyOn(speech, "createSpeechInputController").mockImplementation((options) =>
      createInput({
        ...options,
        capture: {
          async start(callbacks) { audio = callbacks; },
          async stop() {},
          async beginSpeechSegment() {},
          async endSpeechSegment() {},
        },
      }),
    );
    vi.spyOn(ServerSpeechToTextProvider.prototype, "createSession")
      .mockImplementation(async ({ sessionId }) => {
        let finish!: () => void;
        const finished = new Promise<void>((resolve) => { finish = resolve; });
        return {
          id: sessionId,
          events: (async function* () {
            await finished;
            yield { type: "final" as const, sessionId, text };
          })(),
          writeAudio: async () => undefined,
          finish: async () => finish(),
        };
      });
    const submit = vi.spyOn(ConversationOrchestrator.prototype, "submitUserMessage")
      .mockResolvedValue(undefined);
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    m.mount(host, { view: () => m(DesktopAvatarOverlay, { onSpeechInput: (input) => { controller = input; } }) });
    await vi.waitFor(() => expect(controller).toBeDefined());
    await controller!.start();
    for (let index = 0; index < frames; index += 1) {
      audio!.onSamples(new Float32Array(16).fill(0.2), index * 20);
    }
    if (release) {
      await controller!.stop();
    } else {
      for (let index = frames; index < frames + 35; index += 1) {
        audio!.onSamples(new Float32Array(16), index * 20);
      }
    }
    await vi.waitFor(() => expect(submit).toHaveBeenCalledWith(text));
  });

  it("does not lose an earlier speech segment when another starts before transcription finishes", async () => {
    let callbacks: SpeechInputControllerOptions | undefined;
    vi.spyOn(speech, "createSpeechInputController").mockImplementation((options) => {
      callbacks = options;
      return { state: { status: "idle" }, start: vi.fn(async () => {}), stop: vi.fn(async () => {}),
        dispose: vi.fn(async () => {}), setActiveOutput: vi.fn() };
    });
    const releases: Array<() => void> = [];
    vi.spyOn(ServerSpeechToTextProvider.prototype, "createSession")
      .mockImplementation(async ({ sessionId }) => ({
        id: sessionId,
        events: (async function* () {
          await new Promise<void>((resolve) => releases.push(resolve));
          yield { type: "final" as const, sessionId, text: sessionId === "first" ? "Eerste deel" : "tweede deel" };
        })(),
        writeAudio: async () => undefined,
        finish: async () => undefined,
      }));
    const submit = vi.spyOn(ConversationOrchestrator.prototype, "submitUserMessage").mockResolvedValue(undefined);
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    m.mount(host, { view: () => m(DesktopAvatarOverlay) });
    await vi.waitFor(() => expect(callbacks?.onSpeechStart).toBeDefined());
    callbacks!.onSpeechStart!({ type: "speech-start", sessionId: "mic", segmentId: "first", timestampMs: 0 });
    await vi.waitFor(() => expect(releases).toHaveLength(1));
    callbacks!.onSpeechEnd!({ type: "speech-end", sessionId: "mic", segmentId: "first", timestampMs: 1000 });
    callbacks!.onSpeechStart!({ type: "speech-start", sessionId: "mic", segmentId: "second", timestampMs: 1200 });
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    releases[1]!();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(submit).not.toHaveBeenCalled();
    releases[0]!();
    await vi.waitFor(() => expect(submit).toHaveBeenCalledExactlyOnceWith("Eerste deel tweede deel"));
  });

  it("does not send an empty final transcript to the assistant", async () => {
    const scene = createSceneHandle();
    vi.mocked(createAvatarScene).mockReturnValue(scene);
    let callbacks: SpeechInputControllerOptions | undefined;
    const createInput = speech.createSpeechInputController;
    vi.spyOn(speech, "createSpeechInputController")
      .mockImplementation((options) => {
        callbacks = options;
        return createInput(options);
      });
    vi.spyOn(ServerSpeechToTextProvider.prototype, "createSession")
      .mockImplementation(async ({ sessionId }) => ({
        id: sessionId,
        events: (async function* () {
          yield { type: "final" as const, sessionId, text: "" };
        })(),
        writeAudio: async () => undefined,
        finish: async () => undefined,
      }));
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const submit = vi.spyOn(
      ConversationOrchestrator.prototype, "submitUserMessage",
    );
    const setListening = vi.spyOn(
      ConversationOrchestrator.prototype, "setListening",
    );
    const presentation = createAvatarPresentationController({
      storage: { getItem: () => null, setItem: vi.fn() },
    });
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    m.mount(host, { view: () => m(DesktopAvatarOverlay, { asset: humanAsset, presentation }) });
    await vi.waitFor(() => expect(callbacks?.onSpeechStart).toBeDefined());
    await vi.waitFor(() => expect(scene.controller.load).toHaveBeenCalledOnce());
    host.querySelector<HTMLButtonElement>(
      '[aria-label="Begin een gesprek met Sodalis"]',
    )?.click();
    await vi.waitFor(() => {
      expect(host.querySelector(
        '[role="region"][aria-labelledby="avatar-conversation-title"]',
      )).not.toBeNull();
    });
    submit.mockClear();
    setListening.mockClear();
    callbacks?.onSpeechStart?.({
      type: "speech-start",
      sessionId: "mic-1",
      segmentId: "segment-1",
      timestampMs: 0,
    });
    await vi.waitFor(() => expect(setListening).toHaveBeenCalledWith(true));
    expect(submit).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("cancels a discarded recognition without cancelling a newer utterance", async () => {
    vi.mocked(readAssistantMode).mockResolvedValue("workflow");
    let callbacks: SpeechInputControllerOptions | undefined;
    const createInput = speech.createSpeechInputController;
    vi.spyOn(speech, "createSpeechInputController").mockImplementation((options) => {
      callbacks = options;
      return createInput(options);
    });
    const signals: AbortSignal[] = [];
    vi.spyOn(ServerSpeechToTextProvider.prototype, "createSession")
      .mockImplementation(async ({ sessionId, signal }) => {
        if (!signal) throw new Error("Missing recognition signal.");
        signals.push(signal);
        return {
          id: sessionId,
          events: (async function* () {
            if (!signal.aborted) {
              await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
            }
          })(),
          writeAudio: async () => undefined,
          finish: async () => undefined,
        };
      });
    const discard = vi.spyOn(WorkflowConversationOrchestrator.prototype, "discardUtterance");
    const listen = vi.spyOn(WorkflowConversationOrchestrator.prototype, "setListening");
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    m.mount(host, { view: () => m(DesktopAvatarOverlay) });
    await vi.waitFor(() => expect(callbacks?.onSpeechDiscarded).toBeDefined());

    const event = { type: "speech-start" as const, sessionId: "mic", segmentId: "first", timestampMs: 0 };
    callbacks?.onSpeechStart?.(event);
    callbacks?.onSpeechStart?.({ ...event, segmentId: "second" });
    expect(signals[0]?.aborted).toBe(true);
    callbacks?.onSpeechDiscarded?.({ ...event, type: "speech-end", timestampMs: 100 });
    expect(signals[1]?.aborted).toBe(false);
    expect(discard).not.toHaveBeenCalled();
    callbacks?.onSpeechDiscarded?.({ ...event, type: "speech-end", segmentId: "second", timestampMs: 100 });
    expect(signals[1]?.aborted).toBe(true);
    expect(discard).toHaveBeenCalledOnce();
    expect(listen).toHaveBeenCalledWith(true);
  });

  it("keeps unavailable word alignment out of the conversation", async () => {
    let options: Parameters<typeof playback.createSpeechPlaybackController>[0] | undefined;
    const createPlayback = playback.createSpeechPlaybackController;
    vi.spyOn(playback, "createSpeechPlaybackController").mockImplementation((next) => {
      options = next;
      return createPlayback(next);
    });
    const diagnostic = vi.spyOn(console, "debug").mockImplementation(() => {});
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    m.mount(host, { view: () => m(DesktopAvatarOverlay) });
    await vi.waitFor(() => expect(options?.onAlignmentError).toBeDefined());
    await vi.waitFor(() => expect(host.querySelector<HTMLButtonElement>(
      '[aria-label="Begin een gesprek met Sodalis"]',
    )).not.toBeNull());
    host.querySelector<HTMLButtonElement>('[aria-label="Begin een gesprek met Sodalis"]')?.click();
    await vi.waitFor(() => expect(host.querySelector(".avatar-conversation-caption")).not.toBeNull());
    const caption = host.querySelector(".avatar-conversation-caption")?.textContent;
    options?.onAlignmentError?.(new Error("No word timings"), {
      sessionId: "test", speechId: "test", text: "Hallo", language: "nl-NL",
    });
    m.redraw.sync();
    expect(diagnostic).toHaveBeenCalledWith("Word alignment unavailable:", expect.any(Error));
    expect(host.querySelector(".avatar-conversation-caption")?.textContent).toBe(caption);
    expect(host.textContent).not.toContain("No word timings");
  });

  it("aligns the avatar floor with the live taskbar without reloading the avatar", async () => {
    const scene = createSceneHandle();
    vi.mocked(createAvatarScene).mockReturnValue(scene);
    const frame = document.createElement("iframe");
    document.body.append(frame);
    const innerDocument = frame.contentDocument;
    if (!innerDocument) throw new Error("The iframe document is unavailable.");
    const taskbar = innerDocument.createElement("nav");
    taskbar.id = "taskbar";
    innerDocument.body.append(taskbar);
    let taskbarBounds = new DOMRect(0, 700, 872, 48);
    vi.spyOn(frame, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 872, 768),
    );
    vi.spyOn(taskbar, "getBoundingClientRect").mockImplementation(
      () => taskbarBounds,
    );
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);

    m.mount(host, {
      view: () => m(DesktopAvatarOverlay, { asset: humanAsset, frame }),
    });
    await vi.waitFor(() => {
      expect(scene.controller.load).toHaveBeenCalledOnce();
    });

    const layer = host.querySelector<HTMLElement>(".desktop-avatar-layer");
    if (!layer) throw new Error("The avatar layer is unavailable.");
    vi.spyOn(layer, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 872, 768),
    );
    frame.contentWindow?.dispatchEvent(new Event("resize"));
    expect(layer?.style.getPropertyValue("--avatar-taskbar-bottom")).toBe(
      "calc(100% - 727px)",
    );
    expect(layer.style.getPropertyValue("--avatar-taskbar-clip-bottom")).toBe(
      "68px",
    );

    taskbarBounds = new DOMRect(0, 650, 872, 48);
    frame.contentWindow?.dispatchEvent(new Event("resize"));
    expect(layer?.style.getPropertyValue("--avatar-taskbar-bottom")).toBe(
      "calc(100% - 677px)",
    );
    expect(layer.style.getPropertyValue("--avatar-taskbar-clip-bottom")).toBe(
      "118px",
    );

    taskbarBounds = new DOMRect(0, 768, 0, 0);
    frame.contentWindow?.dispatchEvent(new Event("resize"));
    expect(layer?.style.getPropertyValue("--avatar-taskbar-bottom")).toBe(
      "calc(100% - 771px)",
    );
    expect(layer.style.getPropertyValue("--avatar-taskbar-clip-bottom")).toBe("");

    taskbarBounds = new DOMRect(0, 0, 48, 768);
    frame.contentWindow?.dispatchEvent(new Event("resize"));
    expect(layer?.style.getPropertyValue("--avatar-taskbar-bottom")).toBe(
      "calc(100% - 771px)",
    );
    expect(layer.style.getPropertyValue("--avatar-taskbar-clip-bottom")).toBe("");

    taskbarBounds = new DOMRect(0, 0, 872, 48);
    frame.contentWindow?.dispatchEvent(new Event("resize"));
    expect(layer?.style.getPropertyValue("--avatar-taskbar-bottom")).toBe(
      "calc(100% - 51px)",
    );
    expect(layer.style.getPropertyValue("--avatar-taskbar-clip-bottom")).toBe("");
    expect(scene.controller.load).toHaveBeenCalledOnce();
  });

  it("docks away from visible Aster windows", async () => {
    const scene = createSceneHandle();
    vi.mocked(createAvatarScene).mockReturnValue(scene);
    const frame = document.createElement("iframe");
    document.body.append(frame);
    const innerDocument = frame.contentDocument;
    if (!innerDocument) throw new Error("The iframe document is unavailable.");
    const windowLayer = innerDocument.createElement("div");
    windowLayer.id = "window-layer";
    const desktopWindow = innerDocument.createElement("section");
    desktopWindow.className = "window";
    windowLayer.append(desktopWindow);
    innerDocument.body.append(windowLayer);
    vi.spyOn(frame, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 1000, 700),
    );
    vi.spyOn(desktopWindow, "getBoundingClientRect").mockReturnValue(
      new DOMRect(800, 280, 200, 350),
    );
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    const presentation = createAvatarPresentationController({
      storage: {
        getItem: () => null,
        setItem: vi.fn(),
      },
      onError: vi.fn(),
    });

    m.mount(host, {
      view: () => m(DesktopAvatarOverlay, { asset: humanAsset, frame, presentation }),
    });
    await vi.waitFor(() => {
      expect(scene.controller.load).toHaveBeenCalledOnce();
    });

    const layer = host.querySelector<HTMLElement>(".desktop-avatar-layer");
    const viewport = host.querySelector<HTMLElement>(".avatar-viewport");
    if (!layer || !viewport) throw new Error("The avatar layer is unavailable.");
    vi.spyOn(layer, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 1000, 700),
    );
    vi.spyOn(viewport, "getBoundingClientRect").mockReturnValue(
      new DOMRect(800, 300, 180, 300),
    );

    presentation.setDock("auto");

    expect(presentation.state.effectiveDock).toBe("left");
    expect(layer.dataset.effectiveDock).toBe("left");
  });

  it("keeps desktop controls available when avatar initialization fails", async () => {
    vi.mocked(createAvatarScene).mockImplementation(() => {
      throw new Error("WebGL unavailable");
    });
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    const openApplication = vi.fn();

    m.mount(host, {
      view: () =>
        m(".desktop-shell", [
          m("button", { onclick: openApplication }, "Open Mail"),
          m(DesktopAvatarOverlay, { asset: humanAsset }),
        ]),
    });

    await vi.waitFor(() => {
      expect(host.textContent).toContain("3D-avatar niet beschikbaar: WebGL unavailable");
    });
    (host.querySelector("button") as HTMLButtonElement).click();

    expect(openApplication).toHaveBeenCalledOnce();
  });

  it("opens an accessible conversation when the avatar is activated", async () => {
    const scene = createSceneHandle();
    vi.mocked(createAvatarScene).mockReturnValue(scene);
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    const presentation = createAvatarPresentationController({
      storage: { getItem: () => null, setItem: vi.fn() },
    });

    m.mount(host, {
      view: () => m(DesktopAvatarOverlay, { asset: humanAsset, presentation }),
    });
    await vi.waitFor(() => {
      expect(scene.controller.load).toHaveBeenCalledOnce();
    });

    const activate = host.querySelector<HTMLButtonElement>(
      '[aria-label="Begin een gesprek met Sodalis"]',
    );
    expect(activate).not.toBeNull();
    expect(activate?.getAttribute("aria-expanded")).toBe("false");
    activate?.click();

    expect(presentation.state.mode).toBe("conversation");
    await vi.waitFor(() => {
      expect(activate?.getAttribute("aria-expanded")).toBe("true");
    });
    await vi.waitFor(() => {
      expect(
        host.querySelector(
          '[role="region"][aria-labelledby="avatar-conversation-title"]',
        ),
      ).not.toBeNull();
    });
    expect(host.textContent).toContain("Hoe beantwoord ik deze e-mail?");

    const input = host.querySelector<HTMLInputElement>(
      "#avatar-conversation-input",
    );
    if (!input) throw new Error("The conversation input is unavailable.");
    input.value = "Please show me the Reply button.";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    host
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => {
      expect(host.textContent).toContain("Please show me the Reply button.");
    });
    await vi.waitFor(() => {
      expect(host.textContent).toContain("Assistentfout:");
    });
    expect(
      host.querySelector(".avatar-conversation-push-to-talk")?.textContent,
    ).toBe("Houd ingedrukt om te spreken");

    host
      .querySelector<HTMLButtonElement>(".avatar-conversation-listening")
      ?.click();
    await vi.waitFor(() => {
      expect(host.textContent).toContain("Microfoonfout:");
    });
    expect(
      host.querySelector(".avatar-conversation-listening")?.textContent,
    ).toBe("Microfoon starten");

    activate?.focus();
    host
      .querySelector<HTMLButtonElement>(".avatar-conversation-close")
      ?.click();
    await vi.waitFor(() => {
      expect(
        host.querySelector(".avatar-conversation-card"),
      ).toBeNull();
    });
    expect(presentation.state.mode).toBe("ambient");
    expect(document.activeElement).toBe(activate);
    expect(activate?.getAttribute("aria-expanded")).toBe("false");
  });

  it("applies validated semantic affect and gestures from assistant responses", async () => {
    const scene = createSceneHandle();
    vi.mocked(createAvatarScene).mockReturnValue(scene);
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    const presentation = createAvatarPresentationController({
      storage: { getItem: () => null, setItem: vi.fn() },
    });
    const onSpeechInput = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const request = JSON.parse(String(init?.body)) as {
          sessionId: string;
          turnId: string;
        };
        const utterance = JSON.stringify({
          text: "I can help with that.",
          affect: {
            expression: "reassuring",
            valence: 0.4,
            arousal: 0.2,
            intensity: 0.3,
          },
          gesture: "nod",
          interruptible: false,
        });
        const delta = JSON.stringify({
          sessionId: request.sessionId,
          turnId: request.turnId,
          sequence: 0,
          text: utterance,
        });
        return new Response(`data: ${delta}\n\ndata: [DONE]\n\n`, {
          headers: {
            "content-type": "text/event-stream",
            "x-sodalis-session-id": request.sessionId,
            "x-sodalis-turn-id": request.turnId,
          },
        });
      }),
    );

    m.mount(host, {
      view: () => m(DesktopAvatarOverlay, { asset: humanAsset, presentation, onSpeechInput }),
    });
    await vi.waitFor(() => expect(scene.controller.load).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(onSpeechInput).toHaveBeenCalled());
    const speechInput = onSpeechInput.mock.calls.at(-1)?.[0];
    if (!speechInput) throw new Error("The speech input controller is unavailable.");
    const setActiveOutput = vi.spyOn(speechInput, "setActiveOutput");
    host
      .querySelector<HTMLButtonElement>(
        '[aria-label="Begin een gesprek met Sodalis"]',
      )
      ?.click();
    await vi.waitFor(() => {
      expect(
        host.querySelector(
          '[role="region"][aria-labelledby="avatar-conversation-title"]',
        ),
      ).not.toBeNull();
    });
    const input = host.querySelector<HTMLInputElement>(
      "#avatar-conversation-input",
    );
    if (!input) throw new Error("The conversation input is unavailable.");
    input.value = "Can you help?";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    host
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await vi.waitFor(() => {
      expect(scene.controller.setAffect).toHaveBeenCalledWith({
        expression: "reassuring",
        valence: 0.4,
        arousal: 0.2,
        intensity: 0.3,
      });
      expect(scene.controller.playGesture).toHaveBeenCalledWith(
        "nod",
        expect.any(AbortSignal),
      );
      expect(host.textContent).toContain("I can help with that.");
    });
    expect(setActiveOutput).toHaveBeenLastCalledWith(undefined);
  });

  it("shows a bound confirmation before allowing a mock send from the assistant", async () => {
    const scene = createSceneHandle();
    vi.mocked(createAvatarScene).mockReturnValue(scene);
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    const presentation = createAvatarPresentationController({
      storage: { getItem: () => null, setItem: vi.fn() },
    });
    const send = vi.fn(async () => "Sent mock message to Anne.");
    const sendAction: AppActionDefinition = {
      id: "mail.send",
      description: "Send one message.",
      risk: "external-effect",
      requiresConfirmation: true,
      inputSchema: {
        type: "object",
        properties: {
          to: { type: "string" },
          subject: { type: "string" },
          body: { type: "string" },
        },
        required: ["to", "subject", "body"],
        additionalProperties: false,
      },
      confirmationPhrase: "confirm send",
      confirmationSummary: ({ to, subject, body }) =>
        `Send a message to ${String(to)} with subject "${String(subject)}" and body:\n${String(body)}`,
      execute: send,
    };
    const actionRuntime = createAssistantActionRuntime([sendAction]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).includes("/assistant/turns")) {
          const request = JSON.parse(String(init?.body)) as {
            sessionId: string;
            turnId: string;
          };
          const delta = JSON.stringify({
            sessionId: request.sessionId,
            turnId: request.turnId,
            sequence: 0,
            text: JSON.stringify({
              text: "I will send this message.",
              affect: {
                expression: "warm",
                valence: 0.2,
                arousal: 0.2,
                intensity: 0.2,
              },
              action: {
                id: "mail.send",
                arguments: {
                  to: "anne@example.test",
                  subject: "Project update",
                  body: "The timeline is ready.",
                },
              },
            }),
          });
          return new Response(`data: ${delta}\n\ndata: [DONE]\n\n`, {
            headers: {
              "content-type": "text/event-stream",
              "x-sodalis-session-id": request.sessionId,
              "x-sodalis-turn-id": request.turnId,
            },
          });
        }
        return Response.json({ error: "TTS is not configured." }, { status: 503 });
      }),
    );

    m.mount(host, {
      view: () => m(DesktopAvatarOverlay, { asset: humanAsset, presentation, actionRuntime }),
    });
    await vi.waitFor(() => expect(scene.controller.load).toHaveBeenCalledOnce());
    host
      .querySelector<HTMLButtonElement>(
        '[aria-label="Begin een gesprek met Sodalis"]',
      )
      ?.click();
    await vi.waitFor(() => {
      expect(
        host.querySelector(
          '[role=region][aria-labelledby=avatar-conversation-title]',
        ),
      ).not.toBeNull();
    });
    const input = host.querySelector<HTMLInputElement>(
      "#avatar-conversation-input",
    );
    if (!input) throw new Error("The conversation input is unavailable.");
    input.value = "Send Anne the update.";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    host
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await vi.waitFor(() => {
      expect(host.textContent).toContain(
        'Send a message to anne@example.test with subject "Project update"',
      );
      expect(host.textContent).toContain("The timeline is ready.");
    });
    expect(send).not.toHaveBeenCalled();
    expect(
      host.querySelector(".avatar-conversation-confirmation-phrase")?.textContent,
    ).toContain("confirm send");
    host
      .querySelector<HTMLButtonElement>(
        ".avatar-conversation-confirmation-actions button",
      )
      ?.click();
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    expect(send).toHaveBeenCalledWith({
      to: "anne@example.test",
      subject: "Project update",
      body: "The timeline is ready.",
    });
    await vi.waitFor(() => {
      expect(host.textContent).toContain("Sent mock message to Anne.");
    });
  });

  it("opens one accessible summary for multiple user-controlled notifications", async () => {
    const scene = createSceneHandle();
    vi.mocked(createAvatarScene).mockReturnValue(scene);
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    const presentation = createAvatarPresentationController({
      storage: { getItem: () => null, setItem: vi.fn() },
    });

    m.mount(host, {
      view: () => m(DesktopAvatarOverlay, { asset: humanAsset, presentation }),
    });
    await vi.waitFor(() => {
      expect(scene.controller.load).toHaveBeenCalledOnce();
    });

    const indicator = host.querySelector<HTMLButtonElement>(
      '[aria-label="Toon 2 meldingen"]',
    );
    expect(indicator).not.toBeNull();
    indicator?.click();

    expect(presentation.state.mode).toBe("notification");
    await vi.waitFor(() => {
      expect(host.querySelector("#avatar-notification-summary")).not.toBeNull();
    });
    expect(host.textContent).toContain("Herinnering afspraak");
    expect(host.textContent).toContain("Download voltooid");
    expect(scene.controller.startMockSpeech).not.toHaveBeenCalled();
  });

  it("marks notifications read or dismissed and returns to ambient mode", async () => {
    const scene = createSceneHandle();
    vi.mocked(createAvatarScene).mockReturnValue(scene);
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    const presentation = createAvatarPresentationController({
      storage: { getItem: () => null, setItem: vi.fn() },
    });

    m.mount(host, {
      view: () => m(DesktopAvatarOverlay, { asset: humanAsset, presentation }),
    });
    await vi.waitFor(() => {
      expect(scene.controller.load).toHaveBeenCalledOnce();
    });

    host
      .querySelector<HTMLButtonElement>('[aria-label="Toon 2 meldingen"]')
      ?.click();
    await vi.waitFor(() => {
      expect(host.querySelector("#avatar-notification-summary")).not.toBeNull();
    });
    const indicator = host.querySelector<HTMLButtonElement>(
      '[aria-label="Verberg 2 meldingen"]',
    );
    indicator?.focus();
    host
      .querySelector<HTMLButtonElement>(
        '[aria-label="Markeer Herinnering afspraak als gelezen"]',
      )
      ?.click();
    await vi.waitFor(() => {
      expect(host.querySelector("#avatar-notification-summary")).toBeNull();
      expect(presentation.state.mode).toBe("ambient");
    });
    expect(
      host.querySelector(".avatar-notification-indicator")?.getAttribute("aria-label"),
    ).toBe("Toon 1 melding");
    expect(document.activeElement).toBe(indicator);

    host
      .querySelector<HTMLButtonElement>('[aria-label="Toon 1 melding"]')
      ?.click();
    await vi.waitFor(() => {
      expect(host.querySelector("#avatar-notification-summary")).not.toBeNull();
    });
    const openIndicator = host.querySelector<HTMLButtonElement>(
      '[aria-label="Verberg 1 melding"]',
    );
    openIndicator?.focus();
    host
      .querySelector<HTMLButtonElement>(
        '[aria-label="Verwijder Download voltooid"]',
      )
      ?.click();
    await vi.waitFor(() => {
      expect(host.querySelector("#avatar-notification-summary")).toBeNull();
      expect(presentation.state.mode).toBe("ambient");
    });
    expect(host.querySelector(".avatar-notification-indicator")).toBeNull();
    expect(document.activeElement).toBe(
      host.querySelector(".avatar-interaction-target"),
    );
  });

  it("opens the related application from a notification and marks it read", async () => {
    const scene = createSceneHandle();
    vi.mocked(createAvatarScene).mockReturnValue(scene);
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    const presentation = createAvatarPresentationController({
      storage: { getItem: () => null, setItem: vi.fn() },
    });
    const onOpenApplication = vi.fn(async () => undefined);

    m.mount(host, {
      view: () =>
        m(DesktopAvatarOverlay, { asset: humanAsset, presentation, onOpenApplication }),
    });
    await vi.waitFor(() => {
      expect(scene.controller.load).toHaveBeenCalledOnce();
    });
    host
      .querySelector<HTMLButtonElement>('[aria-label="Toon 2 meldingen"]')
      ?.click();
    await vi.waitFor(() => {
      expect(host.querySelector("#avatar-notification-summary")).not.toBeNull();
    });
    host
      .querySelector<HTMLButtonElement>('[aria-label="Open Agenda"]')
      ?.click();

    await vi.waitFor(() => {
      expect(onOpenApplication).toHaveBeenCalledWith("calendar");
      expect(host.querySelector("#avatar-notification-summary")).toBeNull();
    });
    expect(presentation.state.mode).toBe("ambient");
    expect(
      host.querySelector(".avatar-notification-indicator")?.getAttribute("aria-label"),
    ).toBe("Toon 1 melding");
  });

  it("shows an error when a related application cannot be opened", async () => {
    const scene = createSceneHandle();
    vi.mocked(createAvatarScene).mockReturnValue(scene);
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    const presentation = createAvatarPresentationController({
      storage: { getItem: () => null, setItem: vi.fn() },
    });
    const onOpenApplication = vi.fn(async () => {
      throw new Error("Calendar is unavailable.");
    });

    m.mount(host, {
      view: () =>
        m(DesktopAvatarOverlay, { asset: humanAsset, presentation, onOpenApplication }),
    });
    await vi.waitFor(() => {
      expect(scene.controller.load).toHaveBeenCalledOnce();
    });
    host
      .querySelector<HTMLButtonElement>('[aria-label="Toon 2 meldingen"]')
      ?.click();
    await vi.waitFor(() => {
      expect(host.querySelector("#avatar-notification-summary")).not.toBeNull();
    });
    host
      .querySelector<HTMLButtonElement>('[aria-label="Open Agenda"]')
      ?.click();

    await vi.waitFor(() => {
      expect(host.textContent).toContain("Calendar is unavailable.");
    });
    expect(presentation.state.mode).toBe("notification");
    expect(host.querySelector("#avatar-notification-summary")).not.toBeNull();
    expect(
      host.querySelector(".avatar-notification-indicator")?.getAttribute("aria-label"),
    ).toBe("Verberg 2 meldingen");
  });

  it("keeps notification controls out of an active conversation", async () => {
    const scene = createSceneHandle();
    vi.mocked(createAvatarScene).mockReturnValue(scene);
    const host = document.createElement("div");
    mountedHost = host;
    document.body.append(host);
    const presentation = createAvatarPresentationController({
      storage: { getItem: () => null, setItem: vi.fn() },
    });

    m.mount(host, {
      view: () => m(DesktopAvatarOverlay, { asset: humanAsset, presentation }),
    });
    await vi.waitFor(() => {
      expect(scene.controller.load).toHaveBeenCalledOnce();
    });
    host
      .querySelector<HTMLButtonElement>(
        '[aria-label="Begin een gesprek met Sodalis"]',
      )
      ?.click();
    await vi.waitFor(() => {
      expect(host.querySelector("#avatar-conversation-card")).not.toBeNull();
    });

    expect(presentation.state.mode).toBe("conversation");
    expect(host.querySelector(".avatar-notification-indicator")).toBeNull();
    expect(host.querySelector("#avatar-notification-summary")).toBeNull();
    expect(scene.controller.startMockSpeech).not.toHaveBeenCalled();
  });
});
