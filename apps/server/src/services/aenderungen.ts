import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { dateien, ebenen, eigenschaften, items, werte } from "../db/schema.mandant.js";
import { badRequest } from "../errors.js";
import { neueFassung } from "../konnektorapi/aufloesung.js";
import type { Kontext } from "../kontext.js";
import { fuehreAssetsNach, pruefeAssetGrenze } from "./mandanten.js";
import { schreibeKnoten } from "./knoten.js";
import {
  pruefeEbene,
  pruefeItemId,
  pruefeKnotenname,
  pruefePropertyId,
  pruefeSprache,
  pruefeWeg,
  warnungenZuItemId,
} from "./pruefungen.js";
import { wegFuerDokument, type Weg } from "./mime.js";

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
  /**
   * Einen Datenpunkt anlegen.
   *
   * `stelle` ist die Position in der Liste, an der er stehen soll, von 0 an. Ohne sie hängt
   * er hinten an. **Sie gehört dazu:** die Oberfläche zeigt die neue Zeile an der geklickten
   * Fuge, und ohne die Stelle sprang sie beim Speichern an den Anfang.
   */
  | {
      art: "eigenschaft-neu";
      propertyId: string;
      name?: string;
      typ?: "property" | "document";
      stelle?: number;
    }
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
  /** Ein Asset anlegen. `stelle` wie bei `eigenschaft-neu`, hier die Spaltenposition. */
  | { art: "item-neu"; itemId: string; hierarchiePfad?: string[]; stelle?: number }
  | { art: "item-um"; vorher: string; nachher: string }
  | { art: "item-weg"; itemId: string }
  /**
   * Ein vorhandenes Asset oder einen Datenpunkt an eine andere Stelle setzen, von 0 an.
   * Stellen außerhalb der Liste werden geklemmt, wie bei `neueReihenfolge`.
   */
  | { art: "item-verschieben"; itemId: string; stelle: number }
  | { art: "eigenschaft-verschieben"; propertyId: string; stelle: number }
  /**
   * Ein Asset umhängen: sein Hierarchiepfad wird ersetzt.
   *
   * Betrifft **nur dieses eine Asset**. Teilen zehn Assets denselben Knoten und wird einer
   * davon umgehängt, bleiben die neun, wo sie sind. Anders ließe sich ein einzelnes Asset
   * gar nicht mehr einsortieren, und genau das ist der häufigste Handgriff beim Aufräumen
   * eines gewachsenen Bestands.
   */
  | { art: "item-hierarchie"; itemId: string; hierarchiePfad: string[] }
  /**
   * Eine Hierarchieebene einfügen.
   *
   * `level` ist die Stelle, an der sie entsteht; alles darunter rutscht eine Stufe tiefer.
   * **Jeder** Pfad bekommt an dieser Stelle ein Leerfeld, sonst zeigte der Pfad eines Assets
   * danach auf die falschen Ebenen, und `GET /product/{itemId}/hierarchy` behauptete etwas
   * anderes als `GET /product/hierarchy/levels`.
   */
  | { art: "ebene-neu"; level: number; name: string }
  | { art: "ebene-um"; level: number; name: string }
  /** Eine Ebene entfernen. Der Eintrag an dieser Stelle fällt aus jedem Pfad heraus. */
  | { art: "ebene-weg"; level: number };

/**
 * Die Reihenfolge nach dem Einsetzen einer neuen Kennung an der Stelle `stelle`.
 *
 * Steht die Kennung schon in der Liste (ein zweiter Anlauf in derselben Sammeländerung), wird
 * sie nicht verdoppelt, sondern verschoben. `stelle` ohne Angabe heißt ans Ende, und Werte
 * außerhalb der Liste werden auf ihre Grenzen gezogen statt abgelehnt: eine Stelle, die die
 * Oberfläche aus einer inzwischen veralteten Ansicht schickt, ist kein Grund, die ganze
 * Transaktion zu verwerfen.
 */
