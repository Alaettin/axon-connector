import { sql } from "drizzle-orm";
import { blob, index, integer, primaryKey, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

/**
 * Die **Mandanten-DB**: eine SQLite-Datei je Arbeitsbereich, unter
 * `DATA_DIR/mandanten/<mandant_id>.db`.
 *
 * Hier stehen die Fachdaten. Kein `mandant_id` in irgendeiner Spalte, die Datei **ist**
 * die Grenze.
 *
 * In Auftrag 1 werden diese Tabellen angelegt und migriert, gefuellt werden sie erst in
 * Auftrag 2 und 3. Sie stehen trotzdem schon hier, weil ihre Form aus der Spezifikation
 * folgt und nicht aus dem Bauverlauf, und weil die beiden Indizes des heissen Pfades von
 * Anfang an tragen sollen.
 */

/** Die Klassifikationsebenen, `GET /product/hierarchy/levels`. */
export const ebenen = sqliteTable(
  "ebenen",
  {
    konnektorId: text("konnektor_id").notNull(),
    level: integer("level").notNull(),
    name: text("name").notNull(),
  },
  (t) => [primaryKey({ columns: [t.konnektorId, t.level] })],
);

/** Die Knoten des Klassifikationsbaums, `GET /product/hierarchies`. */
export const knoten = sqliteTable(
  "knoten",
  {
    id: text("id").primaryKey(),
    konnektorId: text("konnektor_id").notNull(),
    elternId: text("eltern_id"),
    level: integer("level").notNull(),
    name: text("name").notNull(),
  },
  (t) => [index("knoten_konnektor").on(t.konnektorId), index("knoten_eltern").on(t.elternId)],
);

/** Das Datenmodell, `GET /model`. */
export const eigenschaften = sqliteTable(
  "eigenschaften",
  {
    id: text("id").primaryKey(),
    konnektorId: text("konnektor_id").notNull(),
    /**
     * Der Vertrag nach aussen. Unterscheidet Gross- und Kleinschreibung, 1 bis 1000
     * Zeichen. Beim Umbenennen gehoert eine Warnung dazu: die DTI hat ihre
     * Zuordnungsregeln darauf gebaut und findet die Eigenschaft danach nicht mehr. Es gibt
     * keinen Aenderungsverlauf, die Warnung ist die einzige Stelle.
     */
    propertyId: text("property_id").notNull(),
    name: text("name").notNull().default(""),
    beschreibung: text("beschreibung").notNull().default(""),
    /** `property` oder `document`. */
    typ: text("typ").notNull().default("property"),
    /** MultiLanguageProperty: haengen die Werte an einer Sprache? */
    mlp: integer("mlp", { mode: "boolean" }).notNull().default(false),
    /** Woerterbuch von Schluesseln auf Wertelisten, als JSON. */
    filter: text("filter").notNull().default("{}"),
    /** Liste von IRDIs, als JSON. */
    semanticIds: text("semantic_ids").notNull().default("[]"),
    sortierung: integer("sortierung").notNull().default(0),
  },
  (t) => [
    /*
     * Zugleich der Index des heissen Pfades. Bis zum 11.12.2026 stand daneben ein zweiter,
     * gleich gebauter (`eigenschaft_property`), den keine Abfrage je benutzt hat, siehe
     * Migration 0002.
     */
    unique("eigenschaft_je_konnektor").on(t.konnektorId, t.propertyId),
  ],
);

/** Die Assets, `GET /product/{itemId}/hierarchy` und `GET /product/ids`. */
export const items = sqliteTable(
  "items",
  {
    id: text("id").primaryKey(),
    konnektorId: text("konnektor_id").notNull(),
    itemId: text("item_id").notNull(),
    /** Der Hierarchiepfad als JSON-Liste von Knotennamen. */
    hierarchiePfad: text("hierarchie_pfad").notNull().default("[]"),
    sortierung: integer("sortierung").notNull().default(0),
  },
  (t) => [unique("item_je_konnektor").on(t.konnektorId, t.itemId)],
);

/**
 * Die Werte, `POST /product/{itemId}/values` und `POST /product/{itemId}/documents`.
 *
 * Der heisse Pfad. Ein Aufruf haengt in der DTI an der Erzeugung einer AAS und damit am
 * Seitenaufbau eines Viewers: **eine** Abfrage ueber den Index, keine Schleife, und der
 * Sprachrueckfall wird in der Abfrage entschieden statt in JavaScript ueber mehrere
 * Runden.
 */
export const werte = sqliteTable(
  "werte",
  {
    id: text("id").primaryKey(),
    konnektorId: text("konnektor_id").notNull(),
    itemId: text("item_id").notNull(),
    propertyId: text("property_id").notNull(),
    /** Leerer String heisst: ohne Sprachkennzeichen. */
    sprache: text("sprache").notNull().default(""),
    wert: text("wert").notNull().default(""),
    /**
     * Der Abholweg bei Dokumenten: `wert` (Base64 in der Antwort), `referenz` (eine
     * oeffentlich erreichbare Adresse) oder `ticket`.
     *
     * `ticket` ist bei Bildern nicht erlaubt, der Guide sagt es ausdruecklich. Das gehoert
     * in die Validierung, sonst faellt es erst im AAS Viewer auf.
     */
    weg: text("weg").notNull().default("wert"),
    dateiId: text("datei_id"),
  },
  (t) => [
    /*
     * Der Index des heissen Pfades. Reihenfolge der Spalten ist die Reihenfolge der
     * Einschraenkung: erst der Konnektor, dann das Item, dann die Eigenschaft, dann die
     * Sprache. Bis zum 11.12.2026 stand daneben `wert_heiss` ueber die ersten drei Spalten,
     * ein reiner Praefix dieses Index. SQLite hat ihn nie gewaehlt, gepflegt werden musste
     * er bei jeder Zeile trotzdem, und beim Import war er ein Drittel der Schreibarbeit.
     */
    unique("wert_je_sprache").on(t.konnektorId, t.itemId, t.propertyId, t.sprache),
  ],
);

/**
 * Die hochgeladenen Dateien.
 *
 * Kleine Dateien liegen mit ihrem Inhalt direkt hier (`inhalt`), grosse in der Ablage und
 * tragen dann nur ihren `hash`. Genau eines von beiden ist gesetzt.
 */
export const dateien = sqliteTable(
  "dateien",
  {
    id: text("id").primaryKey(),
    konnektorId: text("konnektor_id").notNull(),
    name: text("name").notNull(),
    /**
     * Abgeleitet aus der **Endung**, nicht aus dem Header.
     *
     * Beim Hochladen meldet der Browser fuer CAD-Dateien `file.type === ""`, und ein
     * Speicher liefert dann `application/octet-stream`. Ein Header ist also nie leer und
     * eine Endungstabelle dahinter laeuft ins Leere. Von Hand korrigierbar.
     */
    mimeType: text("mime_type").notNull().default("application/octet-stream"),
    groesse: integer("groesse").notNull(),
    /** Gesetzt, wenn der Inhalt in der Ablage liegt. */
    hash: text("hash"),
    /** Gesetzt, wenn der Inhalt unter der Schwelle liegt und direkt hier steht. */
    inhalt: blob("inhalt"),
    angelegtAm: integer("angelegt_am")
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [index("datei_konnektor").on(t.konnektorId), index("datei_hash").on(t.hash)],
);

/**
 * Der Verweiszaehler der Ablage, je Mandant.
 *
 * Inhaltsadressiert ueber SHA-256: dasselbe Datenblatt an 200 Assets liegt einmal da.
 * Genau deshalb braucht es diesen Zaehler, denn ein Loeschen ohne Zaehlung wuerde die
 * anderen mitreissen.
 *
 * Bewusst **je Mandant** und nicht global: eine gemeinsame Ablage waere wieder eine
 * Grenze, die auf einer Spalte beruht statt auf einer Datei, und das ist genau das
 * Muster, das dieser Entwurf vermeidet. Der Preis ist doppelte Speicherung derselben
 * Datei in zwei Arbeitsbereichen, und das ist ein guter Preis.
 */
export const inhalte = sqliteTable("inhalte", {
  hash: text("hash").primaryKey(),
  groesse: integer("groesse").notNull(),
  verweise: integer("verweise").notNull().default(0),
});

/**
 * Das Abrufprotokoll. Einzelzeilen 30 Tage, danach bleibt je Tag eine Zusammenfassung in
 * `abrufeTage`.
 *
 * Es liegt hier und nicht in der Steuer-DB, obwohl es dort uebersichtlicher waere: es ist
 * die einzige Tabelle, in die bei **jedem** Zugriff von aussen geschrieben wird, und in
 * der Steuer-DB waere sie der eine Punkt, an dem sich alle Mandanten gegenseitig
 * blockieren.
 */
export const abrufe = sqliteTable(
  "abrufe",
  {
    id: text("id").primaryKey(),
    konnektorId: text("konnektor_id").notNull(),
    zeitpunkt: integer("zeitpunkt").notNull(),
    endpunkt: text("endpunkt").notNull(),
    itemId: text("item_id"),
    status: integer("status").notNull(),
    dauerMs: integer("dauer_ms").notNull(),
    grund: text("grund"),
  },
  (t) => [index("abruf_zeit").on(t.konnektorId, t.zeitpunkt)],
);

/** Die Tageszusammenfassung, die nach 30 Tagen von den Einzelzeilen uebrig bleibt. */
export const abrufeTage = sqliteTable(
  "abrufe_tage",
  {
    konnektorId: text("konnektor_id").notNull(),
    /** `JJJJ-MM-TT` in UTC. */
    tag: text("tag").notNull(),
    anzahl: integer("anzahl").notNull().default(0),
    fehler: integer("fehler").notNull().default(0),
    dauerSummeMs: integer("dauer_summe_ms").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.konnektorId, t.tag] })],
);

/**
 * Wer wann was an einem Konnektor geändert hat. In Organisationen dürfen alle alles; ohne
 * diese Liste ließe sich eine unerwartete Änderung niemandem zuordnen.
 */
export const verlauf = sqliteTable(
  "verlauf",
  {
    id: text("id").primaryKey(),
    konnektorId: text("konnektor_id").notNull(),
    zeitpunkt: integer("zeitpunkt").notNull(),
    /** Der Anzeigename des Benutzers zum Zeitpunkt der Änderung. */
    wer: text("wer").notNull(),
    /** Was geschah, als stabile Kennung; die Oberfläche übersetzt sie. */
    art: text("art").notNull(),
    /** Einzelheiten als JSON, je nach Art (Anzahl, Dateiname, alter und neuer Name). */
    angaben: text("angaben").notNull().default("{}"),
  },
  (t) => [index("verlauf_zeit").on(t.konnektorId, t.zeitpunkt)],
);
