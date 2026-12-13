// @vitest-environment jsdom

import m from "mithril";
import { afterEach, describe, expect, it } from "vitest";
import { MockMailApplication } from "./MockMailApplication.js";
import { mountMockMailView } from "./MockMailView.js";

describe("visible demo mail", () => {
  afterEach(() => { document.body.replaceChildren(); });

  it("shows the same selected message and draft used by the assistant", () => {
    const body = document.createElement("div");
    document.body.append(body);
    const mail = new MockMailApplication();
    const close = mountMockMailView(body, mail);
    try {
      mail.openMessage("mail-anne-project");
      m.redraw.sync();
      expect(body.textContent).toContain("review the project timeline");
      mail.createDraft({ to: "anne@example.test", subject: "Demo", body: "Hallo Anne" });
      m.redraw.sync();
      expect(body.textContent).toContain("Hallo Anne");
      expect(body.textContent).toContain("niet verzonden");
    } finally { close(); }
  });
});
