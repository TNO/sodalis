// @vitest-environment jsdom

import m from "mithril";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("./avatar/DesktopAvatarOverlay.js", () => ({
  DesktopAvatarOverlay: { view: () => m("div[data-testid=avatar]") },
}));

vi.mock("./assistant/MemorySettings.js", () => ({
  MemorySettings: () => ({ view: () => m("div[data-testid=memory-settings]") }),
}));

describe("desktop and setup pages", () => {
  let root: HTMLElement;
  let DesktopShell: typeof import("./main.js").DesktopShell;

  beforeAll(async () => {
    root = document.createElement("div");
    root.id = "app";
    document.body.append(root);
    ({ DesktopShell } = await import("./main.js"));
    m.mount(root, null);
  });

  afterEach(() => {
    m.mount(root, null);
    window.history.replaceState(null, "", "/");
  });

  afterAll(() => root.remove());

  it("shows the desktop and avatar without setup chrome on the main page", () => {
    window.history.replaceState(null, "", "/");
    m.mount(root, DesktopShell);
    expect(root.querySelector("iframe")?.getAttribute("src")).toBe("/aster/index.html");
    expect(root.querySelector("[data-testid=avatar]")).not.toBeNull();
    expect(root.querySelector(".sodalis-header")).toBeNull();
    expect(root.querySelector(".assistant-panel")).toBeNull();
    expect(root.querySelector(".sodalis-shell--desktop")).not.toBeNull();
    expect(root.querySelector<HTMLAnchorElement>("a.desktop-setup-link")?.getAttribute("href")).toBe("/setup");
    expect(root.querySelector("a.desktop-setup-link")?.textContent).toContain("Instellingen");
  });

  it.each(["/setup", "/setup/"])("keeps the existing controls available at %s", (path) => {
    window.history.replaceState(null, "", path);
    m.mount(root, DesktopShell);
    expect(root.querySelector("iframe")?.getAttribute("src")).toBe("/aster/index.html");
    expect(root.querySelector("[data-testid=avatar]")).not.toBeNull();
    expect(root.querySelector(".assistant-panel")?.textContent).toContain("Spraak en ondertiteling");
    expect(root.querySelector("a.setup-return")?.getAttribute("href")).toBe("/");
    expect(root.querySelector(".sodalis-header")?.textContent).toContain("Desktopinstellingen openen");
  });
});
