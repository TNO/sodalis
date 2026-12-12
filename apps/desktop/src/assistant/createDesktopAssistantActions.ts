import {
  createAssistantActionRuntime,
  type AppActionDefinition,
  type AppActionInputProperty,
  type AppActionInputSchema,
  type AssistantActionRuntime,
} from "@sodalis/assistant";
import type { CalendarEventInput, DesktopCalendar, DesktopHost } from "@sodalis/desktop-host";
import type { createAppIntegrationRegistry } from "@sodalis/app-sdk";
import type { AttentionManager } from "../avatar/AttentionManager.js";
import { MockMailApplication } from "./MockMailApplication.js";

interface DesktopAssistantActionsOptions {
  readonly getHost: () => DesktopHost | undefined;
  readonly attention: AttentionManager;
  readonly mail?: MockMailApplication;
  readonly showMail?: () => Promise<void>;
  readonly integrations?: Pick<ReturnType<typeof createAppIntegrationRegistry>, "getAvailableActions">;
  readonly getCalendar?: () => DesktopCalendar | undefined;
}

function objectSchema(
  properties: Record<string, AppActionInputProperty> = {},
  required: readonly string[] = [],
): AppActionInputSchema {
  return {
    type: "object",
    properties,
    required,
    additionalProperties: false,
  };
}

function stringProperty(
  description: string,
  maxLength = 500,
): AppActionInputProperty {
  return { type: "string", description, maxLength };
}

function stringArgument(
  arguments_: Readonly<Record<string, unknown>>,
  name: string,
): string {
  const value = arguments_[name];
  if (typeof value !== "string") {
    throw new TypeError(`Action argument "${name}" must be text.`);
  }
  return value;
}

function calendarChanges(args: Readonly<Record<string, unknown>>): Partial<CalendarEventInput> {
  const changes: { title?: string; date?: string; time?: string; endDate?: string; endTime?: string;
    location?: string; participants?: string; notes?: string; reminder?: boolean } = {};
  if ("title" in args) {
    const title = stringArgument(args, "title").trim();
    if (!title) throw new Error("Een afspraak moet een titel hebben.");
    changes.title = title;
  }
  for (const key of ["date", "endDate"] as const) {
    if (!(key in args)) continue;
    const date = stringArgument(args, key);
    const parsed = new Date(`${date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
      throw new Error("Kies een geldige datum (JJJJ-MM-DD).");
    }
    changes[key] = date;
  }
  for (const key of ["time", "endTime"] as const) {
    if (!(key in args)) continue;
    const time = stringArgument(args, key);
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("Kies een geldige tijd (UU:MM).");
    changes[key] = time;
  }
  for (const key of ["location", "participants"] as const) {
    if (key in args) changes[key] = stringArgument(args, key);
  }
  if ("notes" in args) changes.notes = stringArgument(args, "notes");
  if ("reminder" in args) {
    if (typeof args.reminder !== "boolean") throw new Error("Herinnering moet aan of uit zijn.");
    changes.reminder = args.reminder;
  }
  return changes;
}

function validateCalendarInterval(event: Pick<CalendarEventInput, "date" | "time" | "endDate" | "endTime">): void {
  if (Boolean(event.endDate) !== Boolean(event.endTime)) throw new Error("Geef zowel de einddatum als eindtijd op.");
  if (event.endDate && event.endTime && `${event.endDate}T${event.endTime}` <= `${event.date}T${event.time}`) {
    throw new Error("De eindtijd moet na het begin liggen.");
  }
}

function calendarCreateInput(args: Readonly<Record<string, unknown>>): CalendarEventInput {
  const changes = calendarChanges(args);
  if (!changes.title || !changes.date || !changes.time) throw new Error("Titel, datum en tijd zijn verplicht.");
  const event: CalendarEventInput = {
    ...changes, title: changes.title, date: changes.date, time: changes.time,
    ...(changes.endTime && !changes.endDate ? { endDate: changes.date } : {}),
    notes: changes.notes ?? "", reminder: changes.reminder ?? false,
  };
  validateCalendarInterval(event);
  return event;
}

function calendarSummary(event: Partial<CalendarEventInput>): string {
  const date = (value: string) => new Intl.DateTimeFormat("nl-NL", {
    weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00Z`));
  const fields: string[] = [];
  if (event.title !== undefined) fields.push(`Onderwerp: ${event.title}`);
  if (event.date !== undefined) fields.push(`Datum: ${date(event.date)}`);
  if (event.time !== undefined) fields.push(`Begintijd: ${event.time}`);
  if (event.endDate !== undefined) fields.push(`Einddatum: ${date(event.endDate)}`);
  if (event.endTime !== undefined) fields.push(`Eindtijd: ${event.endTime}`);
  if (event.location !== undefined) fields.push(`Locatie: ${event.location || "geen"}`);
  if (event.participants !== undefined) fields.push(`Met: ${event.participants || "niemand opgegeven"}`);
  if (event.notes !== undefined) fields.push(`Aantekeningen: ${event.notes || "geen"}`);
  if (event.reminder !== undefined) fields.push(`Herinnering: ${event.reminder ? "aan" : "uit"}`);
  return fields.join("\n");
}

