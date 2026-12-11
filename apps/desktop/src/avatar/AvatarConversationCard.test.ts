// @vitest-environment jsdom

import m from "mithril";
import { describe, expect, it, vi } from "vitest";
import { positionAvatarCompanionCard } from "./AvatarCompanionCardPosition.js";
import { AvatarConversationCard } from "./AvatarConversationCard.js";
import { DEFAULT_COMPANION_PREFERENCES } from "./companionPreferences.js";

function bounds(
  left: number,
  top: number,
  width: number,
  height: number,
): DOMRectReadOnly {
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({}),
  };
}

describe("positionAvatarConversationCard", () => {
  it("places the card beside the avatar on the side opposite its dock", () => {
    const layer = bounds(0, 0, 1000, 700);
    const card = { width: 300, height: 250 };

    const rightDock = positionAvatarCompanionCard(
      layer,
      bounds(800, 350, 180, 300),
      card,
      "right",
    );
    const leftDock = positionAvatarCompanionCard(
      layer,
      bounds(20, 350, 180, 300),
      card,
      "left",
    );

    expect(rightDock).toEqual({ left: 488, top: 400, maxHeight: 250 });
    expect(leftDock).toEqual({ left: 212, top: 400, maxHeight: 250 });
  });

  it("allows extra conversation spacing without changing notification placement", () => {
    const layer = bounds(0, 0, 1000, 700);
    const avatar = bounds(800, 350, 180, 300);
    const card = { width: 300, height: 250 };
    expect(positionAvatarCompanionCard(layer, avatar, card, "right", 32).left).toBe(468);
    expect(positionAvatarCompanionCard(layer, avatar, card, "right").left).toBe(488);
  });

  it("keeps the card below the avatar's face when the desktop is too narrow", () => {
    const layer = bounds(0, 0, 320, 500);
    const avatar = bounds(72, 250, 176, 185);

    const position = positionAvatarCompanionCard(
      layer,
      avatar,
      { width: 284, height: 300 },
      "right",
    );

    expect(position.left).toBe(6);
    expect(position.top).toBeGreaterThanOrEqual(avatar.height * 0.35 + avatar.top);
    expect(position.left + 284).toBeLessThanOrEqual(layer.width - 6);
    expect(position.top + position.maxHeight).toBeLessThanOrEqual(
      layer.height - 6,
    );
  });

  it("uses the space above the face before shrinking the card on mobile", () => {
    const layer = bounds(0, 0, 356, 565);
    const position = positionAvatarCompanionCard(
      layer,
      bounds(173, 295, 176, 239),
      { width: 336, height: 385 },
      "right",
    );

    expect(position).toEqual({
      left: 13,
      top: 6,
      maxHeight: 277,
    });
  });

  describe("AvatarConversationCard transcript", () => {
    it("announces a new side session while it is active", () => {
      const host = document.createElement("div");
      document.body.append(host);
      const attrs = { conversationState: "thinking" as const, onClose: () => undefined };
      m.render(host, m(AvatarConversationCard, { ...attrs, sideSessionActive: true }));
      expect(host.querySelector('[role="status"]')?.textContent).toContain("Een nieuwe sessie is gestart");
      m.render(host, m(AvatarConversationCard, { ...attrs, sideSessionActive: false }));
      expect(host.querySelector('[role="status"]')?.textContent).toBe("Sodalis denkt na.");
      m.render(host, []);
      host.remove();
    });

    it("styles subtitles and preserves response access when they are disabled", () => {
      const host = document.createElement("div");
      document.body.append(host);
      const attrs = {
        assistantText: "Neem rustig de tijd.",
        userTranscript: "Hallo.",
        activeSpeechWordIndex: 0,
        onClose: () => undefined,
      };
      m.render(host, m(AvatarConversationCard, {
        ...attrs,
        preferences: { ...DEFAULT_COMPANION_PREFERENCES, subtitleSize: 28, subtitleColor: "#ffff00" },
      }));
      const caption = host.querySelector<HTMLElement>(".avatar-conversation-caption")!;
      expect(caption.style.fontSize).toBe("28px");
      expect(caption.style.color).toBe("rgb(255, 255, 0)");
      expect(host.querySelector("[aria-current=true]")).not.toBeNull();
      expect(caption.closest(".avatar-conversation-content")).not.toBeNull();
      expect(host.querySelector(".avatar-conversation-speak")?.closest(".avatar-conversation-footer")).not.toBeNull();
      expect(host.querySelector("#avatar-conversation-input")?.closest(".avatar-conversation-footer")).not.toBeNull();
      m.render(host, m(AvatarConversationCard, {
        ...attrs,
        preferences: { ...DEFAULT_COMPANION_PREFERENCES, subtitles: false },
      }));
      const details = host.querySelector("details")!;
      expect(details.open).toBe(false);
      expect(details.querySelector("summary")?.textContent).toBe("Antwoord lezen");
      expect(details.textContent).toContain(attrs.assistantText);
      expect(host.querySelector("[aria-current=true]")).toBeNull();
      expect(host.textContent).toContain("Hallo.");
      m.render(host, []);
      host.remove();
    });

    it("discloses cloud speech recognition only while the microphone is listening", () => {
      const host = document.createElement("div");
      document.body.append(host);
      const speechInput = (status: "listening" | "idle") => ({
        state: { status },
        start: async () => undefined,
        stop: async () => undefined,
        dispose: async () => undefined,
        setActiveOutput: () => undefined,
      });
      const notice = () =>
        host.querySelector(".avatar-conversation-cloud-notice")?.textContent;

      m.render(host, m(AvatarConversationCard, {
        speechInput: speechInput("listening"),
        cloudSpeechRecognizer: "Azure",
        onClose: () => undefined,
      }));
      expect(notice()).toBe("Spraakherkenning door Azure (cloud)");

      m.render(host, m(AvatarConversationCard, {
        speechInput: speechInput("idle"),
        cloudSpeechRecognizer: "Azure",
        onClose: () => undefined,
      }));
      expect(notice()).toBeUndefined();

      m.render(host, m(AvatarConversationCard, {
        speechInput: speechInput("listening"),
        onClose: () => undefined,
      }));
      expect(notice()).toBeUndefined();
      m.render(host, null);
    });

    it("renders live speech recognition text in the accessible transcript", () => {
      const host = document.createElement("div");
      document.body.append(host);

      m.render(
        host,
        m(AvatarConversationCard, {
          userTranscript: "Waar is mijn afspraak?",
          assistantText: "Je afspraak staat morgen om tien uur.",
          onClose: () => undefined,
        }),
      );

      expect(host.querySelector(".avatar-conversation-user-text")?.textContent)
        .toBe("Waar is mijn afspraak?");
      expect(host.querySelector(".avatar-conversation-caption")?.textContent)
        .toBe("Je afspraak staat morgen om tien uur.");
      expect(
        host.querySelector('[aria-live="polite"]')?.textContent,
      ).toContain("Waar is mijn afspraak?");

      m.render(host, null);
    });

    it("highlights the active spoken word without changing caption text", () => {
      const host = document.createElement("div");
      document.body.append(host);

      m.render(
        host,
        m(AvatarConversationCard, {
          assistantText: "Goedemorgen, allemaal!",
          activeSpeechWordIndex: 1,
          onClose: () => undefined,
        }),
      );

      const caption = host.querySelector(".avatar-conversation-caption");
      expect(caption?.textContent).toBe("Goedemorgen, allemaal!");
      expect(
        caption?.querySelector(".avatar-conversation-caption-word-active")
          ?.textContent,
      ).toBe("allemaal");
      expect(
        caption
          ?.querySelector(".avatar-conversation-caption-word-active")
          ?.getAttribute("aria-current"),
      ).toBe("true");

      m.render(host, null);
    });

    it("keeps captions visible and reports actual speech-output errors", () => {
      const host = document.createElement("div");
      document.body.append(host);

      m.render(
        host,
        m(AvatarConversationCard, {
          assistantText: "Een zichtbaar bijschrift.",
          speechOutputError: "Service niet beschikbaar.",
          onClose: () => undefined,
        }),
      );

      expect(host.querySelector(".avatar-conversation-caption-status")).toBeNull();
      expect(host.querySelector(".avatar-conversation-caption")?.textContent).toBe("Een zichtbaar bijschrift.");
      expect(host.querySelector(".avatar-conversation-status")?.textContent)
        .toContain("Fout bij spraakweergave: Service niet beschikbaar.");

      m.render(host, null);
    });

    it("can read the visible assistant caption aloud on request", async () => {
      const host = document.createElement("div");
      document.body.append(host);
      const onSpeak = vi.fn(async () => undefined);

      m.render(
        host,
        m(AvatarConversationCard, {
          assistantText: "Je afspraak staat morgen om tien uur.",
          onSpeak,
          onStopSpeaking: () => undefined,
          onClose: () => undefined,
        }),
      );
      host.querySelector<HTMLButtonElement>(".avatar-conversation-speak")?.click();
      await vi.waitFor(() =>
        expect(onSpeak).toHaveBeenCalledWith(
          "Je afspraak staat morgen om tien uur.",
        ),
      );

      m.render(host, null);
    });

    it("reports read-aloud failures separately from microphone failures", async () => {
      const host = document.createElement("div");
      document.body.append(host);
      const onSpeechError = vi.fn();
      const onSpeechOutputError = vi.fn();

      m.render(
        host,
        m(AvatarConversationCard, {
          assistantText: "Je afspraak staat morgen om tien uur.",
          onSpeak: async () => {
            throw new Error("Piper is unavailable.");
          },
          onSpeechError,
          onSpeechOutputError,
          onClose: () => undefined,
        }),
      );
      host.querySelector<HTMLButtonElement>(".avatar-conversation-speak")?.click();
      await vi.waitFor(() => expect(onSpeechOutputError).toHaveBeenCalledOnce());

      expect(onSpeechOutputError).toHaveBeenCalledWith(
        expect.objectContaining({ message: "Piper is unavailable." }),
      );
      expect(onSpeechError).not.toHaveBeenCalled();

      m.render(host, null);
    });

    it("offers cancellation while speech is still being prepared", () => {
      const host = document.createElement("div");
      document.body.append(host);
      const onStopSpeaking = vi.fn();
      const onSpeak = vi.fn(async () => new Promise<void>(() => undefined));
      m.render(
        host,
        m(AvatarConversationCard, {
          assistantText: "Een bericht.",
          onSpeak,
          onStopSpeaking,
          onClose: () => undefined,
        }),
      );

      host.querySelector<HTMLButtonElement>(".avatar-conversation-speak")?.click();
      m.render(
        host,
        m(AvatarConversationCard, {
          assistantText: "Een bericht.",
          onSpeak,
          onStopSpeaking,
          speechOutputActive: true,
          onClose: () => undefined,
        }),
      );

      const button = host.querySelector<HTMLButtonElement>(
        ".avatar-conversation-speak",
      );
      expect(button?.textContent).toBe("Voorlezen stoppen");
      button?.click();
      expect(onStopSpeaking).toHaveBeenCalledOnce();

      m.render(host, null);
    });
  });
});
