// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createAttentionTargetRegistry,
  type AvatarController,
} from "@sodalis/avatar";
import { createAttentionManager } from "../avatar/AttentionManager.js";
import { createAvatarPresentationController } from "../avatar/AvatarPresentationController.js";
import type { CalendarEventInput, DesktopHost } from "@sodalis/desktop-host";
import { createAppIntegrationRegistry } from "@sodalis/app-sdk";
import { MockMailApplication } from "./MockMailApplication.js";
import { createDesktopAssistantActionRuntime } from "./createDesktopAssistantActions.js";

describe("desktop assistant actions", () => {
  afterEach(() => document.body.replaceChildren());

  it("confirms and preserves appointment duration, location, participants and notes", async () => {
    const calendar = {
      listEvents: vi.fn(async () => []),
      createEvent: vi.fn(async (value: CalendarEventInput) => ({ id: "1", revision: "a".repeat(64), ...value })),
      updateEvent: vi.fn(),
    };
    const attention = createAttentionManager({
      registry: createAttentionTargetRegistry(),
      presentation: createAvatarPresentationController({ storage: { getItem: () => null, setItem: vi.fn() } }),
      getAvatarController: () => undefined,
    });
    const actions = createDesktopAssistantActionRuntime({ attention, getHost: () => undefined, getCalendar: () => calendar });
    const fields = {
      title: "Bingo", date: "2026-12-14", time: "15:00", endTime: "16:00",
      location: "Teams", participants: "Anne", notes: "Neem een pen mee",
    };
    const result = await actions.invoke({ id: "calendar.create", arguments: fields });
    if (result.status !== "confirmation-required") throw new Error("Missing confirmation.");
    expect(result.pending.summary).not.toContain("{");
    expect(result.pending.summary).toContain("maandag 14 december 2026");
    expect(result.pending.confirmationPhrase).toBe("bevestig afspraak");
    for (const value of ["16:00", "Teams", "Anne", "Neem een pen mee"]) expect(result.pending.summary).toContain(value);
    expect(calendar.createEvent).not.toHaveBeenCalled();
    const confirmed = await actions.respondToConfirmation("Bevestig afspraak.");
    expect(confirmed?.message).toContain('"weekday":"maandag"');
    expect(calendar.createEvent).toHaveBeenCalledWith(expect.objectContaining({ ...fields, endDate: fields.date }));
    await expect(actions.invoke({ id: "calendar.create", arguments: { ...fields, endTime: "14:00" } })).rejects.toThrow();
    const overnight = await actions.invoke({ id: "calendar.create", arguments: {
      ...fields, time: "23:00", endDate: "2026-12-15", endTime: "00:30",
    } });
    expect(overnight.status).toBe("confirmation-required");
    if (overnight.status === "confirmation-required") actions.cancel(overnight.pending.id);
  });

  it("reads local appointments and requires confirmation for exact create and edit requests", async () => {
    const event = { id: "event-1", title: "Bingo", date: "2026-12-12", time: "15:00",
      endDate: "2026-12-12", endTime: "17:00", location: "Buurthuis", participants: "Anne",
      notes: "", reminder: false, revision: "a".repeat(64) };
    const calendar = {
      listEvents: vi.fn(async () => [event]),
      createEvent: vi.fn(async (value: CalendarEventInput) => ({ ...event, ...value })),
      updateEvent: vi.fn(async (_id: string, _revision: string, changes: Partial<CalendarEventInput>) => ({ ...event, ...changes })),
    };
    const attention = createAttentionManager({
      registry: createAttentionTargetRegistry(),
      presentation: createAvatarPresentationController({ storage: { getItem: () => null, setItem: vi.fn() } }),
      getAvatarController: () => undefined,
    });
    const actions = createDesktopAssistantActionRuntime({ attention, getHost: () => undefined, getCalendar: () => calendar });
    expect((await actions.invoke({ id: "calendar.read", arguments: { date: event.date } })).message).toContain(event.revision);
    const create = await actions.invoke({ id: "calendar.create", arguments: { title: "Bingo", date: event.date, time: event.time } });
    expect(create.status).toBe("confirmation-required");
    expect(calendar.createEvent).not.toHaveBeenCalled();
    if (create.status !== "confirmation-required") throw new Error("Missing confirmation.");
    expect(create.pending.summary).toContain("Bingo");
    await actions.confirm(create.pending.id);
    expect(calendar.createEvent).toHaveBeenCalledOnce();
    const edit = await actions.invoke({ id: "calendar.update", arguments: { eventId: event.id, eventTitle: event.title, revision: event.revision, time: "16:00" } });
    expect(edit.status).toBe("confirmation-required");
    if (edit.status !== "confirmation-required") throw new Error("Missing confirmation.");
    expect(edit.pending.summary).toContain("Bingo");
    expect(edit.pending.summary).toContain("16:00");
    expect(edit.pending.summary).not.toContain("{");
    expect(edit.pending.confirmationPhrase).toBe("bevestig afspraak");
    actions.cancel(edit.pending.id);
    expect(calendar.updateEvent).not.toHaveBeenCalled();
    const update = await actions.invoke({ id: "calendar.update", arguments: {
      eventId: event.id, eventTitle: event.title, revision: event.revision, endTime: "18:00", location: "Teams",
    } });
    if (update.status !== "confirmation-required") throw new Error("Missing confirmation.");
    await actions.confirm(update.pending.id);
    expect(calendar.updateEvent).toHaveBeenCalledWith(event.id, event.revision, { endTime: "18:00", location: "Teams" });
    const invalid = await actions.invoke({ id: "calendar.update", arguments: {
      eventId: event.id, eventTitle: event.title, revision: event.revision, time: "18:00",
    } });
    if (invalid.status !== "confirmation-required") throw new Error("Missing confirmation.");
    await expect(actions.confirm(invalid.pending.id)).rejects.toThrow("eindtijd");
    expect(calendar.updateEvent).toHaveBeenCalledOnce();
    await expect(actions.invoke({ id: "calendar.create", arguments: { title: "Test", date: "2026-02-30", time: "10:00" } }))
      .rejects.toThrow("geldige datum");
  });

  it("pages calendar data and reports stale edits after confirmation", async () => {
    const revision = "a".repeat(64);
    const events = Array.from({ length: 10 }, (_, i) => ({
      id: `event-${i}`, title: `Event ${i}`, date: "2026-12-12", time: "15:00",
      notes: "n".repeat(1800), reminder: false, revision,
    }));
    const calendar = {
      listEvents: vi.fn(async () => events),
      createEvent: vi.fn(),
      updateEvent: vi.fn(async () => { throw new Error("Calendar event changed; read it again before editing."); }),
    };
    const attention = createAttentionManager({
      registry: createAttentionTargetRegistry(),
      presentation: createAvatarPresentationController({ storage: { getItem: () => null, setItem: vi.fn() } }),
      getAvatarController: () => undefined,
    });
    const actions = createDesktopAssistantActionRuntime({ attention, getHost: () => undefined, getCalendar: () => calendar });
    const first = await actions.invoke({ id: "calendar.read", arguments: {} });
    expect(JSON.parse(first.message)).toMatchObject({ hasMore: true, nextOffset: 8 });
    expect(JSON.parse((await actions.invoke({ id: "calendar.read", arguments: { offset: 8 } })).message).events).toHaveLength(2);
    const detail = JSON.parse((await actions.invoke({ id: "calendar.read", arguments: { eventId: "event-0" } })).message);
    expect(detail.event.notes).toHaveLength(600);
    expect(detail.notesHasMore).toBe(true);
    const rest = JSON.parse((await actions.invoke({ id: "calendar.read", arguments: { eventId: "event-0", notesOffset: detail.nextNotesOffset } })).message);
    expect(rest.event.notes).toHaveLength(600);
    expect(rest.notesHasMore).toBe(true);
    const last = JSON.parse((await actions.invoke({ id: "calendar.read", arguments: { eventId: "event-0", notesOffset: rest.nextNotesOffset } })).message);
    expect(last.event.notes).toHaveLength(600);
    expect(last.notesHasMore).toBe(false);
    const pending = await actions.invoke({ id: "calendar.update", arguments: { eventId: "event-0", eventTitle: "Event 0", revision, time: "16:00" } });
    if (pending.status !== "confirmation-required") throw new Error("Missing confirmation.");
    await expect(actions.confirm(pending.pending.id)).rejects.toThrow("Calendar event changed");
  });

  it("exposes registered first-party actions only while their app is focused", async () => {
    let focused: string | undefined;
    const attention = createAttentionManager({
      registry: createAttentionTargetRegistry(),
      presentation: createAvatarPresentationController({
        storage: { getItem: () => null, setItem: vi.fn() },
      }),
      getAvatarController: () => undefined,
    });
    const integrations = createAppIntegrationRegistry({
      attention, getFocusedAppId: () => focused, getHost: () => undefined,
    });
    integrations.register({
      id: "sample-notes", name: "Sample Notes",
      actions: [{
        id: "sample-notes.read", description: "Read sample notes.",
        risk: "read", requiresConfirmation: false,
        inputSchema: { type: "object", properties: {} },
        execute: () => "A sample note.",
      }],
    });
    const actions = createDesktopAssistantActionRuntime({
      attention, getHost: () => undefined, integrations,
    });
    expect(actions.getAvailableActions().some((item) => item.id === "sample-notes.read")).toBe(false);
    focused = "sample-notes";
    expect(actions.getAvailableActions().some((item) => item.id === "sample-notes.read")).toBe(true);
    expect((await actions.invoke({
      id: "sample-notes.read", arguments: {},
    })).message).toBe("A sample note.");
    focused = undefined;
    await expect(actions.invoke({
      id: "sample-notes.read", arguments: {},
    })).rejects.toThrow("not available");
  });

  it("provides semantic mock Mail list, search, open, read, and draft actions", async () => {
    const mail = new MockMailApplication();
    const attention = createAttentionManager({
      registry: createAttentionTargetRegistry(),
      presentation: createAvatarPresentationController({
        storage: { getItem: () => null, setItem: vi.fn() },
      }),
      getAvatarController: () => undefined,
    });

    const actions = createDesktopAssistantActionRuntime({
      getHost: () => undefined,
      attention,
      mail,
    });

    const list = await actions.invoke({
      id: "mail.list-messages",
      arguments: {},
    });
    const search = await actions.invoke({
      id: "mail.search-messages",
      arguments: { query: "invoice" },
    });
    const open = await actions.invoke({
      id: "mail.open-message",
      arguments: { messageId: "mail-anne-project" },
    });
    const select = await actions.invoke({
      id: "mail.select-message",
      arguments: { messageId: "mail-anne-project" },
    });
    const read = await actions.invoke({
      id: "mail.read-message",
      arguments: { messageId: "mail-anne-project" },
    });
    const draft = await actions.invoke({
      id: "mail.create-draft",
      arguments: {
        to: "anne@example.test",
        subject: "Thursday",
        body: "Can we meet Thursday?",
      },
    });

    expect(list.message).toContain("mail-anne-project");
    expect(search.message).toContain("Your sample invoice");
    expect(open.message).toContain("Opened");
    expect(select.message).toContain("Selected");
    expect(read.message).toContain("review the project timeline");
    expect(draft.message).toContain("Created draft draft-1");
    expect(mail.getDrafts()).toHaveLength(1);
    expect(mail.getSentMessages()).toHaveLength(0);
  });

  it("opens the visible demo mail before reading or creating a draft", async () => {
    const mail = new MockMailApplication();
    const showMail = vi.fn(async () => {});
    const attention = createAttentionManager({
      registry: createAttentionTargetRegistry(),
      presentation: createAvatarPresentationController({ storage: { getItem: () => null, setItem: vi.fn() } }),
      getAvatarController: () => undefined,
    });
    const actions = createDesktopAssistantActionRuntime({ getHost: () => undefined, attention, mail, showMail });
    await actions.invoke({ id: "mail.read-message", arguments: { messageId: "mail-anne-project" } });
    expect(showMail).toHaveBeenCalledOnce();
    expect(mail.getSelectedMessageId()).toBe("mail-anne-project");
    await actions.invoke({ id: "mail.create-draft", arguments: { to: "anne@example.test", subject: "Demo", body: "Hallo" } });
    expect(showMail).toHaveBeenCalledTimes(2);
    expect(mail.getDrafts()[0]?.body).toBe("Hallo");
  });

  it("requires confirmation before mock send and invalidates stale confirmations", async () => {
    const mail = new MockMailApplication();
    const attention = createAttentionManager({
      registry: createAttentionTargetRegistry(),
      presentation: createAvatarPresentationController({
        storage: { getItem: () => null, setItem: vi.fn() },
      }),
      getAvatarController: () => undefined,
    });
    const actions = createDesktopAssistantActionRuntime({
      getHost: () => undefined,
      attention,
      mail,
    });
    const arguments_ = {
      to: "anne@example.test",
      subject: "Thursday",
      body: "Can we meet Thursday?",
    };

    const pending = await actions.invoke({
      id: "mail.send",
      arguments: arguments_,
    });
    if (pending.status !== "confirmation-required") {
      throw new Error("Mock send should require confirmation.");
    }
    expect(mail.getSentMessages()).toHaveLength(0);

    await actions.respondToConfirmation("yes");
    await expect(actions.confirm(pending.pending.id)).rejects.toThrow(
      "No matching action confirmation is pending.",
    );
    expect(mail.getSentMessages()).toHaveLength(0);

    const nextPending = await actions.invoke({
      id: "mail.send",
      arguments: arguments_,
    });
    if (nextPending.status !== "confirmation-required") {
      throw new Error("Mock send should require confirmation.");
    }
    await expect(actions.respondToConfirmation("confirm send")).resolves.toMatchObject({
      status: "completed",
      message: expect.stringContaining("Sent mock message"),
    });
    expect(mail.getSentMessages()).toEqual([
      { id: "sent-1", ...arguments_ },
    ]);
  });

  it("discovers visible semantic targets and opens only trusted desktop apps", async () => {
    const registry = createAttentionTargetRegistry();
    const element = document.createElement("button");
    document.body.append(element);
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue(
      new DOMRect(20, 30, 100, 40),
    );
    registry.register({
      id: "mail.reply",
      appId: "mail",
      element,
      role: "button",
      label: "Reply",
    });
    const controller: AvatarController = {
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
    };
    const attention = createAttentionManager({
      registry,
      presentation: createAvatarPresentationController({
        storage: { getItem: () => null, setItem: vi.fn() },
      }),
      getAvatarController: () => controller,
    });
    const host: DesktopHost = {
      listApplications: async () => [
        { id: "mail", title: "Mail", category: "Productivity" },
      ],
      getCurrentAppContext: async () => undefined,
      openApplication: vi.fn(async () => undefined),
    };
    const actions = createDesktopAssistantActionRuntime({
      getHost: () => host,
      attention,
    });

    expect(
      actions.getAvailableActions().find((action) => action.id === "desktop.focus-target")
        ?.inputSchema.properties.targetId?.enum,
    ).toEqual(["mail.reply"]);
    await expect(
      actions.invoke({
        id: "desktop.focus-target",
        arguments: { targetId: "mail.reply" },
      }),
    ).resolves.toMatchObject({ status: "completed" });
    expect(controller.lookAt).toHaveBeenCalledWith({
      type: "ui-element",
      id: "mail.reply",
    });
    await actions.invoke({
      id: "desktop.open-app",
      arguments: { appId: "mail" },
    });
    expect(host.openApplication).toHaveBeenCalledWith("mail");
    await expect(
      actions.invoke({
        id: "desktop.open-app",
        arguments: { appId: "untrusted" },
      }),
    ).rejects.toThrow('Application "untrusted" is not available.');
  });

  it("bounds discovered target descriptions to the assistant request limits", () => {
    const registry = createAttentionTargetRegistry();
    const elements: HTMLButtonElement[] = [];
    for (let index = 0; index < 20; index += 1) {
      const element = document.createElement("button");
      elements.push(element);
      document.body.append(element);
      vi.spyOn(element, "getBoundingClientRect").mockReturnValue(
        new DOMRect(20, 30, 100, 40),
      );
      registry.register({
        id: `mail.action-${index}`,
        appId: "mail",
        element,
        role: "button",
        label: `Reply action ${index} ${"with a long label ".repeat(10)}`.trimEnd(),
      });
    }
    const attention = createAttentionManager({
      registry,
      presentation: createAvatarPresentationController({
        storage: { getItem: () => null, setItem: vi.fn() },
      }),
      getAvatarController: () => undefined,
    });
    const actions = createDesktopAssistantActionRuntime({
      getHost: () => undefined,
      attention,
    });

    const focus = actions
      .getAvailableActions()
      .find((action) => action.id === "desktop.focus-target");
    const description = focus?.description ?? "";
    const targetIds = focus?.inputSchema.properties.targetId?.enum;

    expect(description.length).toBeLessThanOrEqual(950);
    expect(Array.isArray(targetIds)).toBe(true);
    expect(targetIds).toEqual(expect.arrayContaining(["mail.action-0"]));
    expect(targetIds?.length).toBeLessThan(elements.length);
    for (const targetId of targetIds ?? []) {
      expect(description).toContain(targetId);
    }
  });
});