const calendarFields = {
  title: stringProperty("Event title.", 150),
  date: stringProperty("Local calendar date in YYYY-MM-DD format.", 10),
  time: stringProperty("Local time in HH:MM format.", 5),
  endDate: stringProperty("Local end date in YYYY-MM-DD format; defaults to the start date when creating an event.", 10),
  endTime: stringProperty("Local end time in HH:MM format.", 5),
  location: stringProperty("Location or online meeting details, as supplied by the user.", 500),
  participants: stringProperty("Participant names, as supplied by the user. No invitations are sent.", 500),
  notes: stringProperty("Event notes.", 2000),
  reminder: { type: "boolean" as const, description: "Whether the local reminder is enabled." },
};

function messageSummary(
  messages: readonly {
    id: string;
    from: string;
    subject: string;
    receivedAt: string;
  }[],
): string {
  if (!messages.length) return "No messages found.";
  return messages
    .slice(0, 5)
    .map(
      (message) =>
        `${message.id} — ${message.subject} — ${message.from} — ${message.receivedAt}`,
    )
    .join("\n");
}

export function createDesktopAssistantActionRuntime(
  options: DesktopAssistantActionsOptions,
): AssistantActionRuntime {
  const mail = options.mail ?? new MockMailApplication();
  const definitions = (): readonly AppActionDefinition[] => {
    const host = options.getHost();
    const targets: ReturnType<AttentionManager["listTargets"]> = [];
    const targetDescriptions: string[] = [];
    let targetDescriptionLength =
      "Highlight and direct the avatar toward a visible semantic target. Available targets: ."
        .length;
    const targetCandidates = options.attention
      .listTargets()
      .filter((target) => target.id.length <= 128)
      .slice(0, 32);
    for (const target of targetCandidates) {
      const label =
        target.label.length > 80
          ? `${target.label.slice(0, 77)}...`
          : target.label;
      const entry = `${target.id} (${label})`;
      const separatorLength = targetDescriptions.length ? 2 : 0;
      if (targetDescriptionLength + separatorLength + entry.length > 950) {
        continue;
      }
      targets.push(target);
      targetDescriptions.push(entry);
      targetDescriptionLength += separatorLength + entry.length;
    }
    const actions: AppActionDefinition[] = [
      {
        id: "mail.list-messages",
        description: "List the most recent messages in the deterministic mock Mail app.",
        risk: "read",
        requiresConfirmation: false,
        inputSchema: objectSchema(),
        execute: async () => {
          await options.showMail?.();
          return messageSummary(mail.listMessages());
        },
      },
      {
        id: "mail.search-messages",
        description: "Search mock Mail by message text, sender, or subject.",
        risk: "read",
        requiresConfirmation: false,
        inputSchema: objectSchema(
          { query: stringProperty("Text to search for.", 200) },
          ["query"],
        ),
        execute: async (args) => {
          await options.showMail?.();
          return messageSummary(mail.searchMessages(stringArgument(args, "query")));
        },
      },
      {
        id: "mail.open-message",
        description: "Open a mock Mail message by its semantic message ID.",
        risk: "navigate",
        requiresConfirmation: false,
        inputSchema: objectSchema(
          { messageId: stringProperty("Semantic message ID.", 128) },
          ["messageId"],
        ),
        execute: async (args) => {
          await options.showMail?.();
          const message = mail.openMessage(stringArgument(args, "messageId"));
          return `Opened "${message.subject}" from ${message.from}.`;
        },
      },
      {
        id: "mail.select-message",
        description: "Select a mock Mail message by its semantic message ID.",
        risk: "navigate",
        requiresConfirmation: false,
        inputSchema: objectSchema(
          { messageId: stringProperty("Semantic message ID.", 128) },
          ["messageId"],
        ),
        execute: async (args) => {
          await options.showMail?.();
          const message = mail.selectMessage(stringArgument(args, "messageId"));
          return `Selected "${message.subject}".`;
        },
      },
      {
        id: "mail.read-message",
        description: "Read the semantic content of a mock Mail message.",
        risk: "read",
        requiresConfirmation: false,
        inputSchema: objectSchema(
          { messageId: stringProperty("Semantic message ID.", 128) },
          ["messageId"],
        ),
        execute: async (args) => {
          await options.showMail?.();
          const message = mail.openMessage(stringArgument(args, "messageId"));
          return `From: ${message.from} <${message.fromAddress}>\nSubject: ${message.subject}\n${message.body}`;
        },
      },
      {
        id: "mail.create-draft",
        description: "Create a local mock Mail draft without sending it.",
        risk: "draft",
        requiresConfirmation: false,
        inputSchema: objectSchema(
          {
            to: stringProperty("Recipient address.", 200),
            subject: stringProperty("Draft subject.", 300),
            body: stringProperty("Draft message body.", 8_000),
          },
          ["to", "subject", "body"],
        ),
        execute: async (args) => {
          await options.showMail?.();
          const draft = mail.createDraft({
            to: stringArgument(args, "to"),
            subject: stringArgument(args, "subject"),
            body: stringArgument(args, "body"),
          });
          return `Created draft ${draft.id} for ${draft.to}: "${draft.subject}".`;
        },
      },
      {
        id: "mail.send",
        description: "Send a message through the mock Mail app.",
        risk: "external-effect",
        requiresConfirmation: true,
        inputSchema: objectSchema(
          {
            to: stringProperty("Recipient address.", 200),
            subject: stringProperty("Message subject.", 300),
            body: stringProperty("Message body.", 8_000),
          },
          ["to", "subject", "body"],
        ),
        confirmationPhrase: "confirm send",
        confirmationSummary: (args) =>
          `Send a message to ${stringArgument(args, "to")} with subject "${stringArgument(args, "subject")}" and body:\n${stringArgument(args, "body")}`,
        execute: (args) => {
          const sent = mail.send({
            to: stringArgument(args, "to"),
            subject: stringArgument(args, "subject"),
            body: stringArgument(args, "body"),
          });
          return `Sent mock message ${sent.id} to ${sent.to}: "${sent.subject}".`;
        },
      },
    ];
    if (host) {
      actions.push({
        id: "desktop.open-app",
        description: "Open a trusted built-in desktop application by its app ID.",
        risk: "navigate",
        requiresConfirmation: false,
        inputSchema: objectSchema(
          { appId: stringProperty("Trusted built-in app ID.", 128) },
          ["appId"],
        ),
        execute: async (args) => {
          const appId = stringArgument(args, "appId");
          const available = await host.listApplications();
          const app = available.find((item) => item.id === appId);
          if (!app) throw new Error(`Application "${appId}" is not available.`);
          await host.openApplication(appId);
          return `Opened ${app.title}.`;
        },
      });
    }
    const calendar = options.getCalendar?.();
    if (calendar) {
      actions.push(
        {
          id: "calendar.read",
          description: "Read local Aster calendar events, optionally filtered by date or event ID. This is separate from the read-only Home Simulator agenda.",
          risk: "read",
          requiresConfirmation: false,
          inputSchema: objectSchema({
            date: calendarFields.date,
            eventId: stringProperty("Exact event ID.", 128),
            offset: { type: "number", description: "Event-page offset (8 events per page)." },
            notesOffset: { type: "number", description: "Notes offset for an exact event ID (600 characters per page)." },
          }),
          execute: async (args) => {
            const date = "date" in args ? calendarChanges({ date: args.date }).date : undefined;
            const id = "eventId" in args ? stringArgument(args, "eventId") : undefined;
            const offset = args.offset ?? 0;
            const notesOffset = args.notesOffset ?? 0;
            if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0 ||
                typeof notesOffset !== "number" || !Number.isSafeInteger(notesOffset) || notesOffset < 0 || (!id && notesOffset)) {
              throw new Error("Ongeldige agendapaginering.");
            }
            const events = (await calendar.listEvents()).filter((event) => (!date || event.date === date) && (!id || event.id === id));
            if (id) {
              const event = events.find((item) => item.id === id);
              if (!event) throw new Error("Afspraak niet gevonden.");
              const notes = event.notes.slice(notesOffset, notesOffset + 600);
              return JSON.stringify({ event: { ...event, notes }, notesOffset,
                notesHasMore: notesOffset + notes.length < event.notes.length,
                nextNotesOffset: notesOffset + notes.length });
            }
            const page = events.slice(offset, offset + 8).map(({ notes: _notes, location: _location, participants: _participants, ...event }) => event);
            return JSON.stringify({ events: page, hasMore: offset + page.length < events.length, nextOffset: offset + page.length });
          },
        },
        {
          id: "calendar.create",
          description: "Create an event in the local Aster calendar after user confirmation.",
          risk: "external-effect",
          requiresConfirmation: true,
          inputSchema: objectSchema(calendarFields, ["title", "date", "time"]),
          confirmationPhrase: "bevestig afspraak",
          confirmationSummary: (args) => `Afspraak toevoegen:\n${calendarSummary(calendarCreateInput(args))}`,
          execute: async (args) => {
            const { notes: _notes, ...event } = await calendar.createEvent(calendarCreateInput(args));
            const weekday = new Intl.DateTimeFormat("nl-NL", { weekday: "long", timeZone: "UTC" })
              .format(new Date(`${event.date}T00:00:00Z`));
            return JSON.stringify({ ...event, weekday });
          },
        },
        {
          id: "calendar.update",
          description: "Edit an Aster calendar event after confirmation. Read the event first and supply its exact revision; stale revisions are rejected.",
          risk: "external-effect",
          requiresConfirmation: true,
          inputSchema: objectSchema({
            eventId: stringProperty("Exact event ID.", 128),
            eventTitle: stringProperty("Current event title returned by calendar.read.", 150),
            revision: stringProperty("Revision returned by calendar.read.", 64),
            ...calendarFields,
          }, ["eventId", "eventTitle", "revision"]),
          confirmationPhrase: "bevestig afspraak",
          confirmationSummary: (args) => {
            const changes = calendarChanges(args);
            if (!Object.keys(changes).length) throw new Error("Geef minimaal één wijziging op.");
            return `Afspraak "${stringArgument(args, "eventTitle")}" (${stringArgument(args, "eventId")}) wijzigen:\n${calendarSummary(changes)}`;
          },
          execute: async (args) => {
            const changes = calendarChanges(args);
            if (!Object.keys(changes).length) throw new Error("Geef minimaal één wijziging op.");
            const event = (await calendar.listEvents()).find((item) => item.id === stringArgument(args, "eventId"));
            if (!event || event.title !== stringArgument(args, "eventTitle")) {
              throw new Error("De afspraak is gewijzigd of niet gevonden. Lees de agenda opnieuw.");
            }
            validateCalendarInterval({ ...event, ...changes });
            const { notes: _notes, ...updated } = await calendar.updateEvent(
              stringArgument(args, "eventId"), stringArgument(args, "revision"), changes,
            );
            return JSON.stringify(updated);
          },
        },
      );
    }
    if (targets.length) {
      const targetIds = targets.map((target) => target.id);
      actions.push({
        id: "desktop.focus-target",
        description: `Highlight and direct the avatar toward a visible semantic target. Available targets: ${targetDescriptions.join("; ")}.`,
        risk: "navigate",
        requiresConfirmation: false,
        inputSchema: objectSchema(
          {
            targetId: {
              ...stringProperty("Currently visible semantic UI target ID.", 128),
              enum: targetIds,
            },
          },
          ["targetId"],
        ),
        execute: (args) => {
          const targetId = stringArgument(args, "targetId");
          const target = options.attention.resolve(targetId);
          if (!target?.visible) {
            throw new Error(`Attention target "${targetId}" is not visible.`);
          }
          options.attention.focus(targetId);
          return `Focused ${target.label}.`;
        },
      });
    }
    return [...actions, ...(options.integrations?.getAvailableActions() ?? [])];
  };
  return createAssistantActionRuntime(definitions);
}
