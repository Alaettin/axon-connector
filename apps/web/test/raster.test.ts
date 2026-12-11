import { describe, expect, it } from "vitest";
import {
  bereichVon,
  fuellPaare,
  gleicheEintraege,
  merke,
  naechsteZeile,
  tsvLesen,
  tsvSchreiben,
  wiederhole,
  zeilenAb,
  zurueck,
  type Verlauf,
} from "@/bereiche/raster/raster";

describe("Auswahl", () => {
  it("ordnet die Ecken, gleich in welcher Richtung gezogen wurde", () => {
    expect(bereichVon({ z: 5, s: 1 }, { z: 2, s: 4 })).toEqual({ z0: 2, z1: 5, s0: 1, s1: 4 });
  });

  it("überspringt Zeilen ohne Feld und bleibt am Rand stehen", () => {
    const waehlbar = (z: number) => z !== 2 && z !== 3;
    expect(naechsteZeile(1, 1, 6, waehlbar)).toBe(4);
    expect(naechsteZeile(4, -1, 6, waehlbar)).toBe(1);
    expect(naechsteZeile(5, 1, 6, waehlbar)).toBe(5);
    expect(naechsteZeile(0, -1, 6, waehlbar)).toBe(0);
  });

  it("zählt wählbare Zeilen ab einer Stelle", () => {
    expect(zeilenAb(1, 3, 8, (z) => z % 2 === 1)).toEqual([1, 3, 5]);
    expect(zeilenAb(6, 3, 8, () => true)).toEqual([6, 7]);
  });
});

describe("Zwischenablage", () => {
  it("liest, was Excel schreibt, samt abschließendem Umbruch", () => {
    expect(tsvLesen("a\tb\r\nc\td\r\n")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("liest einen einzelnen Wert ohne Umbruch und leere Felder", () => {
    expect(tsvLesen("wert")).toEqual([["wert"]]);
    expect(tsvLesen("a\t\tc")).toEqual([["a", "", "c"]]);
    expect(tsvLesen("\n")).toEqual([[""]]);
  });

  it("hält Umbruch, Tabulator und Anführungszeichen in einem Feld zusammen", () => {
    expect(tsvLesen('"zwei\nZeilen"\t"mit ""Zitat"""\t"a\tb"\nx')).toEqual([
      ["zwei\nZeilen", 'mit "Zitat"', "a\tb"],
      ["x"],
    ]);
  });

  it("nimmt ein Anführungszeichen mitten im Feld wörtlich", () => {
    expect(tsvLesen('5" Zoll\tb')).toEqual([['5" Zoll', "b"]]);
    expect(tsvLesen('"offen')).toEqual([['"offen']]);
  });

  it("schreibt so, dass es sich unverändert zurücklesen lässt", () => {
    const tabelle = [
      ["ein", "zwei\nZeilen", ""],
      ['"zitiert"', "a\tb", "Ende"],
    ];
    const text = tsvSchreiben(tabelle);
    expect(text).toBe('ein\t"zwei\nZeilen"\t\r\n"""zitiert"""\t"a\tb"\tEnde');
    expect(tsvLesen(text)).toEqual(tabelle);
  });
});

describe("Ausfüllen", () => {
  const keinDavor = () => null;

  it("nach unten: die erste Zeile in jede weitere, je Spalte", () => {
    const b = { z0: 1, z1: 4, s0: 0, s1: 1 };
    expect(fuellPaare(b, "unten", [1, 2, 4], keinDavor)).toEqual([
      { von: { z: 1, s: 0 }, nach: { z: 2, s: 0 } },
      { von: { z: 1, s: 0 }, nach: { z: 4, s: 0 } },
      { von: { z: 1, s: 1 }, nach: { z: 2, s: 1 } },
      { von: { z: 1, s: 1 }, nach: { z: 4, s: 1 } },
    ]);
  });

  it("nach rechts: die erste Spalte in jede weitere, je Zeile", () => {
    const b = { z0: 0, z1: 1, s0: 2, s1: 4 };
    expect(fuellPaare(b, "rechts", [0, 1], keinDavor)).toEqual([
      { von: { z: 0, s: 2 }, nach: { z: 0, s: 3 } },
      { von: { z: 0, s: 2 }, nach: { z: 0, s: 4 } },
      { von: { z: 1, s: 2 }, nach: { z: 1, s: 3 } },
      { von: { z: 1, s: 2 }, nach: { z: 1, s: 4 } },
    ]);
  });

  it("eine einzelne Zeile holt sich die Quelle von davor, wie Excel", () => {
    const b = { z0: 3, z1: 3, s0: 0, s1: 0 };
    const darueber = (p: { z: number; s: number }) => ({ z: p.z - 1, s: p.s });
    expect(fuellPaare(b, "unten", [3], darueber)).toEqual([
      { von: { z: 2, s: 0 }, nach: { z: 3, s: 0 } },
    ]);
    expect(fuellPaare(b, "unten", [3], keinDavor)).toEqual([]);
  });
});

describe("Verlauf", () => {
  it("geht zurück und wieder vor, ein neuer Schritt verwirft das Wiederholbare", () => {
    let v: Verlauf<string> = { zurueck: [], vor: [] };
    v = merke(v, "a");
    v = merke(v, "b");
    const z = zurueck(v, "c");
    expect(z?.stand).toBe("b");
    const w = wiederhole(z?.verlauf ?? v, "b");
    expect(w?.stand).toBe("c");
    const neu = merke(z?.verlauf ?? v, "b");
    expect(neu.vor).toEqual([]);
    expect(zurueck({ zurueck: [], vor: [] }, "x")).toBeNull();
  });

  it("behält höchstens die vorgegebene Zahl an Schritten", () => {
    let v: Verlauf<number> = { zurueck: [], vor: [] };
    for (let i = 0; i < 105; i += 1) v = merke(v, i);
    expect(v.zurueck).toHaveLength(100);
    expect(v.zurueck[0]).toBe(5);
  });

  it("vergleicht Entwürfe nach Inhalt", () => {
    expect(gleicheEintraege({ a: "1" }, { a: "1" })).toBe(true);
    expect(gleicheEintraege({ a: "1" }, { a: "2" })).toBe(false);
    expect(gleicheEintraege({ a: "1" }, { a: "1", b: "" })).toBe(false);
    expect(gleicheEintraege({ a: null }, { b: null })).toBe(false);
  });
});
