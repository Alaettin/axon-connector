import { sql } from "drizzle-orm";
import type { Kontext } from "../kontext.js";
import { holeEinstellungen } from "./konnektorEinstellungen.js";

/**
 * Hinweise zur Datenqualität: Stellen, die die DTI zwar annimmt, die aber vermutlich nicht
 * gewollt sind. Kein Fehler, deshalb kein Hindernis beim Speichern.
 *
 * * `asset-ohne-werte`: ein Asset ohne einen einzigen Wert.
 * * `dokument-fehlt`: andere Assets haben für diese Dokument-Eigenschaft eine Datei, dieses
 *   nicht. Eine Eigenschaft, die bei keinem Asset belegt ist, zählt nicht: das ist keine
 *   Lücke, sondern eine noch unbenutzte Spalte.
 * * `ohne-sprache`: ein mehrsprachiger Wert ohne Sprache, obwohl Sprachen festgelegt sind.
 *   Die DTI bekommt ihn dann für keine der gefragten Sprachen.
 */
export type Hinweisart = "asset-ohne-werte" | "dokument-fehlt" | "ohne-sprache";

export interface Hinweis {
  readonly art: Hinweisart;
  readonly itemId: string;
  readonly propertyId: string | null;
}

/** Höchstens so viele je Art; die Gesamtzahl kommt trotzdem vollständig mit. */
const JE_ART = 200;

export function pruefeDaten(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
): { hinweise: Hinweis[]; anzahl: Record<Hinweisart, number> } {
  const db = ctx.mandanten.hole(mandantId);
  const belegt = sql`(w.wert <> '' or w.datei_id is not null)`;

  const ohneWerte = db.all<{ itemId: string }>(sql`
    select i.item_id as itemId from items i
    where i.konnektor_id = ${konnektorId}
      and not exists (select 1 from werte w where w.konnektor_id = i.konnektor_id
                      and w.item_id = i.item_id and ${belegt})
    order by i.sortierung`);

  const dokumentFehlt = db.all<{ itemId: string; propertyId: string }>(sql`
    select i.item_id as itemId, e.property_id as propertyId
    from items i join eigenschaften e on e.konnektor_id = i.konnektor_id
    where i.konnektor_id = ${konnektorId} and e.typ = 'document'
      and exists (select 1 from werte w where w.konnektor_id = e.konnektor_id
                  and w.property_id = e.property_id and ${belegt})
      and not exists (select 1 from werte w where w.konnektor_id = i.konnektor_id
                      and w.item_id = i.item_id and w.property_id = e.property_id and ${belegt})
    order by e.sortierung, i.sortierung`);

  const sprachen = holeEinstellungen(ctx, mandantId, konnektorId).sprachen;
  const ohneSprache =
    sprachen.length === 0
      ? []
      : db.all<{ itemId: string; propertyId: string }>(sql`
          select w.item_id as itemId, w.property_id as propertyId
          from werte w join eigenschaften e
            on e.konnektor_id = w.konnektor_id and e.property_id = w.property_id
          where w.konnektor_id = ${konnektorId} and e.mlp = 1 and w.sprache = '' and ${belegt}
          order by e.sortierung`);

  return {
    hinweise: [
      ...ohneWerte.slice(0, JE_ART).map((z) => ({
        art: "asset-ohne-werte" as const,
        itemId: z.itemId,
        propertyId: null,
      })),
      ...dokumentFehlt.slice(0, JE_ART).map((z) => ({ art: "dokument-fehlt" as const, ...z })),
      ...ohneSprache.slice(0, JE_ART).map((z) => ({ art: "ohne-sprache" as const, ...z })),
    ],
    anzahl: {
      "asset-ohne-werte": ohneWerte.length,
      "dokument-fehlt": dokumentFehlt.length,
      "ohne-sprache": ohneSprache.length,
    },
  };
}
