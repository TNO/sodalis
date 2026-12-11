// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { TextEncoder } from "node:util";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import type { CalendarEvent, CalendarEventInput } from "@sodalis/desktop-host";

it("preserves appointment details through calendar creation and the existing edit dialog", async () => {
  const registrations = new Map<string, { mount: (window: unknown, options: object) => Promise<void> }>();
  const saved = new Map<string, unknown>();
  const dialog = vi.fn(async ({ extra }: { extra: HTMLElement }) => {
    const location = extra.querySelector<HTMLInputElement>('[aria-label="Location"]');
    if (!location) throw new Error("Missing location field");
    location.value = "Buurthuis";
    return "Bingo aangepast";
  });
  const runtime = {
    $: () => null,
    esc: String,
    uid: () => "event-1",
    icon: () => "",
    guard: <T>(fn: T) => fn,
    register: (id: string, app: { mount: (window: unknown, options: object) => Promise<void> }) => registrations.set(id, app),
    db: {
      get: async (key: string) => saved.get(key),
      set: async (key: string, value: unknown) => { saved.set(key, structuredClone(value)); },
    },
    emit: vi.fn(),
    dialog,
    el: (tag: string, attrs: Record<string, unknown>, ...children: Node[]) => {
      const element = document.createElement(tag);
      for (const [key, value] of Object.entries(attrs)) {
        if (key === "text") element.textContent = String(value);
        else if (key === "html") element.innerHTML = String(value);
        else if (key === "onclick") element.onclick = value as GlobalEventHandlers["onclick"];
        else if (key === "value") (element as HTMLInputElement).value = String(value);
        else if (key === "checked") (element as HTMLInputElement).checked = Boolean(value);
        else element.setAttribute(key, String(value));
      }
      element.append(...children);
      return element;
    },
  };
  runInNewContext(readFileSync(resolve("public/aster/src/apps-tools.js"), "utf8"), {
    Aster: runtime, crypto: webcrypto, TextEncoder,
  });
  const calendar = {
    body: document.createElement("div"),
    listCalendarEvents: undefined as unknown as () => Promise<CalendarEvent[]>,
    createCalendarEvent: undefined as unknown as (input: CalendarEventInput) => Promise<CalendarEvent>,
    navigate: undefined as unknown as (date: string) => void,
  };
  await registrations.get("calendar")!.mount(calendar, {});
  const input = {
    title: "Bingo", date: "2026-12-12", time: "15:00", endDate: "2026-12-12", endTime: "16:00",
    location: "Teams", participants: "Anne", notes: "Pen meenemen", reminder: false,
  };
  const created = await calendar.createCalendarEvent(input);
  calendar.navigate(input.date);
  expect(calendar.body.textContent).toContain("16:00");
  expect(calendar.body.textContent).toContain("Teams");
  expect(calendar.body.textContent).toContain("Anne");
  const edit = [...calendar.body.querySelectorAll("button")].find((button) => button.textContent === "Edit")!;
  edit.click();
  await vi.waitFor(() => expect(dialog).toHaveBeenCalledOnce());
  await vi.waitFor(async () => expect((await calendar.listCalendarEvents())[0]?.title).toBe("Bingo aangepast"));
  const updated = (await calendar.listCalendarEvents())[0]!;
  expect(updated).toMatchObject({ ...input, title: "Bingo aangepast", location: "Buurthuis" });
  expect(updated.revision).not.toBe(created.revision);
  const reloaded = { ...calendar, body: document.createElement("div") };
  await registrations.get("calendar")!.mount(reloaded, {});
  expect((await reloaded.listCalendarEvents())[0]).toMatchObject(updated);
});

it("restores extended and older appointments from a backup without partial writes for invalid details", async () => {
  const saved = new Map<string, unknown>();
  const extended = {
    title: "Bingo", date: "2026-12-12", time: "15:00", endDate: "2026-12-12",
    endTime: "16:00", location: "Teams", participants: "Anne", notes: "Pen", reminder: false,
  };
  const legacy = { title: "Oud", date: "2026-12-13", time: "10:00", notes: "", reminder: false };
  let backup = { format: "aster-desktop-backup", version: 1, files: [], calendarEvents: [extended, legacy] };
  const batch = vi.fn();
  const runtime: {
    importBackup?: () => Promise<void>;
    [key: string]: unknown;
  } = {
    register: vi.fn(),
    readFile: async () => [{ size: 100, text: async () => JSON.stringify(backup) }],
    uid: () => "restored",
    confirm: async () => true,
    fs: {},
    db: { batch, set: async (key: string, value: unknown) => { saved.set(key, value); } },
    appLibrary: { restore: vi.fn() },
    emit: vi.fn(),
    notify: vi.fn(),
  };
  runInNewContext(readFileSync(resolve("public/aster/src/apps-system.js"), "utf8"), { Aster: runtime });
  await runtime.importBackup!();
  expect(saved.get("calendarEvents")).toEqual([
    expect.objectContaining(extended),
    expect.objectContaining(legacy),
  ]);
  batch.mockClear();
  const invalidExtended = { ...extended, endDate: "2026-02-30" };
  backup = { ...backup, calendarEvents: [invalidExtended] };
  await expect(runtime.importBackup!()).rejects.toThrow("invalid calendar end date or time");
  expect(batch).not.toHaveBeenCalled();
});
