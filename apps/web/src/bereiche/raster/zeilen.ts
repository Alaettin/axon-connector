import type { BestandEigenschaft } from "@/daten/typen";

/** Was Raster und Teilkomponenten gemeinsam kennen. */

export const ZEILENHOEHE = 36;

export type Richtung = "unten" | "oben" | "rechts" | "links";

/** Wie eine Bearbeitung endet: an Ort und Stelle, verworfen oder mit einem Schritt weiter. */
export type Ende = "fertig" | "abbruch" | Richtung;

export type Zeile =
  | { art: "ebene"; level: number; name: string }
  | { art: "plusEbene" }
  | { art: "punkt"; e: BestandEigenschaft }
  | { art: "plusPunkt" };

export function ohne<T>(v: Record<string, T>, schluessel: string): Record<string, T> {
  const neu = { ...v };
  delete neu[schluessel];
  return neu;
}
