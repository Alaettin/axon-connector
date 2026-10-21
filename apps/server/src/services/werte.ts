import { sql } from "drizzle-orm";
import type { Kontext } from "../kontext.js";
import type { Einstellungen } from "./einstellungen.js";

/**
 * Der heisse Pfad: `POST /product/{itemId}/values`.
 *
 * Dieser Aufruf haengt in der DTI an der Erzeugung einer AAS und damit am Seitenaufbau
 * eines Viewers. Der Vorgaenger laedt an dieser Stelle eine `.xlsx` ueber eine Signed URL
 * und parst sie neu, **bei jedem Aufruf**; deshalb braucht er einen Cache-Proxy davor. Hier
 * ist es eine Abfrage ueber zwei Indizes.
 *
 * **Der Sprachrueckfall wird in der Abfrage entschieden**, nicht in JavaScript ueber
 * mehrere Runden: die Vorzugsliste wird zu einem Rang, und `row_number()` nimmt je
 * `propertyId` den ersten Treffer. Eine Schleife mit einer Abfrage je Sprache waere bei
 * fuenfzig Eigenschaften und drei Sprachen hundertfuenfzig Abfragen.
 */

/** Was in einer Zeile der Antwort stehen kann, nach dem Schema `ProductProperty`. */
export interface ProductProperty {
  propertyId: string;
  value: string | null;
  valueLanguage?: string;
  mimeType?: string | null;
  filename?: string | null;
  size?: number | null;
  /** Die Spec erlaubt `null`, wir liefern ohne Sprache `[]`. */
  languages?: string[];
  needsResolve?: boolean;
}

/** Eine Zeile, wie sie aus der Abfrage kommt. */
export interface Wertzeile {
  propertyId: string;
  sprache: string;
  wert: string;
  weg: string;
  dateiId: string | null;
  typ: string;
  dateiName: string | null;
  mimeType: string | null;
  groesse: number | null;
  hash: string | null;
}

export interface Anfrage {
  /** Die Vorzugsliste. Leer oder fehlend heisst **alle** Sprachvarianten. */
  readonly sprachen: string[];
  /** Sprachabhaengige und Dokument-Eigenschaften. Leer heisst alle. */
  readonly mitSprache: string[];
  /** Sprachunabhaengige Eigenschaften. */
  readonly ohneSprache: string[];
  /** War der Rumpf leer? Dann wird alles geliefert. */
  readonly allesLiefern: boolean;
}

/**
 * Liest den Anfragerumpf.
 *
 * `null` und `[]` sind an **jeder** Stelle gueltig, an der die Spec ein Array fuehrt, und
 * ein 500 darauf ist ein Konformitaetsfehler. Deshalb wird hier nichts abgewiesen, sondern
 * alles auf eine brauchbare Form gebracht. Ein fehlender Rumpf ist ebenfalls erlaubt, die
 * Spec markiert `requestBody` nicht als `required`.
 */
export function leseAnfrage(roh: unknown): Anfrage {
  const körper = (typeof roh === "object" && roh !== null ? roh : {}) as Record<string, unknown>;
  const mitObj = (körper["propertiesWithLanguage"] ?? {}) as Record<string, unknown>;
  const ohneObj = (körper["propertiesWithoutLanguage"] ?? {}) as Record<string, unknown>;

  const liste = (wert: unknown): string[] =>
    Array.isArray(wert) ? wert.filter((w): w is string => typeof w === "string") : [];

  const sprachen = liste(mitObj["languages"]);
  const mitSprache = liste(mitObj["propertyIds"]);
  const ohneSprache = liste(ohneObj["propertyIds"]);

  return {
    sprachen,
    mitSprache,
    ohneSprache,
    allesLiefern:
      sprachen.length === 0 && mitSprache.length === 0 && ohneSprache.length === 0,
  };
}

/**
 * Holt die Werte, in einer Abfrage.
 *
 * @param sprachen Die Vorzugsliste, bereits um den Rueckfall ergaenzt. Leer heisst: alle
 * Varianten zurueckgeben, dann faellt die Rangbildung weg.
 * @param propertyIds Leer heisst: alle Eigenschaften dieses Konnektors.
 */
export function holeWerte(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  itemId: string,
  propertyIds: string[],
  sprachen: string[],
): Wertzeile[] {
  const db = ctx.mandanten.hole(mandantId);

  const felder = sql`
    w.property_id as propertyId, w.sprache as sprache, w.wert as wert, w.weg as weg,
    w.datei_id as dateiId, e.typ as typ,
    d.name as dateiName, d.mime_type as mimeType, d.groesse as groesse, d.hash as hash
  `;
  const quelle = sql`
    from werte w
    join eigenschaften e
      on e.konnektor_id = w.konnektor_id and e.property_id = w.property_id
    left join dateien d on d.id = w.datei_id
    where w.konnektor_id = ${konnektorId} and w.item_id = ${itemId}
  `;
  const nurDiese =
    propertyIds.length === 0
      ? sql``
      : sql` and w.property_id in (${sql.join(
          propertyIds.map((p) => sql`${p}`),
          sql`, `,
        )})`;

  if (sprachen.length === 0) {
    /*
     * Ein leeres `languages` bedeutet **alle**, nicht **keine**. Dann stehen mehrere
     * `ProductProperty` mit derselben `propertyId` im Antwortarray, unterschieden allein
     * durch `valueLanguage`. Wer die Antwort nach `propertyId` schluesselt, verliert
     * Sprachen.
     */
    return db.all<Wertzeile>(sql`select ${felder} ${quelle}${nurDiese} order by w.property_id, w.sprache`);
  }

  /*
   * Die Vorzugsliste wird zu einem Rang. `row_number() over (partition by ...)` waehlt je
   * `propertyId` den ersten Treffer, und `rang < 999` wirft die Sprachen weg, die gar
   * nicht angefragt waren: **kein** stiller Rueckfall auf eine Sprache, die niemand
   * verlangt hat. Wer den will, setzt `sprachRueckfall` und bekommt `en` in dieser Liste.
   *
   * Ein leeres Sprachkennzeichen (sprachunabhaengiger Wert) rangiert immer mit, sonst
   * fiele ein Wert ohne Sprache bei jeder Anfrage mit Sprachliste heraus.
   */
  const rang = sql`case w.sprache when '' then 0 ${sql.join(
    sprachen.map((s, i) => sql`when ${s} then ${i + 1}`),
    sql` `,
  )} else 999 end`;

  return db.all<Wertzeile>(sql`
    select * from (
      select ${felder}, ${rang} as rang,
             row_number() over (partition by w.property_id order by ${rang}, w.sprache) as rn
      ${quelle}${nurDiese}
    ) where rn = 1 and rang < 999
    order by propertyId
  `);
}

/** Die Sprachliste, um den eingestellten Rueckfall ergaenzt. */
export function mitRueckfall(sprachen: string[], einstellungen: Einstellungen): string[] {
  if (sprachen.length === 0) return [];
  if (einstellungen.sprachRueckfall !== "en") return sprachen;
  return sprachen.includes("en") ? sprachen : [...sprachen, "en"];
}
