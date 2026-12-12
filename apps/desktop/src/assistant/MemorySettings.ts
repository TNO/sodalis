import m from "mithril";

type ConsentKind = "memory" | "health";
type Retention = "off" | "7d" | "30d" | "90d" | "forever";

interface Consent {
  readonly granted: boolean;
}

interface MemoryStatus {
  readonly active: boolean;
  readonly consentRequired: boolean;
  readonly consent: Record<ConsentKind, Consent | null>;
  readonly retention: Retention;
  readonly turns: number;
}

interface MemoryItem {
  readonly id: number;
  readonly subject: string;
  readonly text: string;
  readonly provenance: "stated" | "inferred" | "observed";
  readonly sensitivity: "general" | "health";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => undefined) as { error?: unknown } | undefined;
    throw new Error(typeof body?.error === "string" ? body.error : `Request failed (${response.status}).`);
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

const provenanceLabel: Record<MemoryItem["provenance"], string> = {
  stated: "Door jou verteld",
  inferred: "Afgeleid uit eerdere gesprekken",
  observed: "Waargenomen via een gekoppelde bron",
};

export const MemorySettings = (): m.Component => {
    let status: MemoryStatus | undefined;
    let items: MemoryItem[] = [];
    let drafts: Record<number, string> = {};
    let loading = false;
    let error: string | undefined;
    let notice: string | undefined;

    const refresh = async () => {
      loading = true;
      error = undefined;
      try {
        const [nextStatus, result] = await Promise.all([
          request<MemoryStatus>("/api/memory/status"),
          request<{ items: MemoryItem[] }>("/api/memory/items?status=active&limit=100"),
        ]);
        status = nextStatus;
        items = result.items;
        drafts = Object.fromEntries(items.map((item) => [item.id, item.text]));
      } catch (failure) {
        error = failure instanceof Error ? failure.message : String(failure);
      } finally {
        loading = false;
        m.redraw();
      }
    };

    const updateConsent = async (kind: ConsentKind, granted: boolean) => {
      error = undefined;
      notice = undefined;
      try {
        await request("/api/memory/consent", {
          method: "PUT",
          body: JSON.stringify({ kind, granted, policyVersion: "1" }),
        });
        notice = kind === "memory"
          ? granted ? "Geheugen is ingeschakeld." : "Geheugen is uitgeschakeld."
          : granted ? "Gezondheidsherinneringen zijn ingeschakeld." : "Gezondheidsherinneringen zijn uitgeschakeld.";
        await refresh();
      } catch (failure) {
        error = failure instanceof Error ? failure.message : String(failure);
        m.redraw();
      }
    };

    const updateRetention = async (retention: Retention) => {
      error = undefined;
      notice = undefined;
      try {
        await request("/api/memory/retention", { method: "PUT", body: JSON.stringify({ retention }) });
        notice = "Bewaartermijn bijgewerkt.";
        await refresh();
      } catch (failure) {
        error = failure instanceof Error ? failure.message : String(failure);
        m.redraw();
      }
    };

    const saveItem = async (item: MemoryItem) => {
      error = undefined;
      notice = undefined;
      try {
        await request(`/api/memory/items/${item.id}`, {
          method: "PATCH",
          body: JSON.stringify({ text: drafts[item.id] }),
        });
        notice = "Herinnering aangepast.";
        await refresh();
      } catch (failure) {
        error = failure instanceof Error ? failure.message : String(failure);
        m.redraw();
      }
    };

    const deleteItem = async (item: MemoryItem) => {
      if (!window.confirm(`Deze herinnering verwijderen?`)) return;
      error = undefined;
      notice = undefined;
      try {
        await request(`/api/memory/items/${item.id}`, { method: "DELETE" });
        notice = "Herinnering verwijderd.";
        await refresh();
      } catch (failure) {
        error = failure instanceof Error ? failure.message : String(failure);
        m.redraw();
      }
    };

    const deleteTranscripts = async () => {
      if (!window.confirm("Alle bewaarde gespreksteksten verwijderen? Losse herinneringen blijven bestaan.")) return;
      error = undefined;
      notice = undefined;
      try {
        const result = await request<{ deletedTurns: number }>("/api/memory/transcripts", { method: "DELETE" });
        notice = `${result.deletedTurns} gespreksteksten verwijderd. Losse herinneringen blijven bestaan.`;
        await refresh();
      } catch (failure) {
        error = failure instanceof Error ? failure.message : String(failure);
        m.redraw();
      }
    };

    return {
      oninit: () => void refresh(),
      view: () => m("section.memory-settings[aria-labelledby=memory-settings-title]", [
        m("h3#memory-settings-title", "Geheugen"),
        m("p", "Sodalis kan feiten, voorkeuren, afspraken en gebeurtenissen onthouden die je deelt. Gespreksteksten worden volgens de gekozen termijn bewaard; losse herinneringen kunnen onbeperkt blijven bestaan totdat je ze verwijdert. Je kunt herinneringen hieronder bekijken, aanpassen of verwijderen. Er wordt geen audio opgeslagen."),
        loading && !status ? m("p[role=status]", "Geheugeninstellingen laden…") : null,
        error ? m("p.memory-settings-message[role=alert]", error) : null,
        notice ? m("p.memory-settings-message[role=status]", notice) : null,
        status ? [
          m("label.memory-settings-toggle", [
            m("input[type=checkbox]", {
              checked: status.active,
              disabled: loading || status.consentRequired === false,
              onchange: (event: Event) => void updateConsent("memory", (event.currentTarget as HTMLInputElement).checked),
            }),
            m("span", "Sodalis mag mijn herinneringen gebruiken"),
          ]),
          status.consentRequired === false
            ? m("p", "Geheugen is altijd ingeschakeld in deze configuratie.")
            : null,
          m("label.memory-settings-field", [
            m("span", "Gespreksteksten bewaren"),
            m("select", {
              value: status.retention,
              disabled: loading,
              onchange: (event: Event) => void updateRetention((event.currentTarget as HTMLSelectElement).value as Retention),
            }, [
              m("option", { value: "off" }, "Niet bewaren"),
              m("option", { value: "7d" }, "7 dagen"),
              m("option", { value: "30d" }, "30 dagen"),
              m("option", { value: "90d" }, "90 dagen"),
              m("option", { value: "forever" }, "Onbeperkt"),
            ]),
          ]),
          m("div.memory-settings-health", [
            m("p", "Gezondheidsinformatie, zoals diagnoses, medicatie of mobiliteit, wordt alleen onthouden als gezondheidsherinneringen zijn toegestaan. Dit geeft geen toestemming om die informatie met familie, zorgverleners of andere diensten te delen."),
            m("label.memory-settings-toggle", [
              m("input[type=checkbox]", {
                checked: status.consent.health?.granted === true,
                disabled: loading || !status.active,
                onchange: (event: Event) => void updateConsent("health", (event.currentTarget as HTMLInputElement).checked),
              }),
              m("span", "Gezondheidsherinneringen toestaan"),
            ]),
          ]),
          m("div.memory-settings-list", [
            m("h4", `Herinneringen (${items.length})`),
            items.length
              ? items.map((item) => m("form.memory-settings-item", {
                  key: item.id,
                  onsubmit: (event: SubmitEvent) => {
                    event.preventDefault();
                    void saveItem(item);
                  },
                }, [
                  m("label", [
                    m("span", `${item.subject} · ${provenanceLabel[item.provenance]}${item.sensitivity === "health" ? " · gezondheid" : ""}`),
                    m("textarea", {
                      value: drafts[item.id] ?? item.text,
                      rows: 3,
                      disabled: loading,
                      oninput: (event: Event) => {
                        drafts[item.id] = (event.currentTarget as HTMLTextAreaElement).value;
                      },
                    }),
                  ]),
                  m("div.memory-settings-actions", [
                    m("button[type=submit]", { disabled: loading || !drafts[item.id]?.trim() }, "Aanpassen"),
                    m("button[type=button]", { disabled: loading, onclick: () => void deleteItem(item) }, "Verwijderen"),
                  ]),
                ]))
              : m("p", status.active
                ? "Er zijn nog geen herinneringen. Wat je deelt, kan later als herinnering verschijnen."
                : "Geheugen staat uit. Eerdere herinneringen blijven bewaard totdat je ze verwijdert."),
          ]),
          m("div.memory-settings-transcripts", [
            m("p", `${status.turns} bewaarde gespreksteksten. Verwijderen laat losse herinneringen staan.`),
            m("button[type=button]", { disabled: loading || status.turns === 0, onclick: () => void deleteTranscripts() }, "Gespreksteksten verwijderen"),
          ]),
        ] : null,
        m("button[type=button]", { disabled: loading, onclick: () => void refresh() }, "Vernieuwen"),
      ]),
    };
};
