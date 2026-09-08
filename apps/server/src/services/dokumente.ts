import { sql } from "drizzle-orm";
import { dateien } from "../db/schema.mandant.js";
import { eq } from "drizzle-orm";
import type { Kontext } from "../kontext.js";
import type { Einstellungen } from "./einstellungen.js";
import { wegFuerDokument, type Weg } from "./mime.js";
import type { ProductProperty, Wertzeile } from "./werte.js";

/**
 * Dokumente: die drei Abholwege und die Aufloesung eines Tickets.
 *
 * **Der Ticketwert ist die `propertyId` selbst.** Die Spec laesst offen, was `propertyId`
 * in der Antwort von `/documents` bedeutet, und der Vorgaenger setzt dort den Dateinamen
 * ein, waehrend `/values` den Datenpunktnamen liefert: dasselbe Feld, zwei Bedeutungen.
 * Faellt der Ticketwert mit der `propertyId` zusammen, loest sich die Frage auf, statt
 * beantwortet zu werden. Der Guide nennt genau das als einfachste Form.
 */

/**
 * Chunkweise nach Base64.
 *
 * Ein zeichenweiser Aufbau ist quadratisch, und eine CAD-Zeichnung hat 40 MB. Uebernommen
 * aus dem Excel Connector, dort mit derselben Begruendung.
 */
export function nachBase64(bytes: Uint8Array): string {
  const STUECK = 0x8000;
  let roh = "";
  for (let i = 0; i < bytes.length; i += STUECK) {
    const teil = bytes.subarray(i, Math.min(i + STUECK, bytes.length));
    roh += String.fromCharCode(...teil);
  }
  return Buffer.from(roh, "binary").toString("base64");
}

/**
 * Bringt einen Dateinamen auf das Muster der Spec.
 *
 * `^[A-Za-z0-9_-]+\.?[A-Za-z0-9_-]+$`, also Buchstaben, Ziffern, Bindestrich, Unterstrich
 * und **hoechstens ein** Punkt, weder am Anfang noch am Ende, mindestens zwei Zeichen.
 *
 * Das schliesst gewoehnliche Kundendateinamen aus: `Bedienungsanleitung (DE).pdf` passt
 * nicht, `Prüfbericht.pdf` auch nicht. Ein Name, der das Muster verletzt, laesst die
 * Antwort am Vertragstest der Gegenseite scheitern, also wird er hier umgeschrieben statt
 * ungeprueft durchgereicht. Beim Hochladen wird das zusaetzlich gemeldet, damit es niemand
 * erst in der DTI bemerkt.
 */
export function filenameNachSpec(roh: string): string | null {
  const punkt = roh.lastIndexOf(".");
  const hatEndung = punkt > 0 && punkt < roh.length - 1;
  const stamm = hatEndung ? roh.slice(0, punkt) : roh;
  const endung = hatEndung ? roh.slice(punkt + 1) : "";

  const saeubern = (teil: string) =>
    teil
      .normalize("NFKD")
      // Umlaute und Akzente verlieren beim Zerlegen ihre Zeichen, der Rest wird ersetzt.
      .replace(/[^A-Za-z0-9_-]+/g, "-")
      .replace(/-{2,}/g, "-")
      .replace(/^-|-$/g, "");

  const sauberStamm = saeubern(stamm);
  const sauberEndung = saeubern(endung);
  if (sauberStamm === "") return null;

  const zusammen = sauberEndung === "" ? sauberStamm : `${sauberStamm}.${sauberEndung}`;
  // Das Muster verlangt mindestens zwei Zeichen, ein einzelnes reicht nicht.
  if (zusammen.length < 2) return null;
  return zusammen.slice(0, 2048);
}

/** Alle Sprachen je Eigenschaft, fuer das Feld `languages` an Dokumenten. */
function sprachenJeEigenschaft(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  itemId: string,
  propertyIds: string[],
): Map<string, string[]> {
  const raus = new Map<string, string[]>();
  if (propertyIds.length === 0) return raus;

  const db = ctx.mandanten.hole(mandantId);
  const zeilen = db.all<{ propertyId: string; sprache: string }>(sql`
    select property_id as propertyId, sprache
    from werte
    where konnektor_id = ${konnektorId} and item_id = ${itemId}
      and property_id in (${sql.join(
        propertyIds.map((p) => sql`${p}`),
        sql`, `,
      )})
      and sprache <> ''
    order by property_id, sprache
  `);
  for (const z of zeilen) {
    const bisher = raus.get(z.propertyId) ?? [];
    bisher.push(z.sprache);
    raus.set(z.propertyId, bisher);
  }
  return raus;
}

