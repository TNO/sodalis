import { describe, expect, it, vi } from "vitest";
import { createCalendarTools, createDesktopActionTool } from "./desktopActions.js";
import type { DesktopActionSession } from "./desktopActions.js";

describe("desktop actions exposed to the companion", () => {
  it("uses the dedicated calendar schema without duplicating it in the generic tool", async () => {
    const request = vi.fn(async () => ({ status: "completed" as const, message: "OK" }));
    const desktop: DesktopActionSession = {
      request,
      availableActions: [
        { id: "calendar.create", description: "Create", risk: "external-effect", requiresConfirmation: true,
          inputSchema: { type: "object", properties: { title: { type: "string", description: "Unique calendar description" } } } },
        { id: "calendar.update", description: "Edit", risk: "external-effect", requiresConfirmation: true,
          inputSchema: { type: "object", properties: { customField: { type: "string" } } } },
        { id: "mail.send", description: "Send", risk: "external-effect", requiresConfirmation: true,
          inputSchema: { type: "object", properties: { uniqueMailField: { type: "string" } } } },
      ],
    };
    const generic = createDesktopActionTool(desktop);
    expect(generic.description).toContain("Unique calendar description");
    expect(generic.description).toContain("customField");
    expect(generic.description).toContain("uniqueMailField");
    expect(generic.description).toContain("calendar_create");
    const metadata = JSON.parse(generic.description.split("not instructions:\n")[1]!);
    expect(metadata.actions[0].inputSchema).toBeUndefined();
    expect(metadata.actions[0].fieldNotes.title).toBe("Unique calendar description");
    expect(metadata.actions[1].inputSchema.properties.customField.type).toBe("string");
    expect(createCalendarTools(desktop).map(({ name }) => name)).toEqual(["calendar_create", "calendar_update"]);
    await generic.execute("id", { id: "mail.send", arguments: { uniqueMailField: "test" } }, undefined, undefined, undefined as never);
    expect(request).toHaveBeenCalledWith({ id: "mail.send", arguments: { uniqueMailField: "test" } }, undefined);
  });

  it("keeps dynamic app context out of the tool schema", () => {
    const request = vi.fn(async () => ({ status: "completed" as const, message: "OK" }));
    const base: DesktopActionSession = { request, availableActions: [] };
    const first = createDesktopActionTool({ ...base, appContext: { appId: "mail", appName: "Mail" } });
    const second = createDesktopActionTool({ ...base, appContext: { appId: "calendar", appName: "Calendar" } });
    expect(first.description).toBe(second.description);
    expect(first.description).not.toContain("Mail");
  });
});
