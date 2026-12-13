import m from "mithril";
import { Button, ThemeManager } from "mithril-materialized";
import { createAttentionTargetRegistry } from "@sodalis/avatar";
import { createAppIntegrationRegistry } from "@sodalis/app-sdk";
import { DesktopAvatarOverlay } from "./avatar/DesktopAvatarOverlay.js";
import { createAttentionManager } from "./avatar/AttentionManager.js";
import { createAvatarPresentationController } from "./avatar/AvatarPresentationController.js";
import { createAvatarSelection } from "./avatar/avatarCatalogue.js";
import { AvatarChoice } from "./avatar/AvatarChoice.js";
import { CompanionSettings } from "./avatar/CompanionSettings.js";
import { createCompanionPreferences } from "./avatar/companionPreferences.js";
import type { SpeechInputController } from "@sodalis/speech";
import {
  createAvatarLab,
  createAvatarLabState,
} from "./avatar/AvatarLab.js";
import type { AvatarSceneHandle } from "@sodalis/avatar/internal/scene";
import {
  createAsterDesktopHost,
  createAsterCalendar,
  registerAsterDemoMailApp,
  registerAsterDiagnosticsApp,
  type DesktopApplication,
  type DesktopHost,
} from "@sodalis/desktop-host";
import { createDesktopAssistantActionRuntime } from "./assistant/createDesktopAssistantActions.js";
import { MockMailApplication } from "./assistant/MockMailApplication.js";
import { mountMockMailView } from "./assistant/MockMailView.js";
import { createConversationTrace } from "./assistant/ConversationTrace.js";
import { mountConversationTraceApp } from "./assistant/ConversationTraceApp.js";
import { MemorySettings } from "./assistant/MemorySettings.js";
import { createSampleNotes } from "./integrations/SampleNotes.js";
import "mithril-materialized/index.css";
import "./styles.css";

ThemeManager.initialize("auto");

