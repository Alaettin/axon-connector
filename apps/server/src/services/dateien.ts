import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { zaehler } from "../db/schema.steuer.js";
import { dateien, inhalte } from "../db/schema.mandant.js";
import { kontingentErschoepft, notFound } from "../errors.js";
import type { Kontext } from "../kontext.js";
import { kontingentstand } from "./mandanten.js";
import { mimeAusName } from "./mime.js";

export interface DateiEintrag {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly groesse: number;
  /** `datenbank` oder `ablage`. Fuer den Nutzer die Erklaerung fuer Ladezeiten. */
  readonly wo: "datenbank" | "ablage";
}

function wo(hash: string | null): "datenbank" | "ablage" {
  return hash === null ? "datenbank" : "ablage";
}

export function listeDateien(ctx: Kontext, mandantId: string, konnektorId: string): DateiEintrag[] {
  const db = ctx.mandanten.hole(mandantId);
  return db
    .select({
      id: dateien.id,
      name: dateien.name,
      mimeType: dateien.mimeType,
      groesse: dateien.groesse,
      hash: dateien.hash,
    })
    .from(dateien)
    .where(eq(dateien.konnektorId, konnektorId))
    .all()
    .map(({ hash, ...rest }) => ({ ...rest, wo: wo(hash) }));
}

/**
 * Nimmt eine Datei an.
 *
 * **Unter der Schwelle in die Mandanten-DB, darueber in die Ablage.** SQLite ist bei
 * Datensaetzen unter etwa 100 KB schneller als das Dateisystem, darueber verliert es, und
 * diese Grenze verlaeuft mitten durch unseren Bestand: Vorschaubild 8 KB, Datenblatt 2 MB,
 * CAD-Zeichnung 40 MB. Der Gewinn ist doppelt: die haeufigsten und kleinsten Dateien
 * kosten keinen Netzaufruf und erzeugen keine Zehntausende winziger Objekte, und der Rest
 * belastet die Datenbankdatei nicht.
 *
 * Der Typ kommt aus der **Endung**, siehe `mime.ts`.
 */
export async function nimmDatei(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  name: string,
  daten: Buffer,
): Promise<DateiEintrag> {
  const groesse = daten.byteLength;
  const stand = kontingentstand(ctx, mandantId);
  if (stand.ablageBytes.belegt + groesse > stand.ablageBytes.grenze) {
    throw kontingentErschoepft("The storage quota is used up.", {
      wert: "ablage",
      ...stand.ablageBytes,
    });
  }

  const id = randomUUID();
  const mimeType = mimeAusName(name);
  const db = ctx.mandanten.hole(mandantId);

  if (groesse < ctx.env.ablageSchwelleBytes) {
    db.insert(dateien).values({ id, konnektorId, name, mimeType, groesse, inhalt: daten }).run();
    erhoeheBelegung(ctx, mandantId, groesse);
    return { id, name, mimeType, groesse, wo: "datenbank" };
  }

  /*
   * Erst die Bytes, dann der Verweis. Genau andersherum als beim Loeschen, und aus
   * demselben Grund: ein Verweis auf eine fehlende Datei ist der schlimmere Zustand. Bricht
   * es zwischen beiden Schritten ab, liegt eine Datei ohne Verweis da, und die holt der
   * Kehrlauf.
   */
  const { hash } = await ctx.ablage.schreibe(mandantId, daten);

  let neuerInhalt = false;
  db.transaction((tx) => {
    const vorhanden = tx.select().from(inhalte).where(eq(inhalte.hash, hash)).get();
    if (vorhanden === undefined) {
      tx.insert(inhalte).values({ hash, groesse, verweise: 1 }).run();
      neuerInhalt = true;
    } else {
      tx.update(inhalte)
        .set({ verweise: sql`${inhalte.verweise} + 1` })
        .where(eq(inhalte.hash, hash))
        .run();
    }
    tx.insert(dateien).values({ id, konnektorId, name, mimeType, groesse, hash }).run();
  });

  // Nur neue Inhalte kosten Platz. Dieselbe Datei ein zweites Mal ist ein Verweis mehr
  // und kein Byte mehr, und genau das ist der Gewinn der Inhaltsadressierung.
  if (neuerInhalt) erhoeheBelegung(ctx, mandantId, groesse);
  return { id, name, mimeType, groesse, wo: "ablage" };
}

