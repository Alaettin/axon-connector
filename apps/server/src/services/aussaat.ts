import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  dateien,
  ebenen,
  eigenschaften,
  items,
  knoten,
  werte,
} from "../db/schema.mandant.js";
import { badRequest } from "../errors.js";
import { neueFassung } from "../konnektorapi/aufloesung.js";
import type { Kontext } from "../kontext.js";
import {
  pruefeEbene,
  pruefeItemId,
  pruefePropertyId,
  pruefeSprache,
  pruefeWeg,
  warnungenZuItemId,
} from "./pruefungen.js";
import { wegFuerDokument, type Weg } from "./mime.js";

/**
 * Daten in einen Konnektor schreiben.
 *
 * Bis der Excel-Import in M6 kommt, ist das der einzige Weg hinein. Es ist **kein**
 * Notbehelf: die Form ist genau die, die der ZIP-Import und der Export spaeter brauchen,
 * und die Pruefungen hier sind dieselben, die dort gelten muessen.
 *
 * Der Lauf ersetzt den gesamten Bestand des Konnektors in **einer** Transaktion. Ein
 * abgebrochener Lauf hinterlaesst damit den vorherigen Stand, nicht die Haelfte des neuen.
 */

export interface AussaatEbene {
  level: number;
  name: string;
}
export interface AussaatKnoten {
  name: string;
  level: number;
  /** Der Name des Elternknotens, oder `null` fuer eine Wurzel. */
  eltern?: string | null;
}
export interface AussaatEigenschaft {
  propertyId: string;
  name?: string;
  beschreibung?: string;
  typ?: "property" | "document";
  mlp?: boolean;
  filter?: Record<string, string[]>;
  semanticIds?: string[];
}
export interface AussaatItem {
  itemId: string;
  hierarchiePfad?: string[];
}
export interface AussaatWert {
  itemId: string;
  propertyId: string;
  /** Leer heisst sprachunabhaengig. */
  sprache?: string;
  /** Der Wert selbst, oder bei `weg: "referenz"` die Adresse. */
  wert?: string;
  weg?: "wert" | "referenz" | "ticket";
  /** Bei Dokumenten: die Kennung einer zuvor hochgeladenen Datei. */
  dateiId?: string;
}
export interface Aussaat {
  ebenen?: AussaatEbene[];
  knoten?: AussaatKnoten[];
  eigenschaften?: AussaatEigenschaft[];
  items?: AussaatItem[];
  werte?: AussaatWert[];
}

export interface AussaatBericht {
  ebenen: number;
  knoten: number;
  eigenschaften: number;
  items: number;
  werte: number;
  /** Beanstandungen, die nicht blockieren. */
  warnungen: string[];
}

/**
 * Wie viele Zeilen in **einer** `insert`-Anweisung stehen.
 *
 * Gemessen am 12.08.2026: eine eigene Anweisung je Zeile kostete bei 5000 Assets und 250
 * Eigenschaften 164 Sekunden, weil Drizzle fuer jede der 1,25 Millionen Zeilen eine neue
 * Anweisung baut und vorbereitet. Das Zerlegen der Datei brauchte im selben Lauf 4,5
 * Sekunden; der Engpass lag also nie da, wo er vermutet wurde.
 *
 * 500 und nicht mehr: SQLite laesst hoechstens 32766 gebundene Werte je Anweisung zu, und
 * die breiteste Tabelle hier hat elf Spalten. 500 mal elf bleibt mit Abstand darunter, auch
 * wenn spaeter eine Spalte dazukommt.
 */
const BUENDEL = 500;

function inBuendeln<T>(zeilen: T[], schreibe: (teil: T[]) => void): void {
  for (let i = 0; i < zeilen.length; i += BUENDEL) {
    schreibe(zeilen.slice(i, i + BUENDEL));
  }
}

