import { randomUUID } from "node:crypto";
import { desc, eq, sql } from "drizzle-orm";
import { verlauf } from "../db/schema.mandant.js";
import type { Kontext } from "../kontext.js";

/** So viele Einträge bleiben je Konnektor; ältere fallen beim Schreiben weg. */
export const VERLAUF_HOECHSTENS = 1000;

export type Verlaufsart =
  | "angelegt"
  | "beispiel"
  | "umbenannt"
  | "schluessel"
  | "papierkorb"
  | "wiederhergestellt"
  | "datei-hochgeladen"
  | "datei-entfernt"
  | "aussaat"
  | "aenderungen"
  | "excel"
  | "paket"
  | "einstellungen";

export interface Verlaufseintrag {
  readonly zeitpunkt: number;
  readonly wer: string;
  readonly art: Verlaufsart;
  readonly angaben: Record<string, unknown>;
}

/** Hält eine Änderung fest und kürzt den Verlauf des Konnektors auf die Höchstzahl. */
export function vermerke(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  wer: string,
  art: Verlaufsart,
  angaben: Record<string, unknown> = {},
  jetzt = Date.now(),
): void {
  const db = ctx.mandanten.hole(mandantId);
  db.transaction((tx) => {
    tx.insert(verlauf)
      .values({
        id: randomUUID(),
        konnektorId,
        zeitpunkt: jetzt,
        wer,
        art,
        angaben: JSON.stringify(angaben),
      })
      .run();
    tx.run(sql`
      delete from verlauf where konnektor_id = ${konnektorId} and id not in (
        select id from verlauf where konnektor_id = ${konnektorId}
        order by zeitpunkt desc, rowid desc limit ${VERLAUF_HOECHSTENS}
      )`);
  });
}

export function leseVerlauf(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  anzahl = 100,
): Verlaufseintrag[] {
  return ctx.mandanten
    .hole(mandantId)
    .select()
    .from(verlauf)
    .where(eq(verlauf.konnektorId, konnektorId))
    // rowid entscheidet bei gleichem Zeitpunkt: zwei Änderungen in derselben Millisekunde.
    .orderBy(desc(verlauf.zeitpunkt), sql`rowid desc`)
    .limit(anzahl)
    .all()
    .map((z) => ({
      zeitpunkt: z.zeitpunkt,
      wer: z.wer,
      art: z.art as Verlaufsart,
      angaben: JSON.parse(z.angaben) as Record<string, unknown>,
    }));
}
