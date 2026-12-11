import m from "mithril";
import {
  subtitleContrast,
  type CompanionPreferences,
  type CompanionPreferenceStore,
} from "./companionPreferences.js";

export const CompanionSettings = (): m.Component<{ store: CompanionPreferenceStore }> => {
  let error: string | undefined;
  return {
    view({ attrs: { store } }) {
      const value = store.value;
      const update = (patch: Partial<CompanionPreferences>) => {
        try {
          store.update(patch);
          error = undefined;
        } catch (failure) {
          error = failure instanceof Error ? failure.message : String(failure);
        }
      };
      const check = (key: "shortSentences" | "subtitles", label: string) =>
        m("label.companion-settings-check", [
          m("input[type=checkbox]", {
            checked: value[key],
            onchange: (event: Event) => update({ [key]: (event.currentTarget as HTMLInputElement).checked }),
          }),
          m("span", label),
        ]);
      const color = (key: "subtitleColor" | "subtitleBackground", label: string) =>
        m("label.companion-settings-color", [
          m("span", label),
          m("input[type=color]", {
            value: value[key],
            onchange: (event: Event) => update({ [key]: (event.currentTarget as HTMLInputElement).value }),
          }),
        ]);
      return m("details.companion-settings", [
        m("summary", "Spraak en ondertiteling"),
        m("fieldset", [
          m("legend", "Spraak"),
          m("label", [
            m("span", `Spreeksnelheid: ${value.speechRate.toFixed(2)}x`),
            m("input[type=range][min=0.75][max=1.25][step=0.05]", {
              value: value.speechRate,
              "aria-valuetext": `${value.speechRate.toFixed(2)} keer de normale snelheid`,
              oninput: (event: Event) => update({ speechRate: Number((event.currentTarget as HTMLInputElement).value) }),
            }),
          ]),
          m("label", [
            m("span", `Pauze tussen zinnen: ${value.sentencePauseMs} ms`),
            m("input[type=range][min=0][max=1000][step=10]", {
              value: value.sentencePauseMs,
              "aria-valuetext": `${value.sentencePauseMs} milliseconden`,
              oninput: (event: Event) => update({ sentencePauseMs: Number((event.currentTarget as HTMLInputElement).value) }),
            }),
          ]),
          check("shortSentences", "Vraag om korte, duidelijke zinnen"),
          m("p", "Wijzigingen gelden vanaf het volgende antwoord. Standaardstemmen van Azure gebruiken prosodie; bij andere stemmen kan de toonhoogte veranderen. Pauzes komen boven op de natuurlijke pauzes. Korte zinnen zijn een instructie aan het model, geen garantie."),
        ]),
        m("fieldset", [
          m("legend", "Ondertiteling"),
          check("subtitles", "Ondertiteling tonen"),
          m("label", [
            m("span", "Tekstgrootte"),
            m("select", {
              value: String(value.subtitleSize),
              onchange: (event: Event) => update({ subtitleSize: Number((event.currentTarget as HTMLSelectElement).value) }),
            }, [16, 20, 24, 28, 32].map((size) => m("option", { value: String(size) }, `${size} px`))),
          ]),
          m(".companion-settings-colors", [
            color("subtitleColor", "Tekstkleur"),
            color("subtitleBackground", "Achtergrondkleur"),
          ]),
          m("p.companion-subtitle-preview", {
            style: {
              fontSize: `${value.subtitleSize}px`,
              color: value.subtitleColor,
              backgroundColor: value.subtitleBackground,
            },
          }, "Sodalis: Neem rustig de tijd."),
          subtitleContrast(value) < 4.5
            ? m("p.companion-settings-warning[role=alert]", "Weinig contrast in de ondertiteling. Kies lichtere tekst of een donkerdere achtergrond (of andersom).")
            : null,
          m("p", "Als ondertiteling uitstaat, kun je de tekst nog zien via Antwoord lezen. Bevestigingen en fouten blijven zichtbaar."),
        ]),
        error ? m("p.connection-error[role=alert]", error) : null,
      ]);
    },
  };
};
