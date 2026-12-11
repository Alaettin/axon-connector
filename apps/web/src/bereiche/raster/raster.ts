/**
 * Die Logik des Rasters ohne React: Auswahl, Zwischenablage, Ausfüllen, Verlauf.
 *
 * Eigene Datei, damit sie sich ohne Browser prüfen lässt (`test/raster.test.ts`). Das Raster
 * selbst (`AssetsUndWerte.tsx`) übersetzt nur zwischen diesen Koordinaten und seinen Zellen.
 *
 * Koordinaten: `z` ist die Zeile im Raster, `s` die **Teilspalte**. Stehen die Sprachen
 * nebeneinander, hat jedes Asset so viele Teilspalten wie Sprachen, sonst genau eine.
 */

export interface Punkt {
  z: number;
  s: number;
}

export interface Bereich {
  z0: number;
  z1: number;
  s0: number;
  s1: number;
}

/** Das Rechteck zwischen zwei Ecken, gleich in welcher Reihenfolge sie gesetzt wurden. */
export function bereichVon(a: Punkt, b: Punkt): Bereich {
  return {
    z0: Math.min(a.z, b.z),
    z1: Math.max(a.z, b.z),
    s0: Math.min(a.s, b.s),
    s1: Math.max(a.s, b.s),
  };
}

/**
 * Die nächste wählbare Zeile in Schrittrichtung, oder die bisherige, wenn es keine gibt.
 * Plus-Zeilen und Zeilen ohne Feld werden übersprungen, damit eine Pfeiltaste nie ins Leere
 * führt.
 */
export function naechsteZeile(
  z: number,
  schritt: 1 | -1,
  anzahl: number,
  waehlbar: (z: number) => boolean,
): number {
  for (let n = z + schritt; n >= 0 && n < anzahl; n += schritt) {
    if (waehlbar(n)) return n;
  }
  return z;
}

/** Die wählbaren Zeilen ab `z` (einschließlich), höchstens `anzahl` Stück. */
export function zeilenAb(z: number, anzahl: number, gesamt: number, waehlbar: (z: number) => boolean): number[] {
  const liste: number[] = [];
  for (let n = z; n < gesamt && liste.length < anzahl; n += 1) {
    if (waehlbar(n)) liste.push(n);
  }
  return liste;
}

/**
 * Text aus der Zwischenablage als Tabelle, so wie Excel und Google Sheets ihn schreiben:
 * Tabulator zwischen den Spalten, Zeilenumbruch zwischen den Zeilen, ein Feld mit Tabulator,
 * Umbruch oder Anführungszeichen steht in Anführungszeichen, `""` ist ein Anführungszeichen.
 *
 * Der abschließende Umbruch, den Excel immer anhängt, ist keine leere letzte Zeile.
 */
export function tsvLesen(text: string): string[][] {
  const zeilen: string[][] = [];
  let zeile: string[] = [];
  let feld = "";
  let i = 0;
  let amFeldanfang = true;
  while (i < text.length) {
    const c = text[i] as string;
    if (amFeldanfang && c === '"') {
      // Ein Feld in Anführungszeichen läuft bis zum einzelnen schließenden Zeichen.
      let ende = i + 1;
      let inhalt = "";
      let geschlossen = false;
      while (ende < text.length) {
        const d = text[ende] as string;
        if (d === '"') {
          if (text[ende + 1] === '"') {
            inhalt += '"';
            ende += 2;
            continue;
          }
          geschlossen = true;
          ende += 1;
          break;
        }
        inhalt += d;
        ende += 1;
      }
      const danach = text[ende];
      if (geschlossen && (danach === undefined || danach === "\t" || danach === "\n" || danach === "\r")) {
        feld = inhalt;
        i = ende;
        amFeldanfang = false;
        continue;
      }
      // Kein sauberes Feld in Anführungszeichen: das Zeichen gilt wörtlich.
    }
    amFeldanfang = false;
    if (c === "\t") {
      zeile.push(feld);
      feld = "";
      amFeldanfang = true;
    } else if (c === "\r" || c === "\n") {
      zeile.push(feld);
      zeilen.push(zeile);
      zeile = [];
      feld = "";
      amFeldanfang = true;
      if (c === "\r" && text[i + 1] === "\n") i += 1;
    } else {
      feld += c;
    }
    i += 1;
  }
  if (!amFeldanfang || feld !== "" || zeile.length > 0) {
    zeile.push(feld);
    zeilen.push(zeile);
  }
  return zeilen;
}

