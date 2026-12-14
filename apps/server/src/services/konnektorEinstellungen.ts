import { and, eq } from "drizzle-orm";
import { konnektoren } from "../db/schema.steuer.js";
import { neueFassung } from "../konnektorapi/aufloesung.js";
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
   * Eine neue Fassung, nicht nur den Vorrat leeren. Ein Schalter wie `propertyTypeFormat`
   * aendert die Antwort von `/model`, und die Fassung ist deren ETag: ohne das Hochzaehlen
   * bekaeme die Gegenseite nach dem Umschalten eine 304 auf die alte Antwort. `neueFassung`
   * leert den Vorrat mit, wer umschaltet, wartet also auch keine fuenf Sekunden.
   */
  neueFassung(ctx, mandantId, konnektorId, k.schluessel);
  return neu;
}

/**
 * Nimmt Sprachen in die gepflegte Liste auf, ohne vorhandene zu entfernen. Nach einem Import
 * soll die Liste zeigen, was in den Daten steht, statt „Noch keine Sprache“.
 */
export function ergaenzeSprachen(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  sprachen: readonly string[],
): void {
  const bisher = holeEinstellungen(ctx, mandantId, konnektorId).sprachen;
  const fehlend = sprachen.filter((s) => s !== "" && !bisher.includes(s));
  if (fehlend.length === 0) return;
  setzeEinstellungen(ctx, mandantId, konnektorId, { sprachen: [...bisher, ...fehlend] });
}
