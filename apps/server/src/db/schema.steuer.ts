import { sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

/**
 * Die **Steuer-DB**: wer es gibt, wem was gehoert und wo etwas liegt. Eine Datei,
 * `DATA_DIR/steuer.db`.
 *
 * Hier stehen keine Fachdaten. Die liegen je Mandant in einer eigenen Datei, siehe
 * `schema.mandant.ts`. Der Grund ist Isolation ohne Policies: ueber eine Dateigrenze
 * hinweg kann keine Abfrage etwas finden, und ein vergessenes `WHERE` ist damit kein
 * Datenleck. Der Zugriff wird an genau einer Stelle entschieden, beim Oeffnen der Datei.
 */

/**
 * Ein Arbeitsbereich. Heute entsteht bei der ersten Anmeldung genau einer je Nutzer, und
 * die Oberflaeche kennt keine Umschaltung.
 *
 * Die Tabelle steht trotzdem von Anfang an da: einen zweiten Nutzer nachtraeglich
 * hereinzulassen ist eine eingefuegte Zeile, aus einer Spalte `nutzer_id` nachtraeglich
 * ein Mandantenmodell zu machen ist eine Wanderung aller Daten und aller Dateien.
 */
export const mandanten = sqliteTable("mandanten", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  /**
   * Die Organisation aus AXON Studio, wenn dieser Bereich einer gehoert. Leer heisst: der
   * persoenliche Bereich eines Nutzers.
   *
   * **Eindeutig**, denn eine Organisation hat genau einen Arbeitsbereich. Der Hub sagt, wer
   * dazugehoert (Edge Function `konto`, Handlung `organisationen`); uebernommen wird das bei
   * der Anmeldung, siehe `services/organisationen.ts`.
   *
   * Warum ein eigener Mandant und nicht eine Spalte am Konnektor: ein Arbeitsbereich ist hier
   * eine eigene Datei, und genau das ist die Isolation. Ein geteilter Konnektor in der Datei
   * einer Person waere ein Zugriff ueber eine Dateigrenze hinweg, also wieder eine Bedingung,
   * die man vergessen kann.
   */
  organisationId: text("organisation_id").unique(),
  /**
   * `aktiv` oder `stillgelegt`. Ein stillgelegter Mandant behaelt seine Daten, seine
   * Konnektoren antworten mit 503. Automatisch geloescht wird nichts.
   */
  status: text("status").notNull().default("aktiv"),
  angelegtAm: integer("angelegt_am")
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

/**
 * Wer gehoert zu welchem Arbeitsbereich. `nutzer_id` ist der `sub` aus AXON Studio, im
 * Passwortbetrieb der feste String `einzelbenutzer`.
 *
 * Der Index auf `nutzer_id` traegt den haeufigsten Zugriff ueberhaupt: bei jeder Anfrage
 * wird aus der Sitzung der Mandant aufgeloest.
 */
export const mitgliedschaften = sqliteTable(
  "mitgliedschaften",
  {
    mandantId: text("mandant_id")
      .notNull()
      .references(() => mandanten.id, { onDelete: "cascade" }),
    nutzerId: text("nutzer_id").notNull(),
    rolle: text("rolle").notNull().default("eigentuemer"),
    angelegtAm: integer("angelegt_am")
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [primaryKey({ columns: [t.mandantId, t.nutzerId] }), index("mitglied_nutzer").on(t.nutzerId)],
);

/**
 * Das Konnektor-Register. Es loest den Schluessel aus der Adresse auf Mandant und
 * Konnektor auf, und das ist der einzige Grund, warum es in der Steuer-DB steht: die
 * oeffentliche API kennt beim Eintreffen einer Anfrage noch keinen Mandanten.
 */
export const konnektoren = sqliteTable(
  "konnektoren",
  {
    id: text("id").primaryKey(),
    /**
     * Der Schluessel aus der Basis-Adresse (`/c/{schluessel}/{name}`).
     *
     * Er **adressiert und authentifiziert zugleich** (Nutzerentscheidung 12.08.2026, nach
     * dem Entwurf). Deshalb liegt er im Klartext: die Einstellungen zeigen ihn an und
     * machen ihn kopierbar, ein Hash liesse sich nicht mehr anzeigen.
     *
     * Die Folge gehoert benannt: der Schluessel steht damit in Serverprotokollen und im
     * Browserverlauf, und wer eine Basis-Adresse weitergibt, gibt den Zugang mit. Was den
     * Fall abfedert: eine UUID v4 traegt 122 zufaellige Bit und ist nicht durchprobierbar,
     * das Neu-Erzeugen ist entworfen, und in Auftrag 2 kommt die Ratenbegrenzung je
     * Konnektor dazu.
     */
    schluessel: text("schluessel").notNull().unique(),
    mandantId: text("mandant_id")
      .notNull()
      .references(() => mandanten.id, { onDelete: "cascade" }),
    /** Das zweite Pfadsegment der Basis-Adresse. Nur `A-Za-z0-9_-`. */
    name: text("name").notNull(),
    /** Der Name, wie ihn die Oberflaeche zeigt; frei waehlbar. Leer bei Konnektoren von vor dem 14.12.2026, dann gilt `name`. */
    anzeigename: text("anzeigename"),
    /** `entwurf` oder `aktiv`. */
    status: text("status").notNull().default("entwurf"),
    /** Die Fassung der Konnektor-Spezifikation, die dieser Konnektor bedient. */
    specVersion: text("spec_version").notNull().default("1.0.0"),
    /** Die eigene Fassung, sie geht in `/versions` mit hinaus. */
    appVersion: text("app_version").notNull().default("1.0.0"),
    /**
     * Die Schalter je Konnektor, als JSON. Siehe `services/einstellungen.ts` fuer die Form
     * und die Vorgaben.
     *
     * Sie stehen hier und nicht in der Mandanten-DB, weil die oeffentliche API diese Zeile
     * ohnehin bei jeder Anfrage liest, um den Schluessel aufzuloesen. Ein zweiter Zugriff
     * auf eine zweite Datei waere ein Netzaufruf im heissen Pfad, nur fuer sechs Schalter.
     */
    einstellungen: text("einstellungen").notNull().default("{}"),
    /**
     * Zaehlt bei jeder Aenderung an Modell, Hierarchie, Items oder Werten hoch.
     *
     * `/model`, `/product/hierarchy/levels` und `/product/hierarchies` aendern sich fast
     * nie und werden im Prozess zwischengespeichert. Dieser Zaehler ist der Schluessel
     * dieses Zwischenspeichers und zugleich der ETag nach aussen: aendert er sich nicht,
     * ist die Antwort dieselbe.
     */
    fassung: integer("fassung").notNull().default(1),
    angelegtAm: integer("angelegt_am")
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    geaendertAm: integer("geaendert_am")
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    /** Gesetzt, solange der Konnektor im Papierkorb liegt. Die Adresse antwortet dann mit 401. */
    entferntAm: integer("entfernt_am"),
  },
  (t) => [unique("konnektor_name_je_mandant").on(t.mandantId, t.name), index("konnektor_mandant").on(t.mandantId)],
);

/** Die Grenzen je Arbeitsbereich. Ohne sie ist die erste Rueckmeldung ein volles Volume. */
export const kontingente = sqliteTable("kontingente", {
  mandantId: text("mandant_id")
    .primaryKey()
    .references(() => mandanten.id, { onDelete: "cascade" }),
  maxKonnektoren: integer("max_konnektoren").notNull().default(20),
  maxAblageBytes: integer("max_ablage_bytes").notNull().default(2 * 1024 * 1024 * 1024),
  maxAssets: integer("max_assets").notNull().default(50_000),
});

/**
 * Mitgefuehrte Zaehler je Mandant.
 *
 * Der benannte Preis der Trennung: eine Auswertung ueber alle Mandanten braucht sonst
 * einen Faecherlauf ueber alle Dateien. Fuer die drei Zahlen, die ein Kontingent braucht,
 * ist ein mitgefuehrter Stand billiger als jede Abfrage.
 */
export const zaehler = sqliteTable("zaehler", {
  mandantId: text("mandant_id")
    .primaryKey()
    .references(() => mandanten.id, { onDelete: "cascade" }),
  konnektoren: integer("konnektoren").notNull().default(0),
  ablageBytes: integer("ablage_bytes").notNull().default(0),
  assets: integer("assets").notNull().default(0),
});
