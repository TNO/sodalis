import { afterEach, describe, expect, it, vi } from "vitest";
import { createAsterCalendar, createAsterDesktopHost, registerAsterDemoMailApp, registerAsterDiagnosticsApp, type CalendarEventInput } from "./index.js";

describe("Aster desktop host", () => {
  let iframe: HTMLIFrameElement | undefined;

  afterEach(() => {
    iframe?.remove();
    iframe = undefined;
  });

  function connect(runtime: object) {
    iframe = document.createElement("iframe");
    document.body.append(iframe);
    Object.defineProperty(iframe.contentWindow, "Aster", { value: runtime });
    return createAsterDesktopHost(iframe);
  }

  it("uses only the explicit Calendar window capabilities", async () => {
    const listCalendarEvents = vi.fn(async () => []);
    const createCalendarEvent = vi.fn(async (value: CalendarEventInput) => ({ id: "1", revision: "a".repeat(64), ...value }));
    const updateCalendarEvent = vi.fn(async (_id: string, _revision: string, changes: Partial<CalendarEventInput>) => ({ id: "1", revision: "b".repeat(64), ...changes }));
    const openApp = vi.fn(() => ({ ready: Promise.resolve(), listCalendarEvents, createCalendarEvent, updateCalendarEvent }));
    connect({ booted: true, ready: Promise.resolve(), apps: new Map([["calendar", { id: "calendar" }]]), openApp });
    const calendar = createAsterCalendar(iframe!);
    await expect(calendar.listEvents()).resolves.toEqual([]);
    await calendar.createEvent({ title: "Test", date: "2026-12-12", time: "15:00", notes: "", reminder: false });
    await calendar.updateEvent("1", "a".repeat(64), { time: "16:00" });
    expect(openApp).toHaveBeenCalledWith("calendar");
    expect(createCalendarEvent).toHaveBeenCalledOnce();
    expect(updateCalendarEvent).toHaveBeenCalledWith("1", "a".repeat(64), { time: "16:00" });
  });

  it("places Aster notifications above the companion without exposing their content", async () => {
    const host = connect({
      booted: true, ready: Promise.resolve(), apps: new Map(), openApp: vi.fn(),
    });

    await host.listApplications();
    const styles = iframe!.contentDocument!.querySelectorAll("#sodalis-notification-placement");
    expect(styles).toHaveLength(1);
    expect(styles[0]?.textContent).toContain("top: 16px");
    expect(styles[0]?.textContent).toContain("bottom: auto");
    expect(styles[0]?.textContent).toContain("left: 16px");
    createAsterDesktopHost(iframe!);
    expect(iframe!.contentDocument!.querySelectorAll("#sodalis-notification-placement")).toHaveLength(1);
  });

  it("removes Aster focus outlines while retaining keyboard focus", () => {
    connect({ booted: true, ready: Promise.resolve(), apps: new Map(), openApp: vi.fn() });
    const doc = iframe!.contentDocument!;
    const input = doc.createElement("input");
    doc.body.append(input);
    input.focus();
    expect(doc.activeElement).toBe(input);
    expect(iframe!.contentWindow!.getComputedStyle(input).outline).toBe("none");
    createAsterDesktopHost(iframe!);
    expect(doc.querySelectorAll("#sodalis-focus-appearance")).toHaveLength(1);
  });

  it("lists only visible built-in applications", async () => {
    const host = connect({
      booted: true,
      ready: Promise.resolve(),
      apps: new Map([
        ["mail", { id: "mail", title: "Mail", category: "Productivity" }],
        ["settings", { id: "settings", title: "Settings", hidden: true }],
        ["web", { id: "web", title: "Untrusted web app", webApp: true }],
        ["system", { id: "system", title: "System feature", systemFeature: true }],
        ["custom", { id: "custom", title: "Imported app", custom: true }],
      ]),
      openApp: vi.fn(),
    });

    await expect(host.listApplications()).resolves.toEqual([
      { id: "mail", title: "Mail", category: "Productivity" },
    ]);
  });

  it("registers diagnostics for the user without exposing it as an assistant app", async () => {
    const apps = new Map<string, object>();
    let app: { mount: (window: { body: HTMLElement; addCleanup: (fn: () => void) => void }) => void } | undefined;
    const host = connect({
      booted: true, ready: Promise.resolve(), apps, openApp: vi.fn(),
      register: (id: string, value: typeof app) => { app = value; apps.set(id, { id, ...value }); },
    });

    const cleanup = vi.fn();
    const mount = vi.fn(() => cleanup);
    await registerAsterDiagnosticsApp(iframe!, mount);
    await registerAsterDiagnosticsApp(iframe!, mount);
    expect(await host.listApplications()).toEqual([]);
    await expect(host.openApplication("sodalis-diagnostics")).rejects.toThrow("not available");
    const body = document.createElement("div");
    let onClose: (() => void) | undefined;
    app!.mount({ body, addCleanup: (fn) => { onClose = fn; } });
    expect(mount).toHaveBeenCalledWith(body);
    onClose!();
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it("registers and opens only the Sodalis-owned demo mail surface", async () => {
    const apps = new Map<string, object>();
    let app: { mount: (window: { body: HTMLElement; addCleanup: (fn: () => void) => void }) => void } | undefined;
    const openApp = vi.fn(() => ({ ready: Promise.resolve() }));
    const host = connect({
      booted: true, ready: Promise.resolve(), apps, openApp,
      register: (id: string, value: typeof app) => { app = value; apps.set(id, { id, ...value }); },
    });
    const mount = vi.fn(() => () => {});
    await registerAsterDemoMailApp(iframe!, mount);
    await host.openApplication("sodalis-demo-mail");
    expect(openApp).toHaveBeenCalledWith("sodalis-demo-mail");
    const body = document.createElement("div");
    app!.mount({ body, addCleanup: () => {} });
    expect(mount).toHaveBeenCalledWith(body);
  });

  it("returns semantic context only for the focused trusted app", async () => {
    const host = connect({
      booted: true,
      ready: Promise.resolve(),
      activeDesktop: "desk-1",
      focused: "window-1",
      windows: new Map([
        ["window-1", { appId: "mail", desktop: "desk-1" }],
      ]),
      apps: new Map([
        ["mail", { id: "mail", title: "Mail", category: "Productivity" }],
        ["web", { id: "web", title: "Untrusted", webApp: true }],
      ]),
      openApp: vi.fn(),
    });

    await expect(host.getCurrentAppContext()).resolves.toEqual({
      appId: "mail",
      appName: "Mail",
      category: "Productivity",
    });
  });

  it("omits context when the focused window belongs to an untrusted app", async () => {
    const host = connect({
      booted: true,
      ready: Promise.resolve(),
      focused: "window-1",
      windows: new Map([["window-1", { appId: "web" }]]),
      apps: new Map([
        ["web", { id: "web", title: "Untrusted", webApp: true }],
      ]),
      openApp: vi.fn(),
    });

    await expect(host.getCurrentAppContext()).resolves.toBeUndefined();
  });

  it("waits for Aster and the app window before reporting a launch", async () => {
    let markWindowReady!: () => void;
    const windowReady = new Promise<void>((resolve) => {
      markWindowReady = resolve;
    });
    const openApp = vi.fn(() => ({
      ready: windowReady,
      body: document.createElement("div"),
    }));
    const host = connect({
      booted: true,
      ready: Promise.resolve(),
      apps: new Map([["settings", { id: "settings", title: "Settings" }]]),
      openApp,
    });

    const launch = host.openApplication("settings");
    await vi.waitFor(() => expect(openApp).toHaveBeenCalledWith("settings"));
    let completed = false;
    void launch.then(() => {
      completed = true;
    });
    await Promise.resolve();
    expect(completed).toBe(false);

    markWindowReady();
    await expect(launch).resolves.toBeUndefined();
  });

  it("rejects unavailable applications rather than forwarding them to Aster", async () => {
    const openApp = vi.fn();
    const host = connect({
      booted: true,
      ready: Promise.resolve(),
      apps: new Map([
        ["web", { id: "web", title: "Untrusted web app", webApp: true }],
      ]),
      openApp,
    });

    await expect(host.openApplication("web")).rejects.toThrow(
      'Application "web" is not available to the desktop host.',
    );
    expect(openApp).not.toHaveBeenCalled();
  });
});
