import m from "mithril";
import type { ConversationTrace } from "./ConversationTrace.js";

const labels: Readonly<Record<string, string>> = {
  "workflow.started": "Gesprek gestart",
  "user.message": "Bericht van gebruiker",
  "workflow.input.accepted": "Aanvullend bericht ontvangen",
  "model.request.context": "Prompt en berichten naar het model",
  "model.request.provider_context": "Berichten voorbereid voor de modelaanbieder",
  "assistant.message": "Antwoord van het model",
  "tool.selected": "Tool geselecteerd",
  "tool.dispatched": "Tool aangeroepen",
  "tool.result": "Toolresultaat",
  "workflow.terminal": "Gesprek afgerond",
};

const styles = `
.sodalis-trace { color: var(--text, #202126); background: var(--surface, #fff);
  font: 14px/1.5 system-ui, sans-serif; height: 100%; padding: 18px; overflow: auto; box-sizing: border-box; }
.sodalis-trace header { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
.sodalis-trace h2 { margin:0 auto 0 0; font-size:20px; }
.sodalis-trace p { max-width:70ch; }
.sodalis-trace button { cursor:pointer; padding:8px 12px; color:inherit;
  background:var(--surface2, #f3f5f8); border:1px solid var(--border, #b8c0ca); }
.sodalis-trace details { border-top:1px solid currentColor; padding:10px 0; }
.sodalis-trace summary { cursor:pointer; overflow-wrap:anywhere; }
.sodalis-trace pre { font-size:12px; white-space:pre-wrap; overflow-wrap:anywhere; user-select:text; }
`;

export function mountConversationTraceApp(body: HTMLElement, trace: ConversationTrace): () => void {
  m.mount(body, {
    view: () => m(".sodalis-trace", [
      m("style", styles),
      m("header", [
        m("h2", "Gesprekslog"),
        m("button[type=button]", { onclick: () => trace.enabled() ? trace.stop() : trace.start() },
          trace.enabled() ? "Opname stoppen" : "Opname starten"),
        m("button[type=button]", { onclick: () => trace.clear(), disabled: !trace.entries().length }, "Wissen"),
      ]),
      m("p", trace.enabled()
        ? "Opname staat aan voor nieuwe gesprekken. Gegevens blijven in dit venster en verdwijnen bij sluiten."
        : "Start de opname om nieuwe gesprekken te bekijken. Prompts kunnen persoonlijke gegevens bevatten."),
      m("p", "Wachtwoorden en andere herkende geheimen worden afgeschermd; de weergave is daarom niet altijd letterlijk."),
      trace.omitted() ? m("p[role=status]", `${trace.omitted()} logregels zijn weggelaten vanwege de geheugenlimiet.`) : null,
      trace.entries().length ? trace.entries().map((entry) => m("details", { key: entry.id }, [
        m("summary", `${labels[entry.event] ?? entry.event}${entry.timestamp ? ` · ${entry.timestamp}` : ""}`),
        m("pre", entry.details),
      ])) : m("p", "Nog geen berichten opgenomen."),
    ]),
  });
  return () => { trace.close(); m.mount(body, null); };
}