export function neueReihenfolge(
  bisher: string[],
  neueKennung: string,
  stelle: number | undefined,
): string[] {
  const liste = bisher.filter((k) => k !== neueKennung);
  const ziel =
    stelle === undefined || !Number.isFinite(stelle)
      ? liste.length
      : Math.max(0, Math.min(Math.trunc(stelle), liste.length));
  liste.splice(ziel, 0, neueKennung);
  return liste;
}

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
    /*
     * Wurde an einem Pfad oder an den Ebenen etwas geändert, wird der Baum am Ende **einmal**
     * neu abgeleitet, nicht nach jeder einzelnen Änderung. Bei fünfhundert umgehängten Assets
     * wäre das fünfhundertmal derselbe vollständige Neuaufbau.
     */
    let baumNeu = false;

    const assetsJetzt = () =>
      tx.all<{ n: number }>(sql`select count(*) as n from items`).at(0)?.n ?? 0;
    const assetsVorher = assetsJetzt();

    const ebenenstand = () =>
      tx
        .select({ level: ebenen.level, name: ebenen.name })
        .from(ebenen)
        .where(eq(ebenen.konnektorId, konnektorId))
        .orderBy(asc(ebenen.level))
        .all();

    const pfade = () =>
      tx
        .select({ itemId: items.itemId, pfad: items.hierarchiePfad })
        .from(items)
        .where(eq(items.konnektorId, konnektorId))
        .all()
        .map((z) => {
          let gelesen: unknown;
          try {
            gelesen = JSON.parse(z.pfad);
          } catch {
            gelesen = [];
          }
          const liste = Array.isArray(gelesen) ? gelesen : [];
          return { itemId: z.itemId, pfad: liste.map((s) => (typeof s === "string" ? s : "")) };
        });

    /**
     * Verschiebt jeden Pfad mit, wenn eine Ebene entsteht oder wegfällt.
     *
     * Ohne das zeigte der Pfad eines Assets danach auf die falschen Ebenen: aus
     * „Segment = 27 Electric" würde „Main Group = 27 Electric", ohne dass jemand etwas
     * geändert hätte. Der Fehler wäre in der Oberfläche unsichtbar und fiele erst in der DTI
     * des Kunden auf.
     */
    const schiebePfade = (level: number, art: "einfuegen" | "entfernen") => {
      for (const { itemId, pfad } of pfade()) {
        const neu = [...pfad];
        const stelle = level - 1;
        if (art === "einfuegen") {
          /*
           * Verschoben werden muss nur, was **an oder hinter** der Stelle steht. Ein Pfad,
           * der dort schon zu Ende ist, bekommt kein Leerfeld angehängt: ein Asset ohne
           * Eintrag auf einer Ebene trägt dort nichts, und ein leerer Nachlauf wäre nur
           * Rauschen, das später als Knotenname wieder auftauchen könnte.
           */
          if (stelle >= neu.length) continue;
          neu.splice(stelle, 0, "");
        } else {
          if (stelle >= neu.length) continue;
          neu.splice(stelle, 1);
        }
        tx.update(items)
          .set({ hierarchiePfad: JSON.stringify(neu) })
          .where(and(eq(items.konnektorId, konnektorId), eq(items.itemId, itemId)))
          .run();
      }
    };

    /**
     * Setzt `sortierung` neu, nachdem eine Zeile oder Spalte dazugekommen ist.
     *
     * **Neu durchnummeriert statt verschoben.** Ein Bestand, der vor dieser Runde angelegt
     * wurde, trägt reihenweise die Vorgabe `0`; „alles ab der Stelle um eins schieben" ordnet
     * eine Reihe von Nullen nicht. Gelesen wird deshalb in genau der Reihenfolge, die auch
     * `holeBestand` liefert, die neue Kennung wird an ihrer Stelle eingesetzt, und danach
     * bekommt jede Zeile ihre Laufnummer. Das heilt den Altbestand beim ersten Anlegen mit.
     *
     * `stelle` ohne Angabe heißt ans Ende. **Nicht** an den Anfang: genau das war der Fehler,
     * die Vorgabe `0` der Spalte hat jeden neuen Eintrag nach oben gesetzt.
     */
    const nummeriereEigenschaften = (neueKennung: string, stelle: number | undefined) => {
      const zeilen = tx
        .select({ kennung: eigenschaften.propertyId, sortierung: eigenschaften.sortierung })
        .from(eigenschaften)
        .where(eq(eigenschaften.konnektorId, konnektorId))
        .orderBy(asc(eigenschaften.sortierung), asc(eigenschaften.propertyId))
        .all();
      const ist = new Map(zeilen.map((z) => [z.kennung, z.sortierung]));

      neueReihenfolge(
        zeilen.map((z) => z.kennung),
        neueKennung,
        stelle,
      ).forEach((kennung, n) => {
        // Nur schreiben, was abweicht. Siehe `nummeriereItems`.
        if (ist.get(kennung) === n) return;
        tx.update(eigenschaften)
          .set({ sortierung: n })
          .where(
            and(
              eq(eigenschaften.konnektorId, konnektorId),
              eq(eigenschaften.propertyId, kennung),
            ),
          )
          .run();
      });
    };

    const nummeriereItems = (neueKennung: string, stelle: number | undefined) => {
      const zeilen = tx
        .select({ kennung: items.itemId, sortierung: items.sortierung })
        .from(items)
        .where(eq(items.konnektorId, konnektorId))
        .orderBy(asc(items.sortierung), asc(items.itemId))
        .all();
      const ist = new Map(zeilen.map((z) => [z.kennung, z.sortierung]));

      neueReihenfolge(
        zeilen.map((z) => z.kennung),
        neueKennung,
        stelle,
      ).forEach((kennung, n) => {
        /*
         * **Nur schreiben, was abweicht.** Vorher ging jede Zeile durch ein `update`, auch
         * wenn ihre Nummer schon stimmte: fuenfzig neue Assets an einem Bestand von
         * fuenftausend waren zweihundertfuenfzigtausend Schreibvorgaenge. Haengt ein neues
         * Asset hinten an, ist es jetzt genau einer. Der Altbestand mit lauter Nullen wird
         * beim ersten Mal trotzdem vollstaendig geheilt, denn dort weicht jede Zeile ab.
         */
        if (ist.get(kennung) === n) return;
        tx.update(items)
          .set({ sortierung: n })
          .where(and(eq(items.konnektorId, konnektorId), eq(items.itemId, kennung)))
          .run();
      });
    };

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
          const mime = mimeVon(a.dateiId);
          /*
           * Ein ausdruecklich genannter Weg wird geprueft, nicht umgeschrieben. Nur die
           * Vorgabe wird abgeleitet: bei Dokumenten laesst der Guide keine Wahl.
           */
          const weg: Weg = a.weg ?? (istDokument ? wegFuerDokument("wert", mime) : "wert");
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
          nummeriereEigenschaften(a.propertyId, a.stelle);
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
          nummeriereItems(a.itemId, a.stelle);
          // Ein neues Asset kann Knoten mitbringen, die es vorher nicht gab.
          baumNeu = true;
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
          baumNeu = true;
          break;
        }

        case "item-verschieben": {
          const da = tx
            .select({ id: items.id })
            .from(items)
            .where(and(eq(items.konnektorId, konnektorId), eq(items.itemId, a.itemId)))
            .get();
          if (da === undefined) throw badRequest("item-unbekannt", `Unknown itemId "${a.itemId}".`);
          // Die Reihenfolge der Assets berührt keinen Pfad, der Baum bleibt.
          nummeriereItems(a.itemId, a.stelle);
          break;
        }

        case "eigenschaft-verschieben": {
          if (typVon(a.propertyId) === null) {
            throw badRequest("property-unbekannt", `Unknown propertyId "${a.propertyId}".`);
          }
          nummeriereEigenschaften(a.propertyId, a.stelle);
          break;
        }

        case "item-hierarchie": {
          if (!Array.isArray(a.hierarchiePfad)) {
            throw badRequest("hierarchie-form", "Field hierarchiePfad must be a list.");
          }
          for (const stufe of a.hierarchiePfad) pruefeKnotenname(stufe);
          const treffer = tx
            .update(items)
            .set({ hierarchiePfad: JSON.stringify(a.hierarchiePfad) })
            .where(and(eq(items.konnektorId, konnektorId), eq(items.itemId, a.itemId)))
            .run();
          if (treffer.changes === 0) {
            throw badRequest("item-unbekannt", `Unknown itemId "${a.itemId}".`);
          }
          baumNeu = true;
          break;
        }

        case "ebene-neu": {
          pruefeEbene(a.level, a.name);
          const stand = ebenenstand();
          if (a.level > stand.length + 1) {
            throw badRequest(
              "ebene-luecke",
              `Level ${String(a.level)} would leave a gap; the next free level is ${String(stand.length + 1)}.`,
            );
          }
          // Von unten nach oben schieben, sonst läuft die zweite Verschiebung in die
          // Eindeutigkeit der ersten.
          for (const e of [...stand].reverse()) {
            if (e.level >= a.level) {
              tx.update(ebenen)
                .set({ level: e.level + 1 })
                .where(and(eq(ebenen.konnektorId, konnektorId), eq(ebenen.level, e.level)))
                .run();
            }
          }
          tx.insert(ebenen).values({ konnektorId, level: a.level, name: a.name }).run();
          schiebePfade(a.level, "einfuegen");
          baumNeu = true;
          break;
        }

        case "ebene-um": {
          pruefeEbene(a.level, a.name);
          const treffer = tx
            .update(ebenen)
            .set({ name: a.name })
            .where(and(eq(ebenen.konnektorId, konnektorId), eq(ebenen.level, a.level)))
            .run();
          if (treffer.changes === 0) {
            throw badRequest("ebene-unbekannt", `Unknown level ${String(a.level)}.`);
          }
          break;
        }

        case "ebene-weg": {
          const stand = ebenenstand();
          if (!stand.some((e) => e.level === a.level)) {
            throw badRequest("ebene-unbekannt", `Unknown level ${String(a.level)}.`);
          }
          if (stand.length <= 1) {
            throw badRequest("ebene-letzte", "The last hierarchy level cannot be removed.");
          }
          tx.delete(ebenen)
            .where(and(eq(ebenen.konnektorId, konnektorId), eq(ebenen.level, a.level)))
            .run();
          // Nach oben schließen, diesmal von oben nach unten, aus demselben Grund.
          for (const e of stand) {
            if (e.level > a.level) {
              tx.update(ebenen)
                .set({ level: e.level - 1 })
                .where(and(eq(ebenen.konnektorId, konnektorId), eq(ebenen.level, e.level)))
                .run();
            }
          }
          schiebePfade(a.level, "entfernen");
          baumNeu = true;
          break;
        }

        default: {
          const unbekannt = a as { art?: unknown };
          throw badRequest("aenderung-unbekannt", `Unknown change type "${String(unbekannt.art)}".`);
        }
      }
    }

    /*
     * Die Asset-Grenze am Ende, ueber die ganze Liste: zehn neue und zehn entfernte Assets in
     * einer Sammelaenderung sind kein Wachstum. Der Wurf rollt die Transaktion zurueck.
     */
    pruefeAssetGrenze(ctx, mandantId, assetsVorher, assetsJetzt());

    // Der Baum ist eine Ableitung, keine eigene Wahrheit. Siehe `services/knoten.ts`.
    if (baumNeu) {
      schreibeKnoten(
        tx,
        konnektorId,
        pfade().map((p) => p.pfad),
        ebenenstand().length,
      );
    }
  });

  neueFassung(ctx, mandantId, konnektorId, schluessel);
  fuehreAssetsNach(ctx, mandantId);
  return { angewendet: liste.length, warnungen };
}
