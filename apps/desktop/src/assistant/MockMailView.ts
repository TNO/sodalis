import m from "mithril";
import type { MockMailApplication } from "./MockMailApplication.js";

const styles = `
.sodalis-demo-mail { height:100%; overflow:auto; box-sizing:border-box; padding:20px;
  color:var(--text, #202126); background:var(--surface, #fff); font:16px/1.5 system-ui,sans-serif; }
.sodalis-demo-mail h2, .sodalis-demo-mail h3 { margin:0 0 8px; }
.sodalis-demo-mail p { margin:0 0 14px; }
.sodalis-demo-mail-grid { display:grid; grid-template-columns:minmax(180px, 1fr) 2fr; gap:24px; }
.sodalis-demo-mail nav { display:flex; flex-direction:column; gap:6px; }
.sodalis-demo-mail button { text-align:left; white-space:normal; overflow-wrap:anywhere; min-width:0;
  color:inherit; cursor:pointer; padding:10px;
  background:var(--surface2, #f3f5f8); border:1px solid var(--border, #b8c0ca); }
.sodalis-demo-mail button:focus-visible { outline:3px solid #2369c8; outline-offset:2px; }
.sodalis-demo-mail article { white-space:pre-wrap; overflow-wrap:anywhere; }
@media (max-width:560px) { .sodalis-demo-mail-grid { grid-template-columns:1fr; } }
`;

export function mountMockMailView(body: HTMLElement, mail: MockMailApplication): () => void {
  const unsubscribe = mail.subscribe(() => m.redraw());
  m.mount(body, {
    view: () => {
      const selected = mail.listMessages().find(({ id }) => id === mail.getSelectedMessageId());
      const draft = mail.getDrafts().find(({ id }) => id === mail.getSelectedDraftId());
      return m(".sodalis-demo-mail", [
        m("style", styles),
        m("h2", "Demomail"),
        m("p", "Voorbeeldberichten en lokale concepten. Er wordt geen echte e-mail verzonden."),
        m(".sodalis-demo-mail-grid", [
          m("nav[aria-label=Berichten]", [
            m("h3", "Postvak IN"),
            mail.listMessages().map((message) => m("button[type=button]", {
              key: message.id, onclick: () => mail.selectMessage(message.id),
              "aria-pressed": String(message.id === selected?.id),
            }, `${message.from} — ${message.subject}`)),
            m("h3", "Concepten"),
            mail.getDrafts().length
              ? mail.getDrafts().map((item) => m("button[type=button]", {
                key: item.id, onclick: () => mail.selectDraft(item.id),
                "aria-pressed": String(item.id === draft?.id),
              }, item.subject))
              : m("p", "Nog geen concepten."),
          ]),
          m("article", selected
            ? [m("h3", selected.subject), m("p", `Van: ${selected.from} <${selected.fromAddress}>`), m("p", selected.body)]
            : draft
              ? [m("h3", draft.subject), m("p", `Aan: ${draft.to}`), m("p", "Concept — niet verzonden"), m("p", draft.body)]
              : m("p", "Kies een bericht of vraag Sodalis een concept op te stellen.")),
        ]),
      ]);
    },
  });
  return () => { unsubscribe(); m.mount(body, null); };
}
