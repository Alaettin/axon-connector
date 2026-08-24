/**
 * Die Schalter je Konnektor.
 *
 * Jeder hat eine Vorgabe, und jede Vorgabe hat einen Grund. Sie stehen als JSON in der
 * Spalte `konnektoren.einstellungen`; unbekannte Felder werden beim Lesen verworfen, damit
 * ein alter Stand keine Wirkung entfaltet, die niemand mehr kennt.
 */

import { LOCALE } from "./pruefungen.js";

export interface Einstellungen {
  /**
   * `zahl` oder `zeichenkette`, das Format von `DataModelProperty.type` in `/model`.
   *
   * **Die Vorgabe weicht bewusst von der OpenAPI ab.** Dort steht ein Zeichenketten-Enum
   * (`Property`, `Document`). Der DTI Connector Guide fuehrt dasselbe als Enum mit
   * `Property = 0` und `Document = 1`, alle seine JSON-Beispiele senden Zahlen, und der
   * seit Langem laufende Excel Connector liefert Zahlen und wird von der DTI angenommen.
   * Das ist der einzige empirische Beleg, den es gibt, und er schlaegt hier die Datei.
   *
   * Die Abweichung wird nicht verschwiegen: **beide Stellungen sind vertraglich geprueft**,
   * die Zeichenkettenstellung gegen die unveraenderte Spec, die Zahlenstellung gegen ein
   * Schema, in dem genau dieses Feld abgewandelt ist.
   */
  propertyTypeFormat: "zahl" | "zeichenkette";
  /**
   * Ist `GET /product/ids` erreichbar?
   *
   * Die Spec nennt den Endpunkt ausdruecklich optional. Vorgabe an (Nutzerentscheidung):
   * beim Einrichten auf der DTI-Seite ist die Liste der Item-IDs die schnellste Probe, ob
   * ueberhaupt etwas ankommt. Wer sie nicht preisgeben will, schaltet sie ab.
   */
  idsBereitstellen: boolean;
  /** Traegt eine Antwort von `/values` das Feld `mimeType`? */
  valuesMimeType: boolean;
  /** Traegt eine Antwort von `/values` das Feld `filename`? */
  valuesFilename: boolean;
  /** Traegt eine Antwort von `/documents` das Feld `mimeType`? */
  documentsMimeType: boolean;
  /** Traegt eine Antwort von `/documents` das Feld `filename`? */
  documentsFilename: boolean;
  /**
   * Was geschieht, wenn keine der angefragten Sprachen einen Wert hat?
   *
   * `auslassen` heisst: die `propertyId` steht nicht in der Antwort. `en` heisst: es wird
   * auf Englisch zurueckgefallen, auch wenn Englisch nicht in der Vorzugsliste stand.
   *
   * Vorgabe `auslassen`, weil der Guide beides erlaubt und ein stiller Rueckfall auf eine
   * Sprache, die niemand angefragt hat, im Viewer als falsche Sprache erscheint statt als
   * fehlender Wert. Ein fehlender Wert ist ehrlicher.
   */
  sprachRueckfall: "auslassen" | "en";
  /**
   * Die Sprachen, in denen dieser Konnektor gepflegt wird.
   *
   * **Gepflegt, nicht abgeleitet.** Bis zum 24.08.2026 kannte die Anwendung nur die Sprachen,
   * die schon in Werten vorkamen. Eine Liste, die aus den Daten entsteht, kann den ersten
   * Datensatz nicht erzeugen: eine MultiLanguageProperty in einem frischen Konnektor hatte
   * keine einzige Sprachspalte und war damit nie zu befuellen. Wer hier eine Sprache eintraegt,
   * bekommt die Spalte, bevor der erste Wert darin steht.
   *
   * Vorgabe leer, nicht `["de", "en"]`: ein Konnektor, der nur sprachunabhaengige Werte
   * fuehrt, soll keine Spalten zeigen, die niemand braucht. Die abgeleiteten Sprachen kommen
   * ohnehin dazu, siehe `holeBestand`.
   */
  sprachen: string[];
}

export const VORGABEN: Readonly<Einstellungen> = {
  propertyTypeFormat: "zahl",
  idsBereitstellen: true,
  valuesMimeType: true,
  valuesFilename: true,
  documentsMimeType: true,
  documentsFilename: true,
  sprachRueckfall: "auslassen",
  sprachen: [],
};

/**
 * Liest die Schalter aus dem gespeicherten JSON.
 *
 * Jeder Wert wird einzeln geprueft und faellt bei Unfug auf die Vorgabe zurueck. Ein
 * kaputtes JSON in dieser Spalte darf die oeffentliche API nicht anhalten: sie beantwortet
 * dann eben mit den Vorgaben, und das ist der bessere Zustand als ein 500 bei jedem Abruf.
 */
export function leseEinstellungen(roh: string): Einstellungen {
  let gelesen: Record<string, unknown> = {};
  try {
    const wert = JSON.parse(roh) as unknown;
    if (typeof wert === "object" && wert !== null) gelesen = wert as Record<string, unknown>;
  } catch {
    // absichtlich still, siehe oben
  }

  const bool = (name: keyof Einstellungen): boolean => {
    const wert = gelesen[name];
    return typeof wert === "boolean" ? wert : (VORGABEN[name] as boolean);
  };

  return {
    propertyTypeFormat:
      gelesen["propertyTypeFormat"] === "zeichenkette" ? "zeichenkette" : "zahl",
    idsBereitstellen: bool("idsBereitstellen"),
    valuesMimeType: bool("valuesMimeType"),
    valuesFilename: bool("valuesFilename"),
    documentsMimeType: bool("documentsMimeType"),
    documentsFilename: bool("documentsFilename"),
    sprachRueckfall: gelesen["sprachRueckfall"] === "en" ? "en" : "auslassen",
    sprachen: leseSprachen(gelesen["sprachen"]),
  };
}

/**
 * Prueft die gepflegte Sprachliste: gueltige Kuerzel, entdoppelt, sortiert.
 *
 * Unfug faellt einzeln heraus statt die ganze Liste zu verwerfen. Ein einzelnes kaputtes
 * Kuerzel darf nicht die uebrigen mitnehmen, und dieselbe Sprache zweimal zeigte zwei
 * gleiche Spalten nebeneinander.
 */
function leseSprachen(roh: unknown): string[] {
  if (!Array.isArray(roh)) return [];
  const gut = roh.filter((s): s is string => typeof s === "string" && LOCALE.test(s));
  return [...new Set(gut)].sort();
}

/**
 * Nimmt eine Teilaenderung an und gibt den vollstaendigen neuen Stand zurueck.
 *
 * Unbekannte Felder fallen dabei heraus. Wer einen Schalter setzt, den es nicht mehr gibt,
 * soll nicht glauben, er wirke.
 */
export function schreibeEinstellungen(
  bisher: Einstellungen,
  aenderung: Record<string, unknown>,
): Einstellungen {
  return leseEinstellungen(JSON.stringify({ ...bisher, ...aenderung }));
}
