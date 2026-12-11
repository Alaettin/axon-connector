import { asc, eq, sql } from "drizzle-orm";
import { abrufe, dateien, ebenen, eigenschaften, items } from "../db/schema.mandant.js";
import type { Kontext } from "../kontext.js";
import { holeEinstellungen } from "./konnektorEinstellungen.js";

/**
 * Was die Oberfläche zum Anzeigen braucht.
 *
 * Getrennt von den Diensten der öffentlichen API: dort wird nach der Spec geantwortet, hier
 * nach dem, was die sechs Bildschirme zeichnen. Dieselben Tabellen, zwei Sichten, und keine
 * von beiden verbiegt sich für die andere.
 */

export interface BestandEigenschaft {
  propertyId: string;
  name: string;
  beschreibung: string;
  typ: string;
  mlp: boolean;
  filter: Record<string, string[]>;
  semanticIds: string[];
  /** Bei wie vielen Assets steht ein Wert? Für die Spalte „belegt". */
  belegt: number;
}

export interface BestandItem {
  itemId: string;
  hierarchiePfad: string[];
  /** Wie viele Werte hängen an diesem Asset? Für den Assetwähler. */
  werte: number;
}

export interface BestandWert {
  itemId: string;
  propertyId: string;
  sprache: string;
  wert: string;
  weg: string;
  dateiId: string | null;
  dateiName: string | null;
  mimeType: string | null;
  groesse: number | null;
}

export interface Bestand {
  sprachen: string[];
  ebenen: { level: number; name: string }[];
  eigenschaften: BestandEigenschaft[];
  items: BestandItem[];
  werte: BestandWert[];
  /** Ist die Werteliste auf eine Auswahl von Assets beschränkt? */
  ausschnitt: boolean;
  /**
   * Für welche Assets `werte` vollständig ist: `null` heißt alle, `[]` heißt keine.
   *
   * Die Oberfläche braucht das, um „noch nicht geladen" von „leer" zu unterscheiden. Ein
   * Raster, das eine Spalte ohne geladene Werte leer zeichnet, behauptet einen leeren Bestand.
   */
  werteFuer: string[] | null;
}

function alsObjekt(roh: string): Record<string, string[]> {
  try {
    const wert = JSON.parse(roh) as unknown;
    if (typeof wert !== "object" || wert === null || Array.isArray(wert)) return {};
    const raus: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(wert as Record<string, unknown>)) {
      if (Array.isArray(v)) raus[k] = v.map(String);
    }
    return raus;
  } catch {
    return {};
  }
}

function alsListe(roh: string): string[] {
  try {
    const wert = JSON.parse(roh) as unknown;
    return Array.isArray(wert) ? wert.map(String) : [];
  } catch {
    return [];
  }
}

/**
 * Der Bestand eines Konnektors, wahlweise auf eine Assetauswahl beschränkt.
 *
 * **Die Beschränkung ist der Punkt.** Das Raster zeigt nie den ganzen Bestand, sondern eine
 * Auswahl von Spalten; bei 5000 Assets und 250 Eigenschaften wären das über eine Million
 * Werte, die niemand ansieht. Ohne `nurAssets` kommen die Werte **aller** Assets, das ist
 * der Weg für den Export und nicht der für die Anzeige.
 */
