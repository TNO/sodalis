export interface DesktopApplication {
  id: string;
  title: string;
  category?: string;
}

export interface DesktopHost {
  listApplications(): Promise<DesktopApplication[]>;
  getCurrentAppContext(): Promise<DesktopAppContext | undefined>;
  openApplication(appId: string): Promise<void>;
}

export interface DesktopAppContext {
  appId: string;
  appName: string;
  category?: string;
}

export interface CalendarEventInput {
  readonly title: string;
  readonly date: string;
  readonly time: string;
  readonly endDate?: string;
  readonly endTime?: string;
  readonly location?: string;
  readonly participants?: string;
  readonly notes: string;
  readonly reminder: boolean;
}

export interface CalendarEvent extends CalendarEventInput {
  readonly id: string;
  readonly revision: string;
}

export interface DesktopCalendar {
  listEvents(): Promise<readonly CalendarEvent[]>;
  createEvent(event: CalendarEventInput): Promise<CalendarEvent>;
  updateEvent(id: string, revision: string, changes: Partial<CalendarEventInput>): Promise<CalendarEvent>;
}

interface AsterApplication extends DesktopApplication {
  hidden?: boolean;
  systemFeature?: boolean;
  webApp?: boolean;
  custom?: boolean;
}

interface AsterWindowHandle {
  ready?: Promise<unknown>;
  body?: Pick<HTMLElement, "querySelector">;
}

interface AsterCalendarWindow extends AsterWindowHandle {
  listCalendarEvents(): Promise<CalendarEvent[]>;
  createCalendarEvent(event: CalendarEventInput): Promise<CalendarEvent>;
  updateCalendarEvent(id: string, revision: string, changes: Partial<CalendarEventInput>): Promise<CalendarEvent>;
}

interface AsterWindow extends AsterWindowHandle {
  appId: string;
  minimized?: boolean;
  closed?: boolean;
  desktop?: string;
}

interface AsterRuntime {
  booted: boolean;
  ready: Promise<unknown>;
  apps: Map<string, AsterApplication>;
  windows?: Map<string, AsterWindow>;
  focused?: string | null;
  activeDesktop?: string;
  openApp(
    appId: string,
  ):
    | AsterWindowHandle
    | null
    | Promise<AsterWindowHandle | null>;
  register(id: string, app: {
    title: string;
    description: string;
    category: string;
    icon?: string;
    systemFeature: boolean;
    singleton: boolean;
    width: number;
    height: number;
    mount: (window: { body: HTMLElement; addCleanup: (callback: () => void) => void }) => void;
  }): void;
}

/** Registers the Sodalis-owned synthetic mail UI, not an imported Aster app. */
export async function registerAsterDemoMailApp(
  frame: HTMLIFrameElement,
  mount: (body: HTMLElement) => () => void,
): Promise<void> {
  const runtime = await readyRuntime(frame);
  if (demoMailRuntimes.has(runtime)) return;
  if (runtime.apps.has("sodalis-demo-mail")) throw new Error("The Sodalis demo mail app is already registered.");
  runtime.register("sodalis-demo-mail", {
    title: "Demomail",
    description: "Synthetische e-mail en lokale concepten.",
    category: "Sodalis",
    icon: "mail",
    systemFeature: false,
    singleton: true,
    width: 820,
    height: 600,
    mount(window) { window.addCleanup(mount(window.body)); },
  });
  demoMailRuntimes.add(runtime);
}

/** Registers only Sodalis-owned diagnostic UI; it is not an assistant capability. */
export async function registerAsterDiagnosticsApp(
  frame: HTMLIFrameElement,
  mount: (body: HTMLElement) => () => void,
): Promise<void> {
  const runtime = await readyRuntime(frame);
  if (diagnosticRuntimes.has(runtime)) return;
  if (runtime.apps.has("sodalis-diagnostics")) {
    throw new Error("The Sodalis diagnostics app is already registered.");
  }
  runtime.register("sodalis-diagnostics", {
    title: "Gesprekslog",
    description: "Bekijk lokaal de berichten van een gesprek.",
    category: "Sodalis",
    systemFeature: true,
    singleton: true,
    width: 820,
    height: 600,
    mount(window) {
      window.addCleanup(mount(window.body));
    },
  });
  diagnosticRuntimes.add(runtime);
}