const avatarTargetRegistry = createAttentionTargetRegistry();
const AvatarLab = createAvatarLab();
const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export const DesktopShell = () => {
  const setup = window.location.pathname.replace(/\/+$/, "") === "/setup";
  const state: {
    host?: DesktopHost;
    applications: DesktopApplication[];
    status: string;
    error?: string;
    presentationError?: string;
    avatarScene?: AvatarSceneHandle;
    speechInput?: SpeechInputController;
    desktopFrame?: HTMLIFrameElement;
    avatarLab: ReturnType<typeof createAvatarLabState>;
    sampleNotesFocused: boolean;
  } = {
    applications: [],
    status: "Verbinden met de desktop…",
    avatarLab: createAvatarLabState(),
    sampleNotesFocused: false,
  };
  const avatarSelection = createAvatarSelection({
    onChange: () => m.redraw(),
    onError(error) {
      state.presentationError = error.message;
      m.redraw();
    },
  });
  const companionPreferences = createCompanionPreferences({
    onChange: () => m.redraw(),
    onError(error) {
      state.presentationError = error.message;
      m.redraw();
    },
  });
  const memorySettings = MemorySettings();
  const presentation = createAvatarPresentationController({
    onChange: m.redraw,
    onError(error) {
      state.presentationError = error.message;
      m.redraw();
    },
    onFramingChange(framing) {
      state.avatarScene?.setFraming(framing);
    },
  });
  const attention = createAttentionManager({
    registry: avatarTargetRegistry,
    presentation,
    getAvatarController: () => state.avatarScene?.controller,
  });
  const integrations = createAppIntegrationRegistry({
    attention,
    getHost: () => state.host,
    getFocusedAppId: () => state.sampleNotesFocused ? "sample-notes" : undefined,
  });
  const sampleNotes = createSampleNotes(integrations, (focused) => {
    state.sampleNotesFocused = focused;
  });
  const mail = new MockMailApplication();
  const actionRuntime = createDesktopAssistantActionRuntime({
    getHost: () => state.host,
    mail,
    showMail: async () => {
      if (!state.host) throw new Error("Demomail is nog niet beschikbaar.");
      await state.host.openApplication("sodalis-demo-mail");
    },
    getCalendar: () => state.host && state.desktopFrame ? createAsterCalendar(state.desktopFrame) : undefined,
    attention,
    integrations,
  });
  const trace = createConversationTrace(m.redraw);

  const avatarSwitchOption = () => {
    const other = avatarSelection.entries.find(
      (entry) => entry !== avatarSelection.selected,
    );
    return other
      ? {
          name: other.asset.name,
          select: () => avatarSelection.select(other.asset.id),
        }
      : undefined;
  };

  const connect = async (frame: HTMLIFrameElement) => {
    state.desktopFrame = frame;
    state.status = "Verbinden met de desktop…";
    state.error = undefined;
    try {
      const host = createAsterDesktopHost(frame);
      await registerAsterDiagnosticsApp(frame, (body) => mountConversationTraceApp(body, trace));
      await registerAsterDemoMailApp(frame, (body) => mountMockMailView(body, mail));
      state.applications = await host.listApplications();
      state.host = host;
      state.status = `Desktop klaar. Er zijn ${state.applications.length} ingebouwde apps beschikbaar.`;
    } catch (error) {
      state.host = undefined;
      state.status = "De verbinding met de desktop kon niet worden gemaakt.";
      state.error = errorMessage(error);
    } finally {
      m.redraw();
    }
  };

  const openSettings = async () => {
    if (!state.host) return;
    state.error = undefined;
    try {
      await state.host.openApplication("settings");
    } catch (error) {
      state.error = errorMessage(error);
    } finally {
      m.redraw();
    }
  };

  return {
    view: () =>
      m(
        setup ? ".sodalis-shell" : ".sodalis-shell.sodalis-shell--desktop",
        {
          oncreate(vnode) {
            attention.attach(vnode.dom as HTMLElement);
          },
          onremove() {
            sampleNotes.dispose();
            attention.detach();
          },
        },
        [
          setup ? m("header.sodalis-header", [
            m("div.brand", [
              m("span.brand-mark[aria-hidden=true]", "S"),
              m("div", [
                m("h1", "Sodalis"),
                m("p", "Je persoonlijke desktop"),
              ]),
            ]),
            m(".setup-actions", [
              m("a.setup-return", { href: "/" }, "Terug naar desktop"),
              m(Button, {
                label: "Desktopinstellingen openen",
                disabled: !state.host,
                onclick: () => void openSettings(),
              }),
            ]),
          ]) : null,
          m("main.desktop-layout", [
            m(
              "section.desktop-pane[aria-label='Desktopwerkruimte']",
              [
                m(
                  ".desktop-scrollport",
                  {
                    tabIndex: 0,
                    "aria-describedby": "desktop-pan-hint",
                  },
                  [
                    m(
                      "p.desktop-scroll-hint#desktop-pan-hint",
                      "Veeg naar links of rechts binnen deze desktop om verborgen bedieningselementen te bereiken.",
                    ),
                    m("iframe", {
                      title: "Aster desktop",
                      src: "/aster/index.html",
                      onload: (event: Event) => {
                        const frame = event.currentTarget;
                        if (frame instanceof HTMLIFrameElement)
                          void connect(frame);
                      },
                    }),
                  ],
                ),
                m(DesktopAvatarOverlay, {
                  asset: avatarSelection.selected.asset,
                  trace,
                  preferences: companionPreferences,
                  reducedMotion: state.avatarLab.reducedMotion,
                  switchTo: avatarSwitchOption(),
                  targetRegistry: avatarTargetRegistry,
                  onGeometryChange: () => attention.refresh(),
                  gazeOverlay: state.avatarLab.gazeOverlay,
                  showGazeTarget: state.avatarLab.showGazeTarget,
                  frame: state.desktopFrame,
                  onScene(scene) {
                    if (scene) {
                      scene.setFraming(presentation.state.framing);
                      scene.setQuality(state.avatarLab.quality);
                      scene.controller.setReducedMotion(
                        state.avatarLab.reducedMotion,
                      );
                    }
                    state.avatarScene = scene;
                    attention.refresh();
                    m.redraw();
                  },
                  presentation,
                  actionRuntime,
                  onSpeechInput(controller) {
                    state.speechInput = controller;
                  },
                  getAppContext: () =>
                    integrations.getCurrentAppContext(),
                  async onOpenApplication(appId) {
                    if (!state.host) {
                      throw new Error("De desktopverbinding is niet beschikbaar.");
                    }
                    await state.host.openApplication(appId);
                  },
                }),
                !setup ? m("a.desktop-setup-link", { href: "/setup" }, "Instellingen") : null,
                !setup && (state.error || state.presentationError)
                  ? m("p.desktop-error[role=alert]", state.error || state.presentationError)
                  : null,
              ],
            ),
            setup ? m("aside.assistant-panel[aria-labelledby='assistant-title']", [
              m("div.assistant-heading", [
                m("h2#assistant-title", "Assistent"),
              ]),
              m(AvatarChoice, { selection: avatarSelection }),
              m(CompanionSettings, { store: companionPreferences }),
              m(memorySettings),
              import.meta.env.DEV
                ? m(AvatarLab, {
                    scene: state.avatarScene,
                    attention,
                    value: state.avatarLab,
                    presentation,
                  })
                : null,
              m(
                "p.assistant-description",
                "De avatar blijft op de desktop terwijl apps worden geopend en gesloten.",
              ),
              m("div.desktop-status", [
                m("span.status-indicator[aria-hidden=true]"),
                m("p[role=status][aria-live=polite]", state.status),
              ]),
              m(sampleNotes.Panel),
              state.error
                ? m("p.connection-error[role=alert]", state.error)
                : null,
              state.presentationError
                ? m("p.connection-error[role=alert]", state.presentationError)
                : null,
              m(
                "p.assistant-note",
                "Stel een vraag met je stem of via tekst in het gespreksvenster. Antwoorden komen van de ingestelde assistentdienst.",
              ),
            ]) : null,
          ]),
        ],
      ),
  };
};

const root = document.getElementById("app");
if (!root) throw new Error("Sodalis desktop root element is missing.");
m.mount(root, DesktopShell);
