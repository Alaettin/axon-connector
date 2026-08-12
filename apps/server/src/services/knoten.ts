import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { knoten } from "../db/schema.mandant.js";
import type { MandantDb } from "../db/client.js";

/**
 * Der Hierarchiebaum, abgeleitet aus den Pfaden der Assets.
 *
 * **Der Baum ist keine eigene Wahrheit.** Verbindlich ist der `hierarchiePfad` je Asset; die
 * Tabelle `knoten` ist nur seine aufbereitete Form für `GET /product/hierarchies`. Deshalb
 * wird sie nach jeder Änderung an einem Pfad **komplett** neu abgeleitet und nicht gepflegt:
 * ein Baum, der gepflegt wird, treibt irgendwann von den Pfaden weg, und dann liefern
 * `/product/hierarchies` und `/product/{itemId}/hierarchy` einander widersprechende Antworten.
 *
 * Dieselbe Ableitung stand bis zum 12.08.2026 zweimal im Bestand, als `baueKnoten` in
 * `excel.ts` und als `baueKnotenAusPfaden` in `paket.ts`, mit zwei kleinen Unterschieden, die
 * niemand beabsichtigt hatte.
 */

export interface Knotenzeile {
  name: string;
  level: number;
  /** Der **Name** des Elternknotens, nicht seine Kennung. Aufgelöst wird beim Schreiben. */
  eltern: string | null;
}

/**
 * Aus den Pfaden die Knotenliste bauen, nach Ebene sortiert.
 *
 * `maxLevel` schneidet Pfade ab, die tiefer reichen als die vereinbarten Ebenen. Ohne die
 * Grenze entstünden Knoten auf einer Ebene, die es gar nicht gibt, und der Baum wäre tiefer
 * als `GET /product/hierarchy/levels` behauptet.
 */
export function knotenAusPfaden(pfade: readonly (readonly string[])[], maxLevel: number): Knotenzeile[] {
  const gesehen = new Map<string, Knotenzeile>();
  for (const pfad of pfade) {
    for (let i = 0; i < Math.min(pfad.length, maxLevel); i += 1) {
      const name = pfad[i] ?? "";
      if (name === "") continue;
      const schluessel = `${String(i + 1)}:${name}`;
      if (gesehen.has(schluessel)) continue;
      const eltern = i === 0 ? null : (pfad[i - 1] ?? null);
      gesehen.set(schluessel, { name, level: i + 1, eltern: eltern === "" ? null : eltern });
    }
  }
  return [...gesehen.values()].sort((a, b) => a.level - b.level);
}

/**
 * Schreibt den abgeleiteten Baum in die Tabelle: erst alles weg, dann alles neu.
 *
 * Gehört in dieselbe Transaktion wie die Pfadänderung, die sie auslöst. Zwischen dem Löschen
 * und dem Neuschreiben ist der Baum leer, und eine Anfrage, die genau dann hereinkommt, bekäme
 * sonst `[]` und hielte das für die Wahrheit.
 */
export function schreibeKnoten(
  tx: MandantDb,
  konnektorId: string,
  pfade: readonly (readonly string[])[],
  maxLevel: number,
): void {
  tx.delete(knoten).where(eq(knoten.konnektorId, konnektorId)).run();

  const zeilen = knotenAusPfaden(pfade, maxLevel);
  if (zeilen.length === 0) return;

  // Erst alle Kennungen vergeben, dann die Eltern setzen: ein Elternteil kann in der Liste
  // hinter seinem Kind stehen, auch wenn die Sortierung nach Ebene das meist verhindert.
  const ids = new Map<string, string>();
  for (const z of zeilen) ids.set(`${String(z.level)}:${z.name}`, randomUUID());

  tx.insert(knoten)
    .values(
      zeilen.map((z) => ({
        id: ids.get(`${String(z.level)}:${z.name}`) as string,
        konnektorId,
        elternId:
          z.eltern === null ? null : (ids.get(`${String(z.level - 1)}:${z.eltern}`) ?? null),
        level: z.level,
        name: z.name,
      })),
    )
    .run();
}
