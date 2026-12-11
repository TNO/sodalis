import m from "mithril";
import type { Vnode, VnodeDOM } from "mithril";
import type {
  ConversationState,
  PendingActionConfirmation,
} from "@sodalis/assistant";
import type { SpeechInputController } from "@sodalis/speech";
import { positionAvatarCompanionCard } from "./AvatarCompanionCardPosition.js";
import type { CompanionPreferences } from "./companionPreferences.js";

interface AvatarConversationCardAttrs {
  preferences?: CompanionPreferences;
  speechInput?: SpeechInputController;
  speechActivityMessage?: string;
  /** Display name of a cloud recognizer that receives microphone audio. */
  cloudSpeechRecognizer?: string;
  speechError?: string;
  speechOutputError?: string;
  userTranscript?: string;
  assistantText?: string;
  activeSpeechWordIndex?: number;
  speechOutputActive?: boolean;
  speechPlaying?: boolean;
  conversationState?: ConversationState;
  sideSessionActive?: boolean;
  conversationError?: string;
  assistantReady?: boolean;
  pendingConfirmation?: PendingActionConfirmation;
  onSpeechError?: (error: Error) => void;
  onSpeechOutputError?: (error: Error) => void;
  onSpeak?: (text: string) => Promise<void>;
  onStopSpeaking?: () => void;
  onCancelTurn?: () => void;
  onConfirmAction?: (confirmationId: string) => Promise<void>;
  onCancelAction?: (confirmationId: string) => void;
  onSend?: (text: string) => Promise<void>;
  onConversationError?: (error: Error) => void;
  onClose: () => void;
}

function renderCaption(text: string, activeWordIndex?: number): m.Children {
  const content: m.Children = [];
  const expression = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;
  let previousEnd = 0;
  let wordIndex = 0;
  for (const match of text.matchAll(expression)) {
    const start = match.index;
    const word = match[0];
    if (start > previousEnd) content.push(text.slice(previousEnd, start));
    content.push(
      m(
        "span.avatar-conversation-caption-word",
        activeWordIndex === wordIndex
          ? {
              class: "avatar-conversation-caption-word-active",
              "aria-current": "true",
            }
          : {},
        word,
      ),
    );
    previousEnd = start + word.length;
    wordIndex += 1;
  }
  if (previousEnd < text.length) content.push(text.slice(previousEnd));
  return content;
}