export function saeAus(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  schluessel: string,
  eingabe: Aussaat,
): AussaatBericht {
  const warnungen: string[] = [];
  const db = ctx.mandanten.hole(mandantId);

  const eEbenen = eingabe.ebenen ?? [];
  const eKnoten = eingabe.knoten ?? [];
  const eEigenschaften = eingabe.eigenschaften ?? [];
  const eItems = eingabe.items ?? [];
  const eWerte = eingabe.werte ?? [];

  // --- Pruefen, bevor irgendetwas geschrieben wird ---

  for (const e of eEbenen) pruefeEbene(e.level, e.name);

  const bekannteEigenschaften = new Map<string, AussaatEigenschaft>();
  for (const p of eEigenschaften) {
    pruefePropertyId(p.propertyId);
    // Gross- und Kleinschreibung wird unterschieden, das sagt die Spec ausdruecklich.
    if (bekannteEigenschaften.has(p.propertyId)) {
      throw badRequest("property-doppelt", `propertyId "${p.propertyId}" appears twice.`);
    }
    bekannteEigenschaften.set(p.propertyId, p);
  }

  const bekannteItems = new Set<string>();
  for (const i of eItems) {
    pruefeItemId(i.itemId);
    warnungen.push(...warnungenZuItemId(i.itemId));
    if (bekannteItems.has(i.itemId)) {
      throw badRequest("item-doppelt", `itemId "${i.itemId}" appears twice.`);
    }
    bekannteItems.add(i.itemId);
  }

  // Die Dateien, die es gibt, samt Typ. Fuer die Bildregel unten.
  const dateiInfo = new Map<string, { mimeType: string }>();
  for (const d of db
    .select({ id: dateien.id, mimeType: dateien.mimeType })
    .from(dateien)
    .where(eq(dateien.konnektorId, konnektorId))
    .all()) {
    dateiInfo.set(d.id, { mimeType: d.mimeType });
  }

  /*
   * Der entschiedene Weg je Wert. Er wird in der Pruefschleife bestimmt und beim Schreiben
   * nur noch abgerufen: eine zweite Ableitung an der Einfuegestelle koennte von der
   * geprueften abweichen, und dann steht in der Datenbank etwas anderes als geprueft wurde.
   */
  const wegJeWert = new Map<AussaatWert, Weg>();

  for (const w of eWerte) {
    if (!bekannteItems.has(w.itemId)) {
      throw badRequest("wert-item", `Value refers to unknown itemId "${w.itemId}".`);
    }
    const eigenschaft = bekannteEigenschaften.get(w.propertyId);
    if (eigenschaft === undefined) {
      throw badRequest("wert-property", `Value refers to unknown propertyId "${w.propertyId}".`);
    }
    pruefeSprache(w.sprache ?? "");

    const istDokument = (eigenschaft.typ ?? "property") === "document";
    if (w.dateiId !== undefined && !dateiInfo.has(w.dateiId)) {
      throw badRequest("datei-unbekannt", `Unknown dateiId "${w.dateiId}".`);
    }
    const mimeType =
      w.dateiId === undefined ? null : (dateiInfo.get(w.dateiId)?.mimeType ?? null);

    /*
     * Ein **ausdruecklich genannter** Weg wird geprueft und nie umgeschrieben, sonst weicht
     * der gespeicherte Weg von dem ab, was der Aufrufer geschickt hat. Nur die **Vorgabe**
     * wird abgeleitet: bei Dokumenten laesst der Guide keine Wahl.
     */
    const weg: Weg =
      w.weg ?? (istDokument ? wegFuerDokument("wert", mimeType) : "wert");
    wegJeWert.set(w, weg);

    if (istDokument && weg !== "referenz" && w.dateiId === undefined) {
      throw badRequest("datei-fehlt", `Document value for "${w.propertyId}" needs a dateiId.`);
    }
    pruefeWeg(w.propertyId, istDokument, weg, w.wert ?? "", mimeType);
  }

  // --- Schreiben, in einer Transaktion ---

  const knotenIds = new Map<string, string>();
  db.transaction((tx) => {
    tx.delete(werte).where(eq(werte.konnektorId, konnektorId)).run();
    tx.delete(items).where(eq(items.konnektorId, konnektorId)).run();
    tx.delete(eigenschaften).where(eq(eigenschaften.konnektorId, konnektorId)).run();
    tx.delete(knoten).where(eq(knoten.konnektorId, konnektorId)).run();
    tx.delete(ebenen).where(eq(ebenen.konnektorId, konnektorId)).run();

    for (const e of eEbenen) {
      tx.insert(ebenen).values({ konnektorId, level: e.level, name: e.name }).run();
    }

    // Erst alle Knoten anlegen, dann die Eltern setzen: ein Elternteil darf in der Eingabe
    // hinter seinem Kind stehen.
    for (const k of eKnoten) knotenIds.set(`${String(k.level)}:${k.name}`, randomUUID());
    for (const k of eKnoten) {
      const elternSchluessel =
        k.eltern == null ? null : `${String(k.level - 1)}:${k.eltern}`;
      tx.insert(knoten)
        .values({
          id: knotenIds.get(`${String(k.level)}:${k.name}`) as string,
          konnektorId,
          elternId: elternSchluessel === null ? null : (knotenIds.get(elternSchluessel) ?? null),
          level: k.level,
          name: k.name,
        })
        .run();
    }

    inBuendeln(
      eEigenschaften.map((p, reihe) => ({
        id: randomUUID(),
        konnektorId,
        propertyId: p.propertyId,
        name: p.name ?? "",
        beschreibung: p.beschreibung ?? "",
        typ: p.typ ?? "property",
        mlp: p.mlp ?? false,
        filter: JSON.stringify(p.filter ?? {}),
        semanticIds: JSON.stringify(p.semanticIds ?? []),
        sortierung: reihe,
      })),
      (teil) => {
        tx.insert(eigenschaften).values(teil).run();
      },
    );

    inBuendeln(
      eItems.map((i, reihe) => ({
        id: randomUUID(),
        konnektorId,
        itemId: i.itemId,
        hierarchiePfad: JSON.stringify(i.hierarchiePfad ?? []),
        sortierung: reihe,
      })),
      (teil) => {
        tx.insert(items).values(teil).run();
      },
    );

    inBuendeln(
      eWerte.map((w) => ({
        id: randomUUID(),
        konnektorId,
        itemId: w.itemId,
        propertyId: w.propertyId,
        sprache: w.sprache ?? "",
        wert: w.wert ?? "",
        // Der oben schon entschiedene Weg, damit hier nicht zum zweiten Mal abgeleitet wird.
        weg: wegJeWert.get(w) ?? "wert",
        dateiId: w.dateiId ?? null,
      })),
      (teil) => {
        tx.insert(werte).values(teil).run();
      },
    );
  });

  neueFassung(ctx, mandantId, konnektorId, schluessel);

  return {
    ebenen: eEbenen.length,
    knoten: eKnoten.length,
    eigenschaften: eEigenschaften.length,
    items: eItems.length,
    werte: eWerte.length,
    warnungen,
  };
}
