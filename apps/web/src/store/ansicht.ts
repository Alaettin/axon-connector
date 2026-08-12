import { create } from "zustand";

/**
 * Was der Nutzer an der Ansicht eingestellt hat. Derzeit genau eines: die Sprache.
 *
 * **Dieser Speicher hängt bewusst von nichts ab.** Kein Import aus `api/`, keiner aus
 * `i18n/`. Die i18n-Einrichtung liest ihn beim Start, um die Anfangssprache zu bestimmen;
 * hinge er umgekehrt an ihr, entstünde ein Ringbezug, und der äußert sich in einem leeren
 * Bild ohne Fehlermeldung.
 */

export type Sprache = "de" | "en";

export const ANSICHT_SCHLUESSEL = "axon-connector-ansicht";

interface AnsichtZustand {
  sprache: Sprache;
  setzeSprache: (s: Sprache) => void;
}

interface Abgelegt {
  sprache: Sprache;
}

function istSprache(wert: unknown): wert is Sprache {
  return wert === "de" || wert === "en";
}

/**
 * Die Vorgabe kommt aus dem Browser, nicht aus einer Annahme.
 *
 * Ein englischsprachiger Kollege bekommt beim ersten Aufruf Englisch, ohne erst einen Knopf
 * zu suchen. Nur ein **gültig** abgelegter Wert schlägt die Browsersprache; ein unbekannter
 * Eintrag gilt als „nie gewählt", nicht als Fehler.
 */
export function gespeicherteAnsicht(): Abgelegt {
  const ausBrowser: Sprache =
    typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("en")
      ? "en"
      : "de";
  try {
    const roh = localStorage.getItem(ANSICHT_SCHLUESSEL);
    if (roh === null) return { sprache: ausBrowser };
    const gelesen = JSON.parse(roh) as { sprache?: unknown };
    return { sprache: istSprache(gelesen.sprache) ? gelesen.sprache : ausBrowser };
  } catch {
    // Ein gesperrter oder voller Speicher darf die Anwendung nicht anhalten.
    return { sprache: ausBrowser };
  }
}

function lege(ab: Abgelegt): void {
  try {
    localStorage.setItem(ANSICHT_SCHLUESSEL, JSON.stringify(ab));
  } catch {
    // Siehe oben. Die Wahl gilt dann nur für diese Sitzung.
  }
}

export const useAnsicht = create<AnsichtZustand>((set) => ({
  sprache: gespeicherteAnsicht().sprache,
  setzeSprache: (sprache) => {
    lege({ sprache });
    set({ sprache });
  },
}));

/** Trägt die Sprache ins Dokument. Screenreader und Silbentrennung hängen daran. */
export function wendeAnsichtAn(sprache: Sprache): void {
  document.documentElement.lang = sprache;
}
