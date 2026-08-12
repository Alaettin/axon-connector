import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { dateien, eigenschaften, items, werte } from "../db/schema.mandant.js";
import { badRequest } from "../errors.js";
import { neueFassung } from "../konnektorapi/aufloesung.js";
import type { Kontext } from "../kontext.js";
import {
  pruefeItemId,
  pruefePropertyId,
  pruefeSprache,
  pruefeWeg,
  warnungenZuItemId,
} from "./pruefungen.js";

/**
 * Eine gesammelte Liste von Änderungen, in **einer** Transaktion angewendet.
 *
 * Die Oberfläche sammelt, was der Nutzer ändert, zeigt „n Änderungen offen" und schickt
 * beim Speichern alles auf einmal. Ein Endpunkt je Ressource passte dazu nicht: aus einem
 * Klick auf Speichern würden fünfzig Aufrufe, und bricht der zwanzigste ab, weiß niemand,
 * welche neunzehn schon stehen.
 *
 * **Entweder geht die ganze Liste durch oder keine Änderung.** Danach kann die Oberfläche
 * ihre Entwürfe bedenkenlos stehen lassen und den Fehler anzeigen, statt raten zu müssen,
 * was angekommen ist.
 */

export type Aenderung =
  /** Einen Wert setzen. Leerer Wert und keine Datei heißt: Wert entfernen. */
  | {
      art: "wert";
      itemId: string;
      propertyId: string;
      sprache?: string;
      wert?: string;
      weg?: "wert" | "referenz" | "ticket";
      dateiId?: string | null;
    }
  | { art: "eigenschaft-neu"; propertyId: string; name?: string; typ?: "property" | "document" }
  | {
      art: "eigenschaft-aendern";
      propertyId: string;
      name?: string;
      beschreibung?: string;
      typ?: "property" | "document";
      mlp?: boolean;
      filter?: Record<string, string[]>;
      semanticIds?: string[];
    }
  /**
   * Eine Kennung umbenennen.
   *
   * Der gefährlichste Vorgang der ganzen Anwendung: die DTI hat ihre Zuordnungsregeln auf
   * die alte Kennung gebaut und findet die Eigenschaft danach nicht mehr. Es gibt keinen
   * Änderungsverlauf, die Warnung in der Oberfläche ist die einzige Stelle, an der jemand
   * gewarnt wird. Serverseitig laufen die Werte mit, sonst blieben sie verwaist.
   */
  | { art: "eigenschaft-um"; vorher: string; nachher: string }
  | { art: "eigenschaft-weg"; propertyId: string }
  | { art: "item-neu"; itemId: string; hierarchiePfad?: string[] }
  | { art: "item-um"; vorher: string; nachher: string }
  | { art: "item-weg"; itemId: string };

export interface AenderungsBericht {
  angewendet: number;
  warnungen: string[];
}