export function holeBestand(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  nurAssets?: string[],
  /**
   * Ganz ohne Werte. Der Weg für den Rahmen der Oberfläche: Datenmodell, Assets, Ebenen und
   * Sprachen brauchen alle Bereiche, die Werte nur das Raster, und das fragt sie für seine
   * sichtbaren Spalten eigens nach.
   */
  ohneWerte = false,
): Bestand {
  const db = ctx.mandanten.hole(mandantId);

  const eigenschaftszeilen = db
    .select()
    .from(eigenschaften)
    .where(eq(eigenschaften.konnektorId, konnektorId))
    .orderBy(asc(eigenschaften.sortierung), asc(eigenschaften.propertyId))
    .all();

  /*
   * Die Klammer um das `or` ist der Inhalt dieser Abfrage: ohne sie bindet SQLite
   * `(konnektor and wert) or datei`, und jede Dokumentzeile eines **anderen** Konnektors im
   * selben Arbeitsbereich zaehlte hier mit. So stand es bis zum 11.12.2026.
   */
  const belegtJe = new Map<string, number>();
  for (const z of db.all<{ propertyId: string; anzahl: number }>(sql`
    select property_id as propertyId, count(distinct item_id) as anzahl
    from werte where konnektor_id = ${konnektorId} and (wert <> '' or datei_id is not null)
    group by property_id
  `)) {
    belegtJe.set(z.propertyId, z.anzahl);
  }

  const werteJeItem = new Map<string, number>();
  for (const z of db.all<{ itemId: string; anzahl: number }>(sql`
    select item_id as itemId, count(*) as anzahl
    from werte where konnektor_id = ${konnektorId}
    group by item_id
  `)) {
    werteJeItem.set(z.itemId, z.anzahl);
  }

  const itemzeilen = db
    .select()
    .from(items)
    .where(eq(items.konnektorId, konnektorId))
    .orderBy(asc(items.sortierung), asc(items.itemId))
    .all();

  const ausschnitt = Array.isArray(nurAssets) && nurAssets.length > 0;
  const wertzeilen = ohneWerte
    ? []
    : holeWerte(ctx, mandantId, konnektorId, ausschnitt ? nurAssets : undefined);

  /*
   * Die Sprachen sind die **Vereinigung** aus abgeleiteten und gepflegten.
   *
   * Abgeleitet, damit ein Konnektor mit `fr` in den Werten die Spalte bekommt, ohne dass
   * jemand eine Liste pflegt. Gepflegt, weil eine rein abgeleitete Liste den **ersten** Wert
   * nicht erzeugen kann: eine MultiLanguageProperty in einem frischen Konnektor hatte bis
   * zum 24.08.2026 keine einzige Sprachspalte und war deshalb nie zu befuellen.
   *
   * Eine gepflegte Sprache aus der Liste zu nehmen loescht keine Werte. Steht sie noch in
   * Werten, bleibt sie ueber die Ableitung sichtbar, und das ist richtig so: eine Spalte
   * verschwinden zu lassen, in der Daten stehen, versteckt sie nur.
   */
  const abgeleitet = db
    .all<{ sprache: string }>(
      sql`select distinct sprache from werte where konnektor_id = ${konnektorId} and sprache <> ''`,
    )
    .map((z) => z.sprache);
  const gepflegt = holeEinstellungen(ctx, mandantId, konnektorId).sprachen;
  const sprachen = [...new Set([...abgeleitet, ...gepflegt])].sort();

  return {
    sprachen,
    ebenen: db
      .select({ level: ebenen.level, name: ebenen.name })
      .from(ebenen)
      .where(eq(ebenen.konnektorId, konnektorId))
      .orderBy(asc(ebenen.level))
      .all(),
    eigenschaften: eigenschaftszeilen.map((z) => ({
      propertyId: z.propertyId,
      name: z.name,
      beschreibung: z.beschreibung,
      typ: z.typ,
      mlp: z.mlp,
      filter: alsObjekt(z.filter),
      semanticIds: alsListe(z.semanticIds),
      belegt: belegtJe.get(z.propertyId) ?? 0,
    })),
    items: itemzeilen.map((z) => ({
      itemId: z.itemId,
      hierarchiePfad: alsListe(z.hierarchiePfad),
      werte: werteJeItem.get(z.itemId) ?? 0,
    })),
    werte: wertzeilen,
    ausschnitt: ausschnitt || ohneWerte,
    werteFuer: ohneWerte ? [] : ausschnitt ? (nurAssets as string[]) : null,
  };
}

/**
 * Die Werte eines Konnektors, auf Wunsch nur fuer bestimmte Assets.
 *
 * Der Weg des Rasters seit dem 11.12.2026: es zeigt alle Assets nebeneinander und laedt die
 * Werte nur fuer die Spalten nach, die gerade im Bild sind. Ohne `nurAssets` alle Werte.
 */
export function holeWerte(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  nurAssets?: string[],
): BestandWert[] {
  const db = ctx.mandanten.hole(mandantId);
  const nurDiese =
    nurAssets !== undefined
      ? sql` and w.item_id in (${sql.join(
          nurAssets.map((a) => sql`${a}`),
          sql`, `,
        )})`
      : sql``;
  return db.all<BestandWert>(sql`
    select w.item_id as itemId, w.property_id as propertyId, w.sprache as sprache,
           w.wert as wert, w.weg as weg, w.datei_id as dateiId,
           d.name as dateiName, d.mime_type as mimeType, d.groesse as groesse
    from werte w
    left join dateien d on d.id = w.datei_id
    where w.konnektor_id = ${konnektorId}${nurDiese}
    order by w.property_id, w.item_id, w.sprache
  `);
}

