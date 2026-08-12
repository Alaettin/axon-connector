import { and, eq } from "drizzle-orm";
import { konnektoren } from "../db/schema.steuer.js";
import { vergiss } from "../konnektorapi/aufloesung.js";
import type { Kontext } from "../kontext.js";
import {
  leseEinstellungen,
  schreibeEinstellungen,
  type Einstellungen,
} from "./einstellungen.js";
import { holeKonnektor } from "./konnektoren.js";

/**
 * Die Schalter je Konnektor lesen und setzen.
 *
 * Getrennt von `einstellungen.ts`, das nur die Form und die Vorgaben kennt und keine
 * Datenbank sieht. So laesst sich die Auslegung der Werte pruefen, ohne eine Datei
 * anzulegen.
 */

export function holeEinstellungen(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
): Einstellungen {
  holeKonnektor(ctx, mandantId, konnektorId);
  const zeile = ctx.steuer
    .select({ einstellungen: konnektoren.einstellungen })
    .from(konnektoren)
    .where(and(eq(konnektoren.mandantId, mandantId), eq(konnektoren.id, konnektorId)))
    .get();
  return leseEinstellungen(zeile?.einstellungen ?? "{}");
}

export function setzeEinstellungen(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  aenderung: Record<string, unknown>,
): Einstellungen {
  const k = holeKonnektor(ctx, mandantId, konnektorId);
  const neu = schreibeEinstellungen(holeEinstellungen(ctx, mandantId, konnektorId), aenderung);

  ctx.steuer
    .update(konnektoren)
    .set({ einstellungen: JSON.stringify(neu), geaendertAm: Date.now() })
    .where(and(eq(konnektoren.mandantId, mandantId), eq(konnektoren.id, konnektorId)))
    .run();

  /*
   * Den Vorrat gezielt leeren, nicht auf die Frist warten. Wer einen Schalter umlegt und
   * danach fuenf Sekunden lang die alte Antwort bekommt, haelt die Einstellung fuer kaputt.
   */
  vergiss(k.schluessel);
  return neu;
}