export async function lisDateiInhalt(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  dateiId: string,
): Promise<{ eintrag: DateiEintrag; daten: Buffer }> {
  const db = ctx.mandanten.hole(mandantId);
  const zeile = db
    .select()
    .from(dateien)
    .where(and(eq(dateien.konnektorId, konnektorId), eq(dateien.id, dateiId)))
    .get();
  if (zeile === undefined) throw notFound("datei-unbekannt", "Unknown file.");

  const daten =
    zeile.hash === null
      ? Buffer.from(zeile.inhalt as Uint8Array)
      : await ctx.ablage.lies(mandantId, zeile.hash);

  return {
    eintrag: {
      id: zeile.id,
      name: zeile.name,
      mimeType: zeile.mimeType,
      groesse: zeile.groesse,
      wo: wo(zeile.hash),
    },
    daten,
  };
}

/**
 * Entfernt eine Datei. Erst die Datenbank, dann die Bytes, und die Bytes nur, wenn kein
 * Verweis mehr auf sie zeigt.
 */
export async function entferneDatei(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  dateiId: string,
): Promise<void> {
  const db = ctx.mandanten.hole(mandantId);
  let freiZuGeben: { hash: string; groesse: number } | null = null;
  let inlineGroesse = 0;

  db.transaction((tx) => {
    const zeile = tx
      .select({ hash: dateien.hash, groesse: dateien.groesse })
      .from(dateien)
      .where(and(eq(dateien.konnektorId, konnektorId), eq(dateien.id, dateiId)))
      .get();
    if (zeile === undefined) throw notFound("datei-unbekannt", "Unknown file.");

    tx.delete(dateien)
      .where(and(eq(dateien.konnektorId, konnektorId), eq(dateien.id, dateiId)))
      .run();

    if (zeile.hash === null) {
      inlineGroesse = zeile.groesse;
      return;
    }

    tx.update(inhalte)
      .set({ verweise: sql`max(0, ${inhalte.verweise} - 1)` })
      .where(eq(inhalte.hash, zeile.hash))
      .run();

    const rest = tx.select().from(inhalte).where(eq(inhalte.hash, zeile.hash)).get();
    if (rest !== undefined && rest.verweise === 0) {
      tx.delete(inhalte).where(eq(inhalte.hash, zeile.hash)).run();
      freiZuGeben = { hash: rest.hash, groesse: rest.groesse };
    }
  });

  if (freiZuGeben !== null) {
    const frei = freiZuGeben as { hash: string; groesse: number };
    await ctx.ablage.entferne(mandantId, [frei.hash]);
    erhoeheBelegung(ctx, mandantId, -frei.groesse);
  } else if (inlineGroesse > 0) {
    erhoeheBelegung(ctx, mandantId, -inlineGroesse);
  }
}

/**
 * Fuehrt den Belegungszaehler nach. Er zaehlt **alle** Bytes eines Arbeitsbereichs, die in
 * der Mandanten-DB liegenden kleinen Dateien eingeschlossen: fuer ein Kontingent ist die
 * Frage, wie viel Platz jemand belegt, nicht wo.
 */
function erhoeheBelegung(ctx: Kontext, mandantId: string, delta: number): void {
  ctx.steuer
    .update(zaehler)
    .set({ ablageBytes: sql`max(0, ${zaehler.ablageBytes} + ${delta})` })
    .where(eq(zaehler.mandantId, mandantId))
    .run();
}