/** Narrow semantic access to Aster's local calendar, never its DOM or storage. */
export function createAsterCalendar(frame: HTMLIFrameElement): DesktopCalendar {
  const calendar = async (): Promise<AsterCalendarWindow> => {
    const runtime = await readyRuntime(frame);
    if (!isAvailableApplication(runtime.apps.get("calendar"))) throw new Error("The calendar is unavailable.");
    const window = await runtime.openApp("calendar");
    if (!window) throw new Error("Aster could not open the calendar.");
    await window.ready;
    const candidate = window as Partial<AsterCalendarWindow>;
    if (typeof candidate.listCalendarEvents !== "function" ||
        typeof candidate.createCalendarEvent !== "function" ||
        typeof candidate.updateCalendarEvent !== "function") {
      throw new Error("The Aster calendar integration is unavailable.");
    }
    return candidate as AsterCalendarWindow;
  };
  return {
    async listEvents() { return (await calendar()).listCalendarEvents(); },
    async createEvent(event) { return (await calendar()).createCalendarEvent(event); },
    async updateEvent(id, revision, changes) { return (await calendar()).updateCalendarEvent(id, revision, changes); },
  };
}

interface AsterFrameWindow extends Window {
  Aster?: AsterRuntime;
}

const diagnosticRuntimes = new WeakSet<AsterRuntime>();
const demoMailRuntimes = new WeakSet<AsterRuntime>();

function getRuntime(frame: HTMLIFrameElement): AsterRuntime {
  const runtime = (frame.contentWindow as AsterFrameWindow | null)?.Aster;
  if (!runtime) {
    throw new Error("Aster desktop is not available in the desktop frame.");
  }
  return runtime;
}

async function readyRuntime(frame: HTMLIFrameElement): Promise<AsterRuntime> {
  const runtime = getRuntime(frame);
  await runtime.ready;
  if (!runtime.booted) {
    throw new Error("Aster desktop did not finish starting.");
  }
  return runtime;
}

function isAvailableApplication(
  app: AsterApplication | undefined,
): app is AsterApplication {
  return Boolean(
    app &&
      !app.hidden &&
      !app.systemFeature &&
      !app.webApp &&
      !app.custom,
  );
}

export function createAsterDesktopHost(frame: HTMLIFrameElement): DesktopHost {
  const document = frame.contentDocument;
  if (!document?.head) {
    throw new Error("Aster desktop document is not available.");
  }
  if (!document.getElementById("sodalis-notification-placement")) {
    const style = document.createElement("style");
    style.id = "sodalis-notification-placement";
    style.textContent = `
      #toast-layer { top: 16px; bottom: auto; }
      @media (max-width: 680px) { #toast-layer { left: 16px; right: auto; } }
    `;
    document.head.append(style);
  }
  if (!document.getElementById("sodalis-focus-appearance")) {
    const style = document.createElement("style");
    style.id = "sodalis-focus-appearance";
    style.textContent = `
      :focus, :focus-visible,
      .start-search .search-field:focus-within,
      .snap-layouts:focus-within { outline: none !important; }
    `;
    document.head.append(style);
  }
  return {
    async listApplications() {
      const runtime = await readyRuntime(frame);
      return Array.from(runtime.apps.values())
        .filter(isAvailableApplication)
        .map(({ id, title, category }) => ({
          id,
          title,
          ...(category ? { category } : {}),
        }));
    },

    async getCurrentAppContext() {
      const runtime = await readyRuntime(frame);
      const focusedWindow =
        typeof runtime.focused === "string"
          ? runtime.windows?.get(runtime.focused)
          : undefined;
      if (
        !focusedWindow ||
        focusedWindow.closed ||
        focusedWindow.minimized ||
        (focusedWindow.desktop &&
          runtime.activeDesktop &&
          focusedWindow.desktop !== runtime.activeDesktop)
      ) {
        return undefined;
      }
      const app = runtime.apps.get(focusedWindow.appId);
      if (!isAvailableApplication(app)) return undefined;
      return {
        appId: app.id,
        appName: app.title,
        ...(app.category ? { category: app.category } : {}),
      };
    },

    async openApplication(appId) {
      const runtime = await readyRuntime(frame);
      if (!isAvailableApplication(runtime.apps.get(appId))) {
        throw new Error(
          `Application "${appId}" is not available to the desktop host.`,
        );
      }

      const appWindow = await runtime.openApp(appId);
      if (!appWindow) {
        throw new Error(`Aster could not open application "${appId}".`);
      }

      await appWindow.ready;
      if (appWindow.body?.querySelector(".app-error")) {
        throw new Error(`Aster could not start application "${appId}".`);
      }
    },
  };
}
