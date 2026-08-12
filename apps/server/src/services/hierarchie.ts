import { and, asc, eq } from "drizzle-orm";
import { ebenen, items, knoten } from "../db/schema.mandant.js";
import { itemUnbekannt } from "../konnektorapi/ergebnis.js";
import type { Kontext } from "../kontext.js";

/**
 * Die drei Hierarchie-Endpunkte.
 *
 * Hier liegt ein innerer Widerspruch der Spec, der benannt gehoert:
 * `GET /product/hierarchy/levels` und `GET /product/{itemId}/hierarchy` liefern **denselben
 * Typ** `ProductHierarchyLevel[]`, meinen aber Verschiedenes. Der erste beschreibt die
 * Struktur ("Ebene 1 heisst Segment"), der zweite den Pfad eines Assets ("Ebene 1 ist
 * Electric engineering"). Das Schema nennt `name` in beiden Faellen "Human-readable level
 * name", was fuer den zweiten Fall unsinnig ist.
 *
 * Umgang: der Pfad traegt die **Knotennamen**, nicht die Ebenennamen. Anders ergaebe der
 * Endpunkt keinen Sinn, und der Excel Connector macht es seit Langem genauso.
 */

export interface ProductHierarchyLevel {
  level: number;
  name: string;
}

export interface ProductHierarchyNode {
  level: number;
  name: string;
  children: ProductHierarchyNode[] | null;
}

/** `GET /product/hierarchy/levels`: die Struktur, von oben gezaehlt. */
export function baueEbenen(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
): ProductHierarchyLevel[] {
  const db = ctx.mandanten.hole(mandantId);
  return db
    .select({ level: ebenen.level, name: ebenen.name })
    .from(ebenen)
    .where(eq(ebenen.konnektorId, konnektorId))
    .orderBy(asc(ebenen.level))
    .all();
}

/**
 * `GET /product/hierarchies`: der Baum.
 *
 * Der Vorgaenger gibt hier hart `[]` zurueck und nennt das in seiner eigenen Doku
 * "reserved for future use". Ein Konsument kann dann nicht unterscheiden zwischen "keine
 * Hierarchie vorhanden" und "nicht gebaut". Wir bauen ihn aus den vorhandenen Knoten; ist
 * nichts da, ist `[]` die ehrliche Antwort.
 */
export function baueBaum(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
): ProductHierarchyNode[] {
  const db = ctx.mandanten.hole(mandantId);
  const zeilen = db
    .select()
    .from(knoten)
    .where(eq(knoten.konnektorId, konnektorId))
    .orderBy(asc(knoten.level), asc(knoten.name))
    .all();

  // Ein Durchlauf, kein rekursives Nachladen: die Knoten stehen ohnehin alle im Speicher,
  // und ein Baum mit ein paar tausend Knoten ist eine Map und eine Schleife.
  const nachId = new Map<string, ProductHierarchyNode>();
  for (const z of zeilen) nachId.set(z.id, { level: z.level, name: z.name, children: null });

  const wurzeln: ProductHierarchyNode[] = [];
  for (const z of zeilen) {
    const eigener = nachId.get(z.id);
    if (eigener === undefined) continue;
    const eltern = z.elternId === null ? undefined : nachId.get(z.elternId);
    if (eltern === undefined) {
      // Auch ein Knoten mit unbekanntem Elternteil wird gezeigt, statt still zu
      // verschwinden. Ein verwaister Knoten ist ein Datenfehler, den man sehen soll.
      wurzeln.push(eigener);
      continue;
    }
    eltern.children ??= [];
    eltern.children.push(eigener);
  }
  return wurzeln;
}

/**
 * `GET /product/{itemId}/hierarchy`: der Pfad eines Assets.
 *
 * 404 bei unbekannter `itemId`, das verlangt die Spec ausdruecklich.
 */
export function bauePfad(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  itemId: string,
): ProductHierarchyLevel[] {
  const db = ctx.mandanten.hole(mandantId);
  const zeile = db
    .select({ pfad: items.hierarchiePfad })
    .from(items)
    .where(and(eq(items.konnektorId, konnektorId), eq(items.itemId, itemId)))
    .get();
  if (zeile === undefined) throw itemUnbekannt(itemId);

  let pfad: unknown;
  try {
    pfad = JSON.parse(zeile.pfad);
  } catch {
    pfad = [];
  }
  if (!Array.isArray(pfad)) return [];

  return pfad
    .map((name, i) => ({ level: i + 1, name: String(name) }))
    // Ein leerer Name verletzt `minLength: 1` der Spec. Lieber die Ebene auslassen als
    // eine Antwort schicken, die am eigenen Vertragstest scheitert.
    .filter((e) => e.name !== "");
}

/** Gibt es dieses Item? Getrennt, weil `/values` und `/documents` es ebenfalls brauchen. */
export function itemVorhanden(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  itemId: string,
): boolean {
  const db = ctx.mandanten.hole(mandantId);
  return (
    db
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.konnektorId, konnektorId), eq(items.itemId, itemId)))
      .get() !== undefined
  );
}

/** `GET /product/ids`: alle bekannten Item-IDs. */
export function alleItemIds(ctx: Kontext, mandantId: string, konnektorId: string): string[] {
  const db = ctx.mandanten.hole(mandantId);
  return db
    .select({ itemId: items.itemId })
    .from(items)
    .where(eq(items.konnektorId, konnektorId))
    .orderBy(asc(items.sortierung), asc(items.itemId))
    .all()
    .map((z) => z.itemId);
}
