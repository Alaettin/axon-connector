import { describe, expect, it } from "vitest";
import de from "../src/i18n/de.json";
import en from "../src/i18n/en.json";

/**
 * Der Wächter über die beiden Wörterbücher.
 *
 * **Ein fehlender Schlüssel fällt sonst niemandem auf.** i18next zeigt bei einem Loch in `en`
 * still den deutschen Text, und das sieht auf einer englischen Oberfläche nicht nach einem
 * Fehler aus, sondern nach einer Stelle, die man eben nicht übersetzt hat. Erst wenn ein
 * englischer Kunde davorsitzt, wird daraus eine Frage.
 */

type Baum = Record<string, unknown>;

/** Alle Schlüssel als flache Pfade, `a.b.c`. */
function pfade(baum: Baum, praefix = ""): string[] {
  const raus: string[] = [];
  for (const [schluessel, wert] of Object.entries(baum)) {
    const pfad = praefix === "" ? schluessel : `${praefix}.${schluessel}`;
    if (typeof wert === "object" && wert !== null && !Array.isArray(wert)) {
      raus.push(...pfade(wert as Baum, pfad));
    } else {
      raus.push(pfad);
    }
  }
  return raus.sort();
}

/** Die Platzhalter einer Zeichenkette, etwa `{{name}}`. */
function platzhalter(text: string): string[] {
  return [...text.matchAll(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g)].map((m) => m[1] ?? "").sort();
}

function wertVon(baum: Baum, pfad: string): unknown {
  return pfad.split(".").reduce<unknown>((v, s) => (v as Baum | undefined)?.[s], baum);
}

const deutsch = pfade(de as Baum);
const englisch = pfade(en as Baum);

describe("Wörterbücher", () => {
  it("tragen dieselben Schlüssel", () => {
    expect(englisch.filter((s) => !deutsch.includes(s))).toEqual([]);
    expect(deutsch.filter((s) => !englisch.includes(s))).toEqual([]);
  });

  it("haben nirgends einen leeren Text", () => {
    for (const baum of [de as Baum, en as Baum]) {
      for (const pfad of pfade(baum)) {
        const wert = wertVon(baum, pfad);
        expect(typeof wert, pfad).toBe("string");
        expect((wert as string).trim(), pfad).not.toBe("");
      }
    }
  });

  it("benutzen in beiden Sprachen dieselben Platzhalter", () => {
    /*
     * Ein Platzhalter, der in einer Sprache fehlt, wird nicht ersetzt und steht danach als
     * `{{name}}` auf dem Bildschirm. Einer, der zu viel dasteht, bleibt ebenso sichtbar.
     */
    for (const pfad of deutsch) {
      const d = wertVon(de as Baum, pfad) as string;
      const e = wertVon(en as Baum, pfad) as string;
      expect(platzhalter(e), pfad).toEqual(platzhalter(d));
    }
  });

  it("halten die Mehrzahlformen paarweise", () => {
    // i18next wählt `_one` oder `_other`; fehlt eine der beiden, fällt der Text stumm aus.
    for (const pfad of deutsch) {
      if (pfad.endsWith("_one")) {
        expect(deutsch, pfad).toContain(pfad.replace(/_one$/, "_other"));
      }
      if (pfad.endsWith("_other")) {
        expect(deutsch, pfad).toContain(pfad.replace(/_other$/, "_one"));
      }
    }
  });
});
