import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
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
import { fuehreAssetsNach, pruefeAssetGrenze, zaehleAssets } from "./mandanten.js";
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
 * Der Seitencache waehrend einer Aussaat, in KiB (negativ heisst in SQLite: KiB statt Seiten).
 *
 * Gemessen am 12.08.2026: 5000 Assets mit 250 Eigenschaften brauchten 143 Sekunden, und das
 * Zerlegen der Datei davon nur 4,5. Der Rest steckte in den B-Baeumen von `werte`, die bei
 * jeder Zeile an einer zufaelligen Stelle wachsen (UUID als Schluessel). Mit dem Vorgabewert
 * von 2 MB faellt dabei fast jede Seite aus dem Cache und wird von der Platte nachgelesen.
 * 64 MB fuer die Dauer des Laufs, danach zurueck: der Speicher gehoert sonst fuenfzig
 * offenen Mandantendateien zugleich.
 */
const AUSSAAT_CACHE_KIB = 65_536;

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

  /*
   * Die Asset-Grenze gilt fuer den ganzen Arbeitsbereich. Die Aussaat ersetzt die Items
   * **dieses** Konnektors, also zaehlt der Bestand ohne sie plus die neuen.
   */
  const assetsVorher = zaehleAssets(ctx, mandantId);
  const assetsDieses =
    db.all<{ n: number }>(sql`select count(*) as n from items where konnektor_id = ${konnektorId}`).at(0)
      ?.n ?? 0;
  pruefeAssetGrenze(ctx, mandantId, assetsVorher, assetsVorher - assetsDieses + eItems.length);

  // --- Schreiben, in einer Transaktion ---

  /*
   * **Vorbereitete Anweisungen direkt an better-sqlite3**, eine je Tabelle, zeilenweise
   * ausgefuehrt. Drizzle baut fuer jedes `insert().values()` die Anweisung neu und laesst sie
   * neu vorbereiten, auch gebuendelt zu 500 Zeilen. Eine einmal vorbereitete Anweisung
   * kostet je Zeile nur noch das Binden. Die Spaltennamen stehen hier ausgeschrieben, das
   * ist der Preis; `test/aussaat` und die Vertragstests fangen eine vergessene Spalte.
   */
  const roh = ctx.mandanten.holeRoh(mandantId);
  const neuEbene = roh.prepare(
    "insert into ebenen (konnektor_id, level, name) values (?, ?, ?)",
  );
  const neuKnoten = roh.prepare(
    "insert into knoten (id, konnektor_id, eltern_id, level, name) values (?, ?, ?, ?, ?)",
  );
  const neuEigenschaft = roh.prepare(
    `insert into eigenschaften
       (id, konnektor_id, property_id, name, beschreibung, typ, mlp, filter, semantic_ids, sortierung)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const neuItem = roh.prepare(
    "insert into items (id, konnektor_id, item_id, hierarchie_pfad, sortierung) values (?, ?, ?, ?, ?)",
  );
  const neuWert = roh.prepare(
    `insert into werte (id, konnektor_id, item_id, property_id, sprache, wert, weg, datei_id)
     values (?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  const cacheVorher = roh.pragma("cache_size", { simple: true }) as number;
  roh.pragma(`cache_size = -${String(AUSSAAT_CACHE_KIB)}`);
  try {
    db.transaction((tx) => {
      tx.delete(werte).where(eq(werte.konnektorId, konnektorId)).run();
      tx.delete(items).where(eq(items.konnektorId, konnektorId)).run();
      tx.delete(eigenschaften).where(eq(eigenschaften.konnektorId, konnektorId)).run();
      tx.delete(knoten).where(eq(knoten.konnektorId, konnektorId)).run();
      tx.delete(ebenen).where(eq(ebenen.konnektorId, konnektorId)).run();

      for (const e of eEbenen) neuEbene.run(konnektorId, e.level, e.name);

      // Erst alle Knoten anlegen, dann die Eltern setzen: ein Elternteil darf in der Eingabe
      // hinter seinem Kind stehen.
      const knotenIds = new Map<string, string>();
      for (const k of eKnoten) knotenIds.set(`${String(k.level)}:${k.name}`, randomUUID());
      for (const k of eKnoten) {
        const elternSchluessel = k.eltern == null ? null : `${String(k.level - 1)}:${k.eltern}`;
        neuKnoten.run(
          knotenIds.get(`${String(k.level)}:${k.name}`) as string,
          konnektorId,
          elternSchluessel === null ? null : (knotenIds.get(elternSchluessel) ?? null),
          k.level,
          k.name,
        );
      }

      eEigenschaften.forEach((p, reihe) => {
        neuEigenschaft.run(
          randomUUID(),
          konnektorId,
          p.propertyId,
          p.name ?? "",
          p.beschreibung ?? "",
          p.typ ?? "property",
          (p.mlp ?? false) ? 1 : 0,
          JSON.stringify(p.filter ?? {}),
          JSON.stringify(p.semanticIds ?? []),
          reihe,
        );
      });

      eItems.forEach((i, reihe) => {
        neuItem.run(randomUUID(), konnektorId, i.itemId, JSON.stringify(i.hierarchiePfad ?? []), reihe);
      });

      for (const w of eWerte) {
        neuWert.run(
          randomUUID(),
          konnektorId,
          w.itemId,
          w.propertyId,
          w.sprache ?? "",
          w.wert ?? "",
          // Der oben schon entschiedene Weg, damit hier nicht zum zweiten Mal abgeleitet wird.
          wegJeWert.get(w) ?? "wert",
          w.dateiId ?? null,
        );
      }
    });
  } finally {
    roh.pragma(`cache_size = ${String(cacheVorher)}`);
  }

  neueFassung(ctx, mandantId, konnektorId, schluessel);
  fuehreAssetsNach(ctx, mandantId);

  return {
    ebenen: eEbenen.length,
    knoten: eKnoten.length,
    eigenschaften: eEigenschaften.length,
    items: eItems.length,
    werte: eWerte.length,
    warnungen,
  };
}