export const AvatarConversationCard =
  (): m.Component<AvatarConversationCardAttrs> => {
    let card: HTMLElement | undefined;
    let resizeObserver: ResizeObserver | undefined;
    let draft = "";
    let transcript = "Hoe beantwoord ik deze e-mail?";
    let caption = "Kies Beantwoorden in de werkbalk. Ik kan het voor je aanwijzen.";
    let actionError: string | undefined;
    let pushToTalkActive = false;
    let revealedContentKey: string | undefined;
    let currentAttrs: AvatarConversationCardAttrs | undefined;

    const revealContent = (attrs: AvatarConversationCardAttrs) => {
      const content = card?.querySelector<HTMLElement>(".avatar-conversation-content");
      if (!content?.clientHeight) return;
      const error = attrs.conversationError ?? attrs.speechError ?? attrs.speechOutputError ?? actionError;
      const key = JSON.stringify([
        attrs.assistantText ?? caption, attrs.activeSpeechWordIndex,
        attrs.preferences?.subtitleSize, attrs.preferences?.subtitles,
        attrs.pendingConfirmation?.id, error,
      ]);
      if (key === revealedContentKey) return;
      revealedContentKey = key;
      const selector = error
        ? ".avatar-conversation-status"
        : attrs.pendingConfirmation
          ? ".avatar-conversation-confirmation"
          : attrs.preferences?.subtitles === false
            ? ".avatar-response-transcript summary"
            : attrs.activeSpeechWordIndex !== undefined
              ? '[aria-current="true"]'
              : ".avatar-conversation-caption";
      const target = content.querySelector<HTMLElement>(selector);
      if (!target) return;
      const bounds = content.getBoundingClientRect();
      const targetBounds = target.getBoundingClientRect();
      if (targetBounds.top < bounds.top || targetBounds.bottom > bounds.bottom) {
        content.scrollTop += targetBounds.top - bounds.top;
      }
    };

    const handleActionError = (
      error: unknown,
      attrs: AvatarConversationCardAttrs,
    ) => {
      const normalized =
        error instanceof Error ? error : new Error(String(error));
      actionError = normalized.message;
      attrs.onSpeechError?.(normalized);
      m.redraw();
    };

    const runInputAction = (
      action: (() => Promise<void>) | undefined,
      attrs: AvatarConversationCardAttrs,
    ) => {
      if (!action) {
        handleActionError(new Error("De microfoon is niet beschikbaar."), attrs);
        return;
      }
      actionError = undefined;
      void action().catch((error: unknown) => handleActionError(error, attrs));
    };

    const updatePosition = () => {
      if (!card) return;
      const layer = card.closest<HTMLElement>(".desktop-avatar-layer");
      const avatar = layer?.querySelector<HTMLElement>(".avatar-viewport");
      if (!layer || !avatar) return;
      const layerBounds = layer.getBoundingClientRect();
      const avatarBounds = avatar.getBoundingClientRect();
      const cardBounds = card.getBoundingClientRect();
      if (!layerBounds.width || !layerBounds.height || !cardBounds.width) return;
      const content = card.querySelector<HTMLElement>(".avatar-conversation-content");
      const contentOverflow = content ? content.scrollHeight - content.clientHeight : 0;
      const naturalHeight = Math.max(
        cardBounds.height,
        card.scrollHeight + contentOverflow + 2,
      );

      const dock = layer.dataset.effectiveDock === "left" ? "left" : "right";
      const clipBottom = Number.parseFloat(
        layer.style.getPropertyValue("--avatar-taskbar-clip-bottom"),
      );
      const usableLayer = new DOMRect(
        layerBounds.left,
        layerBounds.top,
        layerBounds.width,
        Math.max(0, layerBounds.height - (Number.isFinite(clipBottom) ? clipBottom : 0)),
      );
      const position = positionAvatarCompanionCard(
        usableLayer,
        avatarBounds,
        { width: cardBounds.width, height: naturalHeight },
        dock,
        32,
      );
      card.style.left = `${position.left}px`;
      card.style.top = `${position.top}px`;
      card.style.maxHeight = `${position.maxHeight}px`;
    };

    return {
      oncreate(vnode: VnodeDOM<AvatarConversationCardAttrs>) {
        card = vnode.dom as HTMLElement;
        updatePosition();
        revealContent(vnode.attrs);
        if (typeof ResizeObserver === "function") {
          resizeObserver = new ResizeObserver(() => {
            updatePosition();
            revealedContentKey = undefined;
            if (currentAttrs) revealContent(currentAttrs);
          });
          resizeObserver.observe(card);
          const layer = card.closest<HTMLElement>(".desktop-avatar-layer");
          const avatar = layer?.querySelector<HTMLElement>(".avatar-viewport");
          if (layer) resizeObserver.observe(layer);
          if (avatar) resizeObserver.observe(avatar);
        }
      },

      onupdate(vnode) {
        updatePosition();
        revealContent(vnode.attrs);
      },

      onremove() {
        resizeObserver?.disconnect();
        resizeObserver = undefined;
        card = undefined;
      },

      view(vnode: Vnode<AvatarConversationCardAttrs>) {
        currentAttrs = vnode.attrs;
        const speechInput = vnode.attrs.speechInput;
        const pendingConfirmation = vnode.attrs.pendingConfirmation;
        const speechState = speechInput?.state;
        const requestingPermission =
          speechState?.status === "requesting-permission";
        const listening = speechState?.status === "listening";
        const statusMessage =
          vnode.attrs.speechError
            ? `Microfoonfout: ${vnode.attrs.speechError}`
            : vnode.attrs.conversationError
              ? `Assistentfout: ${vnode.attrs.conversationError}`
            : vnode.attrs.assistantReady === false
              ? "Verbinden met de assistent."
            : vnode.attrs.speechOutputError
              ? `Fout bij spraakweergave: ${vnode.attrs.speechOutputError}`
            : vnode.attrs.conversationState === "awaiting-confirmation"
              ? "Een actie in een app vereist je bevestiging."
            : vnode.attrs.sideSessionActive
              ? "Een nieuwe sessie is gestart voor je andere taak."
            : vnode.attrs.conversationState === "thinking"
              ? "Sodalis denkt na."
              : vnode.attrs.conversationState === "transcribing"
                ? "Spraak wordt omgezet naar tekst…"
                : vnode.attrs.conversationState === "interrupted"
                  ? "Antwoord onderbroken."
            : vnode.attrs.speechOutputActive
              ? vnode.attrs.speechPlaying
                ? "Sodalis spreekt."
                : "Spraak wordt voorbereid."
            : speechState?.status === "error"
                ? `Microfoon niet beschikbaar: ${speechState.error ?? "Onbekende fout."}`
                : actionError
                  ? `Microfoonfout: ${actionError}`
                  : requestingPermission
                    ? "Toestemming voor de microfoon aanvragen…"
                    : listening
                      ? vnode.attrs.speechActivityMessage ??
                        "De microfoon staat aan. Spreek om te beginnen."
                      : "De microfoon staat uit. Houd de knop ingedrukt om te spreken of typ een bericht.";

        const startPushToTalk = () => {
          if (pushToTalkActive || requestingPermission || vnode.attrs.assistantReady === false) return;
          pushToTalkActive = true;
          runInputAction(
            speechInput ? () => speechInput.start() : undefined,
            vnode.attrs,
          );
        };
        const stopPushToTalk = () => {
          if (!pushToTalkActive) return;
          pushToTalkActive = false;
          runInputAction(
            speechInput ? () => speechInput.stop() : undefined,
            vnode.attrs,
          );
        };

        const sendMessage = (event: SubmitEvent) => {
          event.preventDefault();
          const message = draft.trim();
          if (vnode.attrs.assistantReady === false) return;
          if (!message) return;
          draft = "";
          const send = vnode.attrs.onSend;
          if (send) {
            void send(message).catch((error: unknown) => {
              const normalized =
                error instanceof Error ? error : new Error(String(error));
              vnode.attrs.onConversationError?.(normalized);
            });
          } else {
            transcript = message;
            caption =
              "Bedankt voor je bericht. De assistent is nog niet verbonden.";
          }
        };

        return m(
          "section#avatar-conversation-card.avatar-conversation-card[role=region][aria-labelledby=avatar-conversation-title]",
          [
            m("header.avatar-conversation-header", [
              m("h2#avatar-conversation-title", "Praat met Sodalis"),
              m(
                "button.avatar-conversation-close[type=button]",
                {
                  "aria-label": "Gesprek sluiten",
                  onclick: vnode.attrs.onClose,
                },
                "Sluiten",
              ),
            ]),
            m(".avatar-conversation-content[tabindex=0][role=region][aria-label='Gesprek en status']", [
              m("div.avatar-conversation-transcript[aria-live=polite][aria-atomic=true]", [
                m("p.avatar-conversation-speaker", "Jij"),
                m(
                  "p.avatar-conversation-user-text",
                  vnode.attrs.userTranscript ?? transcript,
                ),
                m("p.avatar-conversation-speaker", "Sodalis"),
                m(
                  vnode.attrs.preferences?.subtitles === false ? "details.avatar-response-transcript" : "div",
                  [
                    vnode.attrs.preferences?.subtitles === false ? m("summary", "Antwoord lezen") : null,
                    m(
                      "p.avatar-conversation-caption",
                      vnode.attrs.preferences?.subtitles !== false && vnode.attrs.preferences
                        ? {
                          class: "avatar-conversation-caption-custom",
                          style: {
                            fontSize: `${vnode.attrs.preferences.subtitleSize}px`,
                            color: vnode.attrs.preferences.subtitleColor,
                            backgroundColor: vnode.attrs.preferences.subtitleBackground,
                          },
                        }
                        : {},
                      renderCaption(
                        vnode.attrs.assistantText ?? caption,
                        vnode.attrs.preferences?.subtitles === false ? undefined : vnode.attrs.activeSpeechWordIndex,
                      ),
                    ),
                  ],
                ),
              ]),
              m(
                "p.avatar-conversation-status[role=status][aria-live=polite]",
                statusMessage,
              ),
              listening && vnode.attrs.cloudSpeechRecognizer
                ? m(
                  "p.avatar-conversation-cloud-notice",
                  `Spraakherkenning door ${vnode.attrs.cloudSpeechRecognizer} (cloud)`,
                )
                : null,
              m(
                "button.avatar-conversation-push-to-talk[type=button]",
                {
                  disabled: requestingPermission || vnode.attrs.assistantReady === false,
                  "aria-pressed": String(pushToTalkActive),
                  onpointerdown: (event: PointerEvent) => {
                    event.preventDefault();
                    const button = event.currentTarget as HTMLButtonElement;
                    if (typeof button.setPointerCapture === "function") {
                      button.setPointerCapture(event.pointerId);
                    }
                    startPushToTalk();
                  },
                  onpointerup: stopPushToTalk,
                  onpointercancel: stopPushToTalk,
                  onlostpointercapture: stopPushToTalk,
                  onkeydown: (event: KeyboardEvent) => {
                    if (event.repeat || (event.key !== " " && event.key !== "Enter")) return;
                    event.preventDefault();
                    startPushToTalk();
                  },
                  onkeyup: (event: KeyboardEvent) => {
                    if (event.key === " " || event.key === "Enter") {
                      event.preventDefault();
                      stopPushToTalk();
                    }
                  },
                  onblur: stopPushToTalk,
                },
                pushToTalkActive ? "Laat los om te stoppen" : "Houd ingedrukt om te spreken",
              ),
              pendingConfirmation
                ? m(
                  "section.avatar-conversation-confirmation[role=group][aria-labelledby=avatar-action-confirmation-title]",
                  [
                    m("h3#avatar-action-confirmation-title", "Bevestig deze actie"),
                    m("p.avatar-conversation-confirmation-summary", pendingConfirmation.summary),
                    m("p.avatar-conversation-confirmation-phrase",
                      `Zeg "${pendingConfirmation.confirmationPhrase}" om te bevestigen.`),
                    m("div.avatar-conversation-confirmation-actions", [
                      m("button[type=button]", {
                        onclick: () => {
                          const confirm = vnode.attrs.onConfirmAction;
                          if (!confirm) return;
                          void confirm(pendingConfirmation.id).catch((error: unknown) => {
                            vnode.attrs.onConversationError?.(
                              error instanceof Error ? error : new Error(String(error)),
                            );
                          });
                        },
                        disabled: !vnode.attrs.onConfirmAction,
                      }, "Actie bevestigen"),
                      m("button[type=button]", {
                        onclick: () => vnode.attrs.onCancelAction?.(pendingConfirmation.id),
                        disabled: !vnode.attrs.onCancelAction,
                      }, "Actie annuleren"),
                    ]),
                  ],
                )
                : null,
            ]),
            m("footer.avatar-conversation-footer", [
              m(".avatar-conversation-controls", [
                m(
                  "button.avatar-conversation-listening[type=button]",
                  {
                    disabled: requestingPermission || vnode.attrs.assistantReady === false,
                    onclick: () => {
                      runInputAction(
                        speechInput
                          ? listening
                            ? () => speechInput.stop()
                            : () => speechInput.start()
                          : undefined,
                        vnode.attrs,
                      );
                    },
                  },
                  listening ? "Microfoon stoppen" : "Microfoon starten",
                ),
                vnode.attrs.conversationState !== "thinking" ? m(
                  "button.avatar-conversation-speak[type=button]",
                  {
                    disabled: vnode.attrs.speechOutputActive
                      ? !vnode.attrs.onStopSpeaking
                      : !vnode.attrs.onSpeak,
                    onclick: () => {
                      if (vnode.attrs.speechOutputActive) {
                        vnode.attrs.onStopSpeaking?.();
                        return;
                      }
                      const text = (
                        vnode.attrs.assistantText ?? caption
                      ).trim();
                      if (!text) return;
                      const speak = vnode.attrs.onSpeak;
                      if (!speak) return;
                      void speak(text).catch((error: unknown) => {
                        const normalized =
                          error instanceof Error
                            ? error
                            : new Error(String(error));
                        if (vnode.attrs.onSpeechOutputError) {
                          vnode.attrs.onSpeechOutputError(normalized);
                        } else {
                          handleActionError(normalized, vnode.attrs);
                        }
                      });
                    },
                  },
                  vnode.attrs.speechOutputActive ? "Voorlezen stoppen" : "Voorlezen",
                ) : null,
                vnode.attrs.conversationState === "thinking"
                  ? m(
                    "button.avatar-conversation-cancel[type=button]",
                    {
                      onclick: vnode.attrs.onCancelTurn,
                      disabled: !vnode.attrs.onCancelTurn,
                    },
                    "Antwoord annuleren",
                  )
                  : null,
              ]),
              m(
                "form.avatar-conversation-form",
                { onsubmit: sendMessage },
                [
                  m("label.avatar-conversation-input-label", {
                    for: "avatar-conversation-input",
                  }, "Of typ een bericht"),
                  m("div.avatar-conversation-input-row", [
                    m("input#avatar-conversation-input[type=text]", {
                      disabled: vnode.attrs.assistantReady === false,
                      value: draft,
                      placeholder: "Typ een bericht",
                      autocomplete: "off",
                      oninput: (event: Event) => {
                        draft = (event.currentTarget as HTMLInputElement).value;
                      },
                    }),
                    m("button[type=submit]", {
                      disabled: !draft.trim() || vnode.attrs.assistantReady === false,
                    }, "Versturen"),
                  ]),
                ],
              ),
            ]),
          ],
        );
      },
    };
  };
