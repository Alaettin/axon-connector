import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { kontingente, mandanten, mitgliedschaften, zaehler } from "../db/schema.steuer.js";
import { stillgelegt } from "../errors.js";
import type { Kontext } from "../kontext.js";

export interface Mandant {
  readonly id: string;
  readonly name: string;
  readonly status: string;
}

/**
 * Sorgt dafuer, dass es zu diesem Nutzer einen Arbeitsbereich gibt, und gibt ihn zurueck.
 *
 * **Bei der ersten Anmeldung entsteht genau einer je Nutzer**, samt Datei und
 * Kontingenten. Die Oberflaeche kennt keine Umschaltung, das Wort "Mandant" taucht dort
 * nicht auf; wer nur einen hat, soll es gar nicht lernen muessen.
 *
 * Idempotent, und das ist Absicht: aufgerufen wird es bei jeder Anmeldung **und** beim
 * Aufloesen einer bestehenden Sitzung. Ein gueltiges Cookie auf einer leeren Datenbank
 * (frisches Volume, zurueckgesetzte Entwicklungsumgebung) darf nicht in einem 500er enden.
 */
export function sicherstellenMandant(ctx: Kontext, nutzerId: string, anzeigename: string): Mandant {
  const vorhanden = ctx.steuer
    .select({ id: mandanten.id, name: mandanten.name, status: mandanten.status })
    .from(mitgliedschaften)
    .innerJoin(mandanten, eq(mandanten.id, mitgliedschaften.mandantId))
    .where(eq(mitgliedschaften.nutzerId, nutzerId))
    .get();
  if (vorhanden !== undefined) {
    // Die Datei wird auch hier angefasst: sie kann fehlen, obwohl die Zeile steht, etwa
    // nach einem Umzug. `hole` legt sie an und migriert sie.
    ctx.mandanten.hole(vorhanden.id);
    return vorhanden;
  }

  const id = randomUUID();
  const name = anzeigename.trim() === "" ? "Arbeitsbereich" : `Arbeitsbereich von ${anzeigename}`;

  ctx.steuer.transaction((tx) => {
    tx.insert(mandanten).values({ id, name }).run();
    tx.insert(mitgliedschaften).values({ mandantId: id, nutzerId }).run();
    tx.insert(kontingente).values({ mandantId: id }).run();
    tx.insert(zaehler).values({ mandantId: id }).run();
  });

  /*
   * Erst die Steuer-DB, dann die Datei. Andersherum bliebe im Fehlerfall eine
   * Mandantendatei ohne Eintrag stehen, die niemand mehr findet. So bleibt im schlimmsten
   * Fall ein Eintrag ohne Datei, und den legt der naechste Zugriff an.
   */
  ctx.mandanten.hole(id);
  return { id, name, status: "aktiv" };
}

/**
 * Der Arbeitsbereich zu einer Sitzung.
 *
 * Wirft 503, wenn er stillgelegt ist. Ein stillgelegter Mandant **behaelt seine Daten**,
 * geloescht wird nichts automatisch; nur antwortet nichts mehr.
 */
export function mandantVon(ctx: Kontext, nutzerId: string, anzeigename: string): Mandant {
  const mandant = sicherstellenMandant(ctx, nutzerId, anzeigename);
  if (mandant.status !== "aktiv") throw stillgelegt();
  return mandant;
}

export interface Kontingentstand {
  readonly konnektoren: { belegt: number; grenze: number };
  readonly ablageBytes: { belegt: number; grenze: number };
  readonly assets: { belegt: number; grenze: number };
}

/**
 * Der Stand der Kontingente.
 *
 * Aus mitgefuehrten Zaehlern, nicht aus einem Faecherlauf ueber alle Mandantendateien.
 * Das ist der benannte Preis der Trennung, und fuer drei Zahlen ist er billig.
 */
export function kontingentstand(ctx: Kontext, mandantId: string): Kontingentstand {
  const grenzen = ctx.steuer
    .select()
    .from(kontingente)
    .where(eq(kontingente.mandantId, mandantId))
    .get();
  const stand = ctx.steuer.select().from(zaehler).where(eq(zaehler.mandantId, mandantId)).get();
  return {
    konnektoren: { belegt: stand?.konnektoren ?? 0, grenze: grenzen?.maxKonnektoren ?? 0 },
    ablageBytes: { belegt: stand?.ablageBytes ?? 0, grenze: grenzen?.maxAblageBytes ?? 0 },
    assets: { belegt: stand?.assets ?? 0, grenze: grenzen?.maxAssets ?? 0 },
  };
}