/**
 * Wandelt die Zeilen aus der Datenbank in die Antwort der Spec.
 *
 * @param aufloesen `true` bei `/documents`: dann wird ein Ticket **eingeloest**, der Inhalt
 * geliefert und `needsResolve` steht auf `false`. Bei `/values` bleibt das Ticket ein
 * Ticket.
 */
export async function nachAussen(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  itemId: string,
  zeilen: Wertzeile[],
  einstellungen: Einstellungen,
  aufloesen: boolean,
): Promise<ProductProperty[]> {
  const dokumentIds = zeilen.filter((z) => z.typ === "document").map((z) => z.propertyId);
  const sprachen = sprachenJeEigenschaft(ctx, mandantId, konnektorId, itemId, dokumentIds);

  const mitMimeType = aufloesen ? einstellungen.documentsMimeType : einstellungen.valuesMimeType;
  const mitFilename = aufloesen ? einstellungen.documentsFilename : einstellungen.valuesFilename;

  const raus: ProductProperty[] = [];
  for (const z of zeilen) {
    if (z.typ !== "document") {
      raus.push({
        propertyId: z.propertyId,
        value: z.wert,
        ...(z.sprache === "" ? {} : { valueLanguage: z.sprache }),
      });
      continue;
    }

    const dateiname = z.dateiName === null ? null : filenameNachSpec(z.dateiName);
    const gemeinsam: ProductProperty = {
      propertyId: z.propertyId,
      value: null,
      ...(z.sprache === "" ? {} : { valueLanguage: z.sprache }),
      ...(mitMimeType ? { mimeType: z.mimeType } : {}),
      ...(mitFilename ? { filename: dateiname } : {}),
      size: z.groesse ?? 0,
      languages: sprachen.get(z.propertyId) ?? null,
    };

    /*
     * **Der Weg wird abgeleitet, nicht gelesen.** Bei einem gespeicherten Dokument laesst
     * der Guide keine Wahl, siehe `wegFuerDokument`. Die Ableitung steht hier und nicht
     * allein auf dem Schreibweg, damit Altbestand richtig herauskommt, auch bevor die
     * Normalisierung gelaufen ist.
     */
    const weg = wegFuerDokument(z.weg as Weg, z.mimeType);

    /*
     * `By Reference`: der Wert ist eine Adresse, die die **DTI** abruft, nicht wir. Deshalb
     * gibt es an dieser Stelle keinen SSRF-Fall: unser Server holt hier nichts.
     */
    if (weg === "referenz") {
      raus.push({ ...gemeinsam, value: z.wert, needsResolve: false });
      continue;
    }

    /*
     * `By Ticket`, aber nur bei `/values`. Bei `/documents` wird das Ticket eingeloest, und
     * dann geht der Inhalt selbst hinaus.
     *
     * Ein Bild kommt hier nie an: `wegFuerDokument` gibt fuer Bilder `wert` zurueck. Der
     * Guide verbietet den Ticketweg fuer Bilder ausdruecklich, und die OpenAPI verlangt
     * fuer Bilder sogar Base64.
     */
    if (weg === "ticket" && !aufloesen) {
      raus.push({ ...gemeinsam, value: z.propertyId, needsResolve: true });
      continue;
    }

    // `By Value`: der Inhalt selbst, Base64.
    const inhalt = await ladeInhalt(ctx, mandantId, z);
    raus.push({
      ...gemeinsam,
      value: inhalt === null ? null : nachBase64(inhalt),
      needsResolve: false,
    });
  }
  return raus;
}

/** Holt die Bytes, egal ob sie in der Mandanten-DB oder in der Ablage liegen. */
async function ladeInhalt(
  ctx: Kontext,
  mandantId: string,
  z: Wertzeile,
): Promise<Uint8Array | null> {
  if (z.dateiId === null) return null;
  if (z.hash !== null) return await ctx.ablage.lies(mandantId, z.hash);

  const db = ctx.mandanten.hole(mandantId);
  const zeile = db
    .select({ inhalt: dateien.inhalt })
    .from(dateien)
    .where(eq(dateien.id, z.dateiId))
    .get();
  if (zeile?.inhalt == null) return null;
  return zeile.inhalt as Uint8Array;
}
