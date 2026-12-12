// @vitest-environment jsdom

import m from "mithril";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemorySettings } from "./MemorySettings.js";

const response = (body: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("memory settings", () => {
  afterEach(() => {
    m.mount(document.body, null);
    vi.unstubAllGlobals();
  });

  it("explains memory and records a deliberate top-level opt-in", async () => {
    let granted = false;
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path === "/api/memory/status") {
        return response({
          active: granted, consentRequired: true,
          consent: { memory: granted ? { granted: true } : null, health: null },
          retention: "90d",
          turns: 0,
        });
      }
      if (path.startsWith("/api/memory/items")) return response({ items: [] });
      if (path === "/api/memory/consent" && init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { kind: string; granted: boolean; policyVersion: string };
        expect(body).toEqual({ kind: "memory", granted: true, policyVersion: "1" });
        granted = body.granted;
        return response({ kind: body.kind, granted, at: "2026-12-11T00:00:00.000Z" });
      }
      throw new Error(`Unexpected request: ${path}`);
    });
    vi.stubGlobal("fetch", fetcher);

    m.mount(document.body, MemorySettings());
    await vi.waitFor(() => expect(document.querySelector(".memory-settings select")).not.toBeNull());
    expect(document.body.textContent).toContain("Er wordt geen audio opgeslagen.");
    expect(document.body.textContent).toContain("90 dagen");

    const toggle = document.querySelector<HTMLInputElement>(".memory-settings input[type=checkbox]")!;
    toggle.checked = true;
    toggle.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => expect(document.body.textContent).toContain("Geheugen is ingeschakeld."));
    expect(fetcher).toHaveBeenCalledWith(
      "/api/memory/consent",
      expect.objectContaining({ method: "PUT" }),
    );
    expect(document.body.textContent).toContain("geen toestemming om die informatie met familie");
  });

  it("shows always-on memory honestly and permits health controls", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) =>
      String(input) === "/api/memory/status"
        ? response({ active: true, consentRequired: false,
          consent: { memory: null, health: { granted: true } }, retention: "90d", turns: 0 })
        : response({ items: [] })));
    m.mount(document.body, MemorySettings());
    await vi.waitFor(() => expect(document.querySelectorAll(".memory-settings input[type=checkbox]")).toHaveLength(2));
    const [memory, health] = document.querySelectorAll<HTMLInputElement>(".memory-settings input[type=checkbox]");
    expect(memory!.checked).toBe(true);
    expect(memory!.disabled).toBe(true);
    expect(health!.checked).toBe(true);
    expect(health!.disabled).toBe(false);
    expect(document.body.textContent).toContain("Geheugen is altijd ingeschakeld");
  });

  it("lets a user correct and delete an inspected memory", async () => {
    let text = "De gebruiker houdt van koffie.";
    let exists = true;
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input);
      if (path === "/api/memory/status") {
        return response({
          active: true, consentRequired: true,
          consent: { memory: { granted: true }, health: null },
          retention: "90d",
          turns: 0,
        });
      }
      if (path.startsWith("/api/memory/items?")) {
        return response({ items: exists ? [{
          id: 1,
          subject: "user",
          text,
          provenance: "stated",
          sensitivity: "general",
        }] : [] });
      }
      if (path === "/api/memory/items/1" && init?.method === "PATCH") {
        text = (JSON.parse(String(init.body)) as { text: string }).text;
        return response({ item: { id: 1, text } });
      }
      if (path === "/api/memory/items/1" && init?.method === "DELETE") {
        exists = false;
        return response(undefined, 204);
      }
      throw new Error(`Unexpected request: ${path}`);
    });
    vi.stubGlobal("fetch", fetcher);
    vi.spyOn(window, "confirm").mockReturnValue(true);

    m.mount(document.body, MemorySettings());
    await vi.waitFor(() => expect(document.querySelector<HTMLTextAreaElement>(".memory-settings textarea")?.value).toBe(text));

    const editor = document.querySelector<HTMLTextAreaElement>(".memory-settings textarea")!;
    editor.value = "De gebruiker houdt van thee.";
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector("form.memory-settings-item")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(text).toBe("De gebruiker houdt van thee."));
    expect(fetcher).toHaveBeenCalledWith(
      "/api/memory/items/1",
      expect.objectContaining({ method: "PATCH" }),
    );

    document.querySelector<HTMLButtonElement>(".memory-settings-actions button[type=button]")!.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain("Er zijn nog geen herinneringen."));
    expect(window.confirm).toHaveBeenCalled();
    expect(fetcher).toHaveBeenCalledWith("/api/memory/items/1", expect.objectContaining({ method: "DELETE" }));
  });
});