/**
 * Wo eine Datei zugeordnet ist, für das Dateiblatt im Bereich Dokumente.
 *
 * Eigens gefragt, weil der Rahmen der Oberfläche seit dem 11.12.2026 keine Werte mehr lädt.
 * Vorher stand die Liste aus `bestand.werte`, und dafür kam jeder Wert jedes Assets herüber.
 */
export function holeZuordnungen(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  dateiId: string,
): { itemId: string; propertyId: string; sprache: string }[] {
  const db = ctx.mandanten.hole(mandantId);
  return db.all<{ itemId: string; propertyId: string; sprache: string }>(sql`
    select item_id as itemId, property_id as propertyId, sprache
    from werte where konnektor_id = ${konnektorId} and datei_id = ${dateiId}
    order by item_id, property_id, sprache
  `);
}

/** Die Dateien eines Konnektors samt ihrer Verwendung. Für den Bereich Dokumente. */
export function holeDateien(ctx: Kontext, mandantId: string, konnektorId: string) {
  const db = ctx.mandanten.hole(mandantId);
  const verwendung = new Map<string, number>();
  for (const z of db.all<{ dateiId: string; anzahl: number }>(sql`
    select datei_id as dateiId, count(*) as anzahl
    from werte where konnektor_id = ${konnektorId} and datei_id is not null
    group by datei_id
  `)) {
    verwendung.set(z.dateiId, z.anzahl);
  }

  return db
    .select({
      id: dateien.id,
      name: dateien.name,
      mimeType: dateien.mimeType,
      groesse: dateien.groesse,
      hash: dateien.hash,
      angelegtAm: dateien.angelegtAm,
    })
    .from(dateien)
    .where(eq(dateien.konnektorId, konnektorId))
    .orderBy(asc(dateien.name))
    .all()
    .map((z) => ({
      ...z,
      hash: undefined,
      /** `datenbank` oder `ablage`. Für den Nutzer die Erklärung für Ladezeiten. */
      wo: z.hash === null ? "datenbank" : "ablage",
      zuordnungen: verwendung.get(z.id) ?? 0,
    }));
}

/**
 * Das Abrufprotokoll, ausgewertet für den Bereich Monitoring.
 *
 * @param stunden Rückblick in Stunden: 24, 168 oder 720.
 */
