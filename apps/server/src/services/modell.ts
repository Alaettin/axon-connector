import { asc, eq } from "drizzle-orm";
import { eigenschaften } from "../db/schema.mandant.js";
import type { Kontext } from "../kontext.js";
import type { Einstellungen } from "./einstellungen.js";

/**
 * `GET /model`: das Datenmodell, wie die Spec es beschreibt.
 *
 * Der Vorgaenger liefert hier `{id, name, type}` und sonst nichts, `id` und `name` sind
 * bei ihm immer gleich. Beschreibung, Filter und semantische Kennungen fehlen ganz, obwohl
 * die Spec sie fuehrt. Genau das ist gemeint mit "die halbe Spec ist in Zellinhalten
 * versteckt".
 */

/** Was nach aussen geht, nach dem Schema `DataModelProperty`. */
export interface DataModelProperty {
  id: string;
  name: string | null;
  description: string | null;
  type: number | string;
  filters: Record<string, string[]> | null;
  semanticIds: string[] | null;
}

/**
 * Das Format von `type`.
 *
 * Die OpenAPI fuehrt ein Zeichenketten-Enum, der Guide und der laufende Excel Connector
 * senden Zahlen. Siehe `einstellungen.ts` fuer die Begruendung der Vorgabe.
 */
function typNachAussen(typ: string, format: Einstellungen["propertyTypeFormat"]): number | string {
  const istDokument = typ === "document";
  if (format === "zeichenkette") return istDokument ? "Document" : "Property";
  return istDokument ? 1 : 0;
}

/** Ein JSON-Feld aus der Datenbank, das eine Form haben soll, die es vielleicht nicht hat. */
function alsObjekt(roh: string): Record<string, string[]> | null {
  try {
    const wert = JSON.parse(roh) as unknown;
    if (typeof wert !== "object" || wert === null || Array.isArray(wert)) return null;
    const raus: Record<string, string[]> = {};
    for (const [schluessel, werte] of Object.entries(wert as Record<string, unknown>)) {
      if (Array.isArray(werte)) raus[schluessel] = werte.map((w) => String(w));
    }
    return Object.keys(raus).length === 0 ? null : raus;
  } catch {
    return null;
  }
}

function alsListe(roh: string): string[] | null {
  try {
    const wert = JSON.parse(roh) as unknown;
    if (!Array.isArray(wert) || wert.length === 0) return null;
    return wert.map((w) => String(w));
  } catch {
    return null;
  }
}

export function baueModell(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  einstellungen: Einstellungen,
): DataModelProperty[] {
  const db = ctx.mandanten.hole(mandantId);
  const zeilen = db
    .select()
    .from(eigenschaften)
    .where(eq(eigenschaften.konnektorId, konnektorId))
    .orderBy(asc(eigenschaften.sortierung), asc(eigenschaften.propertyId))
    .all();

  return zeilen.map((z) => ({
    id: z.propertyId,
    // Leerer Name ist `null`, nicht `""`. Die Spec fuehrt das Feld als nullable, und ein
    // leerer String taeuscht der Gegenseite einen gepflegten Namen vor.
    name: z.name === "" ? null : z.name,
    description: z.beschreibung === "" ? null : z.beschreibung,
    type: typNachAussen(z.typ, einstellungen.propertyTypeFormat),
    filters: alsObjekt(z.filter),
    semanticIds: alsListe(z.semanticIds),
  }));
}