/** Eine Tabelle als Text für die Zwischenablage, lesbar für Excel und `tsvLesen`. */
export function tsvSchreiben(zeilen: string[][]): string {
  const feld = (w: string) => (/[\t\n\r"]/.test(w) ? `"${w.replaceAll('"', '""')}"` : w);
  return zeilen.map((z) => z.map(feld).join("\t")).join("\r\n");
}

/**
 * Ausfüllen nach unten (Strg+D) oder nach rechts (Strg+R): jede Zelle des Bereichs bekommt
 * den Inhalt der ersten Zeile beziehungsweise ersten Spalte. Geliefert werden die Paare
 * Quelle und Ziel; die Quellen selbst sind keine Ziele.
 *
 * Besteht der Bereich nur aus einer Zeile (unten) oder Spalte (rechts), kommt die Quelle wie
 * in Excel von davor: aus der Zeile darüber, der Spalte links. `davor` liefert sie, oder
 * `null`, wenn es keine gibt.
 */
export function fuellPaare(
  b: Bereich,
  richtung: "unten" | "rechts",
  zeilen: number[],
  davor: (p: Punkt) => Punkt | null,
): { von: Punkt; nach: Punkt }[] {
  const paare: { von: Punkt; nach: Punkt }[] = [];
  if (richtung === "unten") {
    const [erste, ...rest] = zeilen;
    if (erste === undefined) return paare;
    for (let s = b.s0; s <= b.s1; s += 1) {
      if (rest.length === 0) {
        const von = davor({ z: erste, s });
        if (von !== null) paare.push({ von, nach: { z: erste, s } });
        continue;
      }
      for (const z of rest) paare.push({ von: { z: erste, s }, nach: { z, s } });
    }
    return paare;
  }
  for (const z of zeilen) {
    if (b.s0 === b.s1) {
      const von = davor({ z, s: b.s0 });
      if (von !== null) paare.push({ von, nach: { z, s: b.s0 } });
      continue;
    }
    for (let s = b.s0 + 1; s <= b.s1; s += 1) paare.push({ von: { z, s: b.s0 }, nach: { z, s } });
  }
  return paare;
}

/** Verlauf der Entwurfsstände für Rückgängig und Wiederholen. Er gilt nur für Ungespeichertes. */
export interface Verlauf<T> {
  zurueck: T[];
  vor: T[];
}

export const VERLAUF_TIEFE = 100;

/** Einen Stand merken, bevor er sich ändert. Ein neuer Schritt verwirft, was wiederholbar war. */
export function merke<T>(v: Verlauf<T>, stand: T, tiefe = VERLAUF_TIEFE): Verlauf<T> {
  return { zurueck: [...v.zurueck, stand].slice(-tiefe), vor: [] };
}

/** Einen Schritt zurück: liefert den Stand, der gelten soll, oder `null`, wenn nichts da ist. */
export function zurueck<T>(v: Verlauf<T>, jetzt: T): { verlauf: Verlauf<T>; stand: T } | null {
  const stand = v.zurueck.at(-1);
  if (stand === undefined) return null;
  return { verlauf: { zurueck: v.zurueck.slice(0, -1), vor: [...v.vor, jetzt] }, stand };
}

/** Einen zurückgenommenen Schritt wiederholen. */
export function wiederhole<T>(v: Verlauf<T>, jetzt: T): { verlauf: Verlauf<T>; stand: T } | null {
  const stand = v.vor.at(-1);
  if (stand === undefined) return null;
  return { verlauf: { zurueck: [...v.zurueck, jetzt], vor: v.vor.slice(0, -1) }, stand };
}

/** Zwei Sammlungen von Entwürfen mit gleichem Inhalt, unabhängig vom Objekt. */
export function gleicheEintraege(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  if (a === b) return true;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && a[k] === b[k]);
}