export function wendeAn(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  schluessel: string,
  liste: Aenderung[],
): AenderungsBericht {
  if (!Array.isArray(liste)) {
    throw badRequest("aenderungen-form", "Field aenderungen must be a list.");
  }
  if (liste.length > 5000) {
    // Eine Oberfläche, die fünftausend Änderungen sammelt, hat ein anderes Problem. Die
    // Grenze schützt die Transaktion davor, minutenlang zu sperren.
    throw badRequest("aenderungen-zuviele", "At most 5000 changes per request.");
  }

  const db = ctx.mandanten.hole(mandantId);
  const warnungen: string[] = [];

  /*
   * Die Transaktion umschließt **alles**, auch die Prüfungen, die eine Abfrage brauchen
   * (existiert die Eigenschaft, ist die Datei ein Bild). Sonst könnte zwischen Prüfung und
   * Schreibvorgang ein anderer Lauf dazwischenfahren, und better-sqlite3 arbeitet zwar
   * synchron, aber der Aussaat-Weg und dieser hier laufen im selben Prozess.
   */
  db.transaction((tx) => {
    const typVon = (propertyId: string): "property" | "document" | null => {
      const zeile = tx
        .select({ typ: eigenschaften.typ })
        .from(eigenschaften)
        .where(
          and(
            eq(eigenschaften.konnektorId, konnektorId),
            eq(eigenschaften.propertyId, propertyId),
          ),
        )
        .get();
      return zeile === undefined ? null : (zeile.typ as "property" | "document");
    };

    const mimeVon = (dateiId: string | null | undefined): string | null => {
      if (dateiId === null || dateiId === undefined) return null;
      const zeile = tx
        .select({ mimeType: dateien.mimeType })
        .from(dateien)
        .where(and(eq(dateien.konnektorId, konnektorId), eq(dateien.id, dateiId)))
        .get();
      if (zeile === undefined) throw badRequest("datei-unbekannt", `Unknown dateiId "${dateiId}".`);
      return zeile.mimeType;
    };

    for (const a of liste) {
      switch (a.art) {
        case "wert": {
          pruefeSprache(a.sprache ?? "");
          const typ = typVon(a.propertyId);
          if (typ === null) {
            throw badRequest(
              "wert-property",
              `Value refers to unknown propertyId "${a.propertyId}".`,
            );
          }
          const istDokument = typ === "document";
          const weg = a.weg ?? "wert";
          const mime = mimeVon(a.dateiId);
          pruefeWeg(a.propertyId, istDokument, weg, a.wert ?? "", mime);

          const wo = and(
            eq(werte.konnektorId, konnektorId),
            eq(werte.itemId, a.itemId),
            eq(werte.propertyId, a.propertyId),
            eq(werte.sprache, a.sprache ?? ""),
          );

          /*
           * Ein leerer Wert ohne Datei entfernt die Zeile, statt einen leeren Wert
           * abzulegen. Sonst ließe sich „Wert gelöscht" nicht von „Wert ist leer"
           * unterscheiden, und die Antwort der API führte eine `propertyId` mit leerem
           * Inhalt statt sie auszulassen.
           */
          if ((a.wert ?? "") === "" && (a.dateiId ?? null) === null) {
            tx.delete(werte).where(wo).run();
            break;
          }

          const vorhanden = tx.select({ id: werte.id }).from(werte).where(wo).get();
          if (vorhanden === undefined) {
            // Ein Wert braucht ein Item. Es stillschweigend anzulegen wäre bequem und
            // falsch: dann entstünde beim Vertippen ein Asset, das niemand wollte.
            const item = tx
              .select({ id: items.id })
              .from(items)
              .where(and(eq(items.konnektorId, konnektorId), eq(items.itemId, a.itemId)))
              .get();
            if (item === undefined) {
              throw badRequest("wert-item", `Value refers to unknown itemId "${a.itemId}".`);
            }
            tx.insert(werte)
              .values({
                id: randomUUID(),
                konnektorId,
                itemId: a.itemId,
                propertyId: a.propertyId,
                sprache: a.sprache ?? "",
                wert: a.wert ?? "",
                weg,
                dateiId: a.dateiId ?? null,
              })
              .run();
          } else {
            tx.update(werte)
              .set({ wert: a.wert ?? "", weg, dateiId: a.dateiId ?? null })
              .where(wo)
              .run();
          }
          break;
        }

        case "eigenschaft-neu": {
          pruefePropertyId(a.propertyId);
          if (typVon(a.propertyId) !== null) {
            throw badRequest(
              "property-doppelt",
              `propertyId "${a.propertyId}" already exists.`,
            );
          }
          tx.insert(eigenschaften)
            .values({
              id: randomUUID(),
              konnektorId,
              propertyId: a.propertyId,
              name: a.name ?? "",
              typ: a.typ ?? "property",
            })
            .run();
          break;
        }

        case "eigenschaft-aendern": {
          if (typVon(a.propertyId) === null) {
            throw badRequest("property-unbekannt", `Unknown propertyId "${a.propertyId}".`);
          }
          tx.update(eigenschaften)
            .set({
              ...(a.name === undefined ? {} : { name: a.name }),
              ...(a.beschreibung === undefined ? {} : { beschreibung: a.beschreibung }),
              ...(a.typ === undefined ? {} : { typ: a.typ }),
              ...(a.mlp === undefined ? {} : { mlp: a.mlp }),
              ...(a.filter === undefined ? {} : { filter: JSON.stringify(a.filter) }),
              ...(a.semanticIds === undefined
                ? {}
                : { semanticIds: JSON.stringify(a.semanticIds) }),
            })
            .where(
              and(
                eq(eigenschaften.konnektorId, konnektorId),
                eq(eigenschaften.propertyId, a.propertyId),
              ),
            )
            .run();
          break;
        }

        case "eigenschaft-um": {
          pruefePropertyId(a.nachher);
          if (typVon(a.vorher) === null) {
            throw badRequest("property-unbekannt", `Unknown propertyId "${a.vorher}".`);
          }
          if (a.vorher !== a.nachher && typVon(a.nachher) !== null) {
            throw badRequest("property-doppelt", `propertyId "${a.nachher}" already exists.`);
          }
          tx.update(eigenschaften)
            .set({ propertyId: a.nachher })
            .where(
              and(
                eq(eigenschaften.konnektorId, konnektorId),
                eq(eigenschaften.propertyId, a.vorher),
              ),
            )
            .run();
          // Die Werte müssen mit. Sonst zeigt die Eigenschaft auf nichts und die alten
          // Werte auf eine Eigenschaft, die es nicht mehr gibt.
          tx.update(werte)
            .set({ propertyId: a.nachher })
            .where(and(eq(werte.konnektorId, konnektorId), eq(werte.propertyId, a.vorher)))
            .run();
          warnungen.push(
            `propertyId "${a.vorher}" was renamed to "${a.nachher}". Mapping rules on the DTI ` +
              "side that referenced the old id will no longer find this property.",
          );
          break;
        }

        case "eigenschaft-weg": {
          tx.delete(werte)
            .where(and(eq(werte.konnektorId, konnektorId), eq(werte.propertyId, a.propertyId)))
            .run();
          tx.delete(eigenschaften)
            .where(
              and(
                eq(eigenschaften.konnektorId, konnektorId),
                eq(eigenschaften.propertyId, a.propertyId),
              ),
            )
            .run();
          break;
        }

        case "item-neu": {
          pruefeItemId(a.itemId);
          warnungen.push(...warnungenZuItemId(a.itemId));
          const vorhanden = tx
            .select({ id: items.id })
            .from(items)
            .where(and(eq(items.konnektorId, konnektorId), eq(items.itemId, a.itemId)))
            .get();
          if (vorhanden !== undefined) {
            throw badRequest("item-doppelt", `itemId "${a.itemId}" already exists.`);
          }
          tx.insert(items)
            .values({
              id: randomUUID(),
              konnektorId,
              itemId: a.itemId,
              hierarchiePfad: JSON.stringify(a.hierarchiePfad ?? []),
            })
            .run();
          break;
        }

        case "item-um": {
          pruefeItemId(a.nachher);
          warnungen.push(...warnungenZuItemId(a.nachher));
          const ziel = tx
            .select({ id: items.id })
            .from(items)
            .where(and(eq(items.konnektorId, konnektorId), eq(items.itemId, a.nachher)))
            .get();
          if (a.vorher !== a.nachher && ziel !== undefined) {
            throw badRequest("item-doppelt", `itemId "${a.nachher}" already exists.`);
          }
          tx.update(items)
            .set({ itemId: a.nachher })
            .where(and(eq(items.konnektorId, konnektorId), eq(items.itemId, a.vorher)))
            .run();
          tx.update(werte)
            .set({ itemId: a.nachher })
            .where(and(eq(werte.konnektorId, konnektorId), eq(werte.itemId, a.vorher)))
            .run();
          break;
        }

        case "item-weg": {
          tx.delete(werte)
            .where(and(eq(werte.konnektorId, konnektorId), eq(werte.itemId, a.itemId)))
            .run();
          tx.delete(items)
            .where(and(eq(items.konnektorId, konnektorId), eq(items.itemId, a.itemId)))
            .run();
          break;
        }

        default: {
          const unbekannt = a as { art?: unknown };
          throw badRequest("aenderung-unbekannt", `Unknown change type "${String(unbekannt.art)}".`);
        }
      }
    }
  });

  neueFassung(ctx, mandantId, konnektorId, schluessel);
  return { angewendet: liste.length, warnungen };
}