export function holeMonitoring(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  stunden: number,
) {
  const db = ctx.mandanten.hole(mandantId);
  const seit = Date.now() - stunden * 60 * 60 * 1000;

  const roh = db
    .all<{ anzahl: number; fehler: number }>(
      sql`select count(*) as anzahl, sum(case when status >= 400 then 1 else 0 end) as fehler
          from abrufe where konnektor_id = ${konnektorId} and zeitpunkt >= ${seit}`,
    )
    .at(0) ?? { anzahl: 0, fehler: 0 };

  /*
   * Dazu die Tageswerte aus `abrufe_tage`.
   *
   * Nach dem Aufräumlauf stehen Abrufe, die älter als 30 Tage sind, nur noch dort. Ohne
   * diese Summe zeigte der Blick auf 30 Tage nach dem ersten Aufräumen **weniger** als
   * vorher, und zwar ohne Hinweis: eine Zahl, die schrumpft, weil aufgeräumt wurde, ist von
   * einem ausgefallenen Konnektor nicht zu unterscheiden.
   *
   * Doppelt gezählt wird nichts: was gefaltet wurde, ist aus `abrufe` gelöscht. Der
   * Randtag zählt allerdings ganz mit, auch die Stunden vor `seit`. Bei Tageskörnung ist
   * das die ehrlichere Wahl, als einen Tag ganz wegzulassen.
   */
  const tage = db
    .all<{ anzahl: number; fehler: number; dauer: number }>(
      sql`select coalesce(sum(anzahl), 0) as anzahl,
                 coalesce(sum(fehler), 0) as fehler,
                 coalesce(sum(dauer_summe_ms), 0) as dauer
          from abrufe_tage
          where konnektor_id = ${konnektorId}
            and tag >= date(${seit} / 1000, 'unixepoch')`,
    )
    .at(0) ?? { anzahl: 0, fehler: 0, dauer: 0 };

  const gesamt = {
    anzahl: roh.anzahl + tage.anzahl,
    fehler: (roh.fehler ?? 0) + tage.fehler,
  };

  /*
   * p95 und Median über eine Fensterfunktion, nicht über alle Zeilen im Speicher. Bei einem
   * Konnektor mit hunderttausend Abrufen im Monat wäre das Laden aller Dauern in JavaScript
   * die eine Stelle, an der dieser Bildschirm langsam wird.
   */
  const dauern = db
    .all<{ p50: number; p95: number }>(
      sql`
      with sortiert as (
        select dauer_ms, row_number() over (order by dauer_ms) as rn, count(*) over () as n
        from abrufe where konnektor_id = ${konnektorId} and zeitpunkt >= ${seit}
      )
      select
        max(case when rn = max(1, cast(n * 0.5 as integer)) then dauer_ms end) as p50,
        max(case when rn = max(1, cast(n * 0.95 as integer)) then dauer_ms end) as p95
      from sortiert`,
    )
    .at(0) ?? { p50: 0, p95: 0 };

  const jeEndpunkt = db.all<{
    endpunkt: string;
    anzahl: number;
    fehler: number;
    p95: number;
  }>(sql`
    select endpunkt, count(*) as anzahl,
           sum(case when status >= 400 then 1 else 0 end) as fehler,
           max(dauer_ms) as p95
    from abrufe where konnektor_id = ${konnektorId} and zeitpunkt >= ${seit}
    group by endpunkt order by anzahl desc`);

  // Die Balken je Stunde, immer 24 Eimer, auch leere: eine Lücke im Diagramm ist eine
  // Aussage, ein fehlender Balken sieht nach einem Fehler in der Grafik aus.
  const proStunde = Array.from({ length: 24 }, () => ({ ok: 0, fehler: 0 }));
  const fensterMs = (stunden * 60 * 60 * 1000) / 24;
  /*
   * Gezaehlt in SQL, nicht in JavaScript: ein Konnektor, den eine DTI im Minutentakt fragt,
   * hat in 30 Tagen vierzigtausend Zeilen, und die kamen bis zum 11.12.2026 alle einzeln
   * herueber, nur um in 24 Eimer zu fallen. `min(23, ...)` wie vorher, damit der juengste
   * Abruf genau an der Grenze nicht in einem 25. Eimer landet.
   */
  for (const z of db.all<{ eimer: number; ok: number; fehler: number }>(
    sql`select min(23, cast((zeitpunkt - ${seit}) / ${fensterMs} as integer)) as eimer,
               sum(case when status >= 400 then 0 else 1 end) as ok,
               sum(case when status >= 400 then 1 else 0 end) as fehler
        from abrufe
        where konnektor_id = ${konnektorId} and zeitpunkt >= ${seit}
        group by 1`,
  )) {
    const ziel = proStunde[z.eimer];
    if (ziel === undefined) continue;
    ziel.ok += z.ok;
    ziel.fehler += z.fehler;
  }

  const letzte = db
    .select()
    .from(abrufe)
    .where(eq(abrufe.konnektorId, konnektorId))
    .orderBy(sql`zeitpunkt desc`)
    .limit(50)
    .all();

  return {
    gesamt: gesamt.anzahl,
    fehler: gesamt.fehler,
    p50: dauern.p50 ?? 0,
    p95: dauern.p95 ?? 0,
    proStunde,
    jeEndpunkt,
    letzte,
    /*
     * Wie viele der gezählten Abrufe nur noch als Tageswert vorliegen.
     *
     * Der Bildschirm sagt es dazu, statt es zu verschweigen: für diesen Teil gibt es keine
     * Laufzeitverteilung, keine Aufschlüsselung je Endpunkt und keine Einzelzeile in der
     * Liste. Wer die Zahlen nebeneinanderlegt und den Unterschied nicht erklärt bekommt,
     * hält ihn für einen Fehler.
     */
    gefaltet: tage.anzahl,
    gefalteteDauerMs: tage.dauer,
  };
}
