import { and, eq, isNull, sql } from "drizzle-orm";
import { konnektoren, mandanten } from "../db/schema.steuer.js";
import type { Kontext } from "../kontext.js";
import { leseEinstellungen, type Einstellungen } from "../services/einstellungen.js";
import { nichtErreichbar, schluesselUnbekannt } from "./ergebnis.js";

/**
 * Vom Schluessel in der Adresse auf Mandant, Konnektor und Einstellungen.
 *
 * Das ist der erste Schritt **jeder** oeffentlichen Anfrage, also der Ort, an dem sich
 * Sparsamkeit lohnt. Der Vorgaenger laedt an dieser Stelle eine Excel-Datei ueber eine
 * Signed URL und parst sie neu, bei jedem Aufruf und noch vor dem Routing.
 */

export interface Aufloesung {
  readonly konnektorId: string;
  readonly mandantId: string;
  readonly name: string;
  readonly appVersion: string;
  readonly specVersion: string;
  readonly fassung: number;
  readonly einstellungen: Einstellungen;
}

/**
 * Ein kleiner Zwischenspeicher im Prozess.
 *
 * Kurz gehalten, mit Absicht: ein neu erzeugter Schluessel muss den alten **schnell**
 * ungueltig machen, sonst antwortet der Dienst nach dem Erneuern noch minutenlang auf den
 * alten. Fuenf Sekunden nehmen dem heissen Pfad die Abfrage bei einem Sturm von Aufrufen
 * und lassen eine Aenderung trotzdem sofort genug durchschlagen.
 *
 * Das Erneuern und das Loeschen raeumen zusaetzlich gezielt auf, siehe `vergiss`.
 */
const FRIST_MS = 5_000;
/**
 * Obergrenze des Vorrats. Auch unbekannte Schlüssel werden gemerkt, und wer Zufallsschlüssel
 * schickt, ließe die Map sonst ohne Ende wachsen.
 */
export const VORRAT_HOECHSTENS = 10_000;
const vorrat = new Map<string, { wert: Aufloesung | null; bis: number }>();

/** Nur für Tests: wie viele Einträge der Vorrat gerade hält. */
export function vorratsgroesse(): number {
  return vorrat.size;
}

function merke(schluessel: string, wert: Aufloesung | null, jetzt: number): void {
  if (vorrat.size >= VORRAT_HOECHSTENS) {
    for (const [s, eintrag] of vorrat) if (eintrag.bis <= jetzt) vorrat.delete(s);
    // Alle noch frisch: dann ist es ein Sturm, und ein leerer Vorrat kostet nur Abfragen.
    if (vorrat.size >= VORRAT_HOECHSTENS) vorrat.clear();
  }
  vorrat.set(schluessel, { wert, bis: jetzt + FRIST_MS });
}

/** Nach dem Erneuern oder Loeschen eines Schluessels. Nicht auf die Frist warten. */
export function vergiss(schluessel: string): void {
  vorrat.delete(schluessel);
}

/** Nur fuer Tests: den ganzen Vorrat leeren. */
export function vergissAlles(): void {
  vorrat.clear();
}

/**
 * Loest den Schluessel auf. Wirft, wenn er unbekannt ist, der Name nicht passt oder der
 * Arbeitsbereich stillgelegt wurde.
 *
 * Der Name im zweiten Pfadsegment wird **mitgeprueft**. Er ist kein Geheimnis und traegt
 * nichts zur Sicherheit bei, aber eine Basis-Adresse, bei der jemand den Namen vertippt
 * hat, soll auffallen und nicht stillschweigend die Daten eines anderen Konnektors
 * liefern, der zufaellig denselben Schluessel traegt. Da der Schluessel eindeutig ist,
 * heisst das praktisch: ein falscher Name faellt sofort auf.
 */
export function loeseAuf(ctx: Kontext, schluessel: string, name: string): Aufloesung {
  const jetzt = Date.now();
  const gemerkt = vorrat.get(schluessel);
  const treffer =
    gemerkt !== undefined && gemerkt.bis > jetzt ? gemerkt.wert : hole(ctx, schluessel);

  if (gemerkt === undefined || gemerkt.bis <= jetzt) {
    merke(schluessel, treffer, jetzt);
  }

  if (treffer === null) throw schluesselUnbekannt();
  if (treffer.name !== name) throw schluesselUnbekannt();
  return treffer;
}

function hole(ctx: Kontext, schluessel: string): Aufloesung | null {
  const zeile = ctx.steuer
    .select({
      id: konnektoren.id,
      mandantId: konnektoren.mandantId,
      name: konnektoren.name,
      appVersion: konnektoren.appVersion,
      specVersion: konnektoren.specVersion,
      fassung: konnektoren.fassung,
      einstellungen: konnektoren.einstellungen,
      mandantStatus: mandanten.status,
    })
    .from(konnektoren)
    .innerJoin(mandanten, eq(mandanten.id, konnektoren.mandantId))
    .where(and(eq(konnektoren.schluessel, schluessel), isNull(konnektoren.entferntAm)))
    .get();

  if (zeile === undefined) return null;
  /*
   * Ein stillgelegter Mandant behaelt seine Daten, seine Konnektoren antworten mit 503.
   * Das ist ausdruecklich **nicht** 401: der Schluessel stimmt, die Gegenseite hat nichts
   * falsch gemacht, und ein 401 schickte sie auf die Suche nach einem neuen Schluessel.
   */
  if (zeile.mandantStatus !== "aktiv") throw nichtErreichbar();

  return {
    konnektorId: zeile.id,
    mandantId: zeile.mandantId,
    name: zeile.name,
    appVersion: zeile.appVersion,
    specVersion: zeile.specVersion,
    fassung: zeile.fassung,
    einstellungen: leseEinstellungen(zeile.einstellungen),
  };
}

/**
 * Zaehlt die Fassung hoch und vergisst den Vorrat.
 *
 * Nach jeder Aenderung an Modell, Hierarchie, Items oder Werten. Die Fassung ist zugleich
 * der Schluessel des Antwort-Zwischenspeichers und der ETag nach aussen; wer sie nicht
 * hochzaehlt, liefert nach einer Aenderung die alte Antwort und merkt es nicht.
 */
export function neueFassung(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  schluessel: string,
): void {
  ctx.steuer
    .update(konnektoren)
    .set({ fassung: sql`${konnektoren.fassung} + 1`, geaendertAm: Date.now() })
    .where(and(eq(konnektoren.mandantId, mandantId), eq(konnektoren.id, konnektorId)))
    .run();
  vergiss(schluessel);
}
