import { rmSync } from "node:fs";
import { join } from "node:path";
import type { Database as SqliteDatabase } from "better-sqlite3";
import { raeumeGelegentlichAuf } from "../services/protokoll.js";
import { oeffneMandantDb, type MandantDb } from "./client.js";
import { migriereMandant } from "./migrate.js";

/**
 * Der Zwischenspeicher offener Mandantendateien.
 *
 * Eine Datei je Mandant heisst: beliebig viele Dateihandles. Ohne Verwaltung waeren nach
 * genug Anmeldungen alle offen. 50 gleichzeitig offene Dateien sind der gewaehlte Wert,
 * darueber wird die am laengsten unbenutzte geschlossen (LRU).
 *
 * Die Reihenfolge kommt aus `Map`: sie haelt die Einfuegereihenfolge, ein `delete` und
 * ein erneutes `set` schiebt einen Eintrag also ans Ende. Der erste Eintrag ist damit
 * immer der am laengsten unbenutzte. Keine Bibliothek noetig.
 */
const HANDLES = 50;

interface Offen {
  readonly db: MandantDb;
  readonly sqlite: SqliteDatabase;
}

export class Mandantenspeicher {
  private readonly offen = new Map<string, Offen>();

  constructor(
    private readonly verzeichnis: string,
    private readonly migrationen: string,
    /** Wohin der Aufraeumlauf meldet. Ohne Angabe schweigt er, etwa in Tests. */
    private readonly melde?: (text: string) => void,
  ) {}

  private pfadVon(mandantId: string): string {
    /*
     * Der Name der Datei kommt aus einer Kennung, die wir selbst vergeben (UUID). Trotzdem
     * geprueft: aus einer Kennung wird hier ein Dateipfad, und eine Kennung mit `..` oder
     * einem Schraegstrich waere ein Ausbruch aus dem Verzeichnis. Die Pruefung kostet
     * nichts und haelt die Annahme fest, statt sie zu glauben.
     */
    if (!/^[A-Za-z0-9_-]+$/.test(mandantId)) {
      throw new Error(`Unzulaessige Mandantenkennung: ${mandantId}`);
    }
    return join(this.verzeichnis, `${mandantId}.db`);
  }

  /**
   * Oeffnet die Datei eines Mandanten, legt sie an, wenn es sie nicht gibt, und migriert
   * sie dabei. Ein zweiter Aufruf gibt dasselbe Handle zurueck.
   */
  hole(mandantId: string): MandantDb {
    const vorhanden = this.offen.get(mandantId);
    if (vorhanden !== undefined) {
      // Ans Ende schieben: dieser Eintrag ist jetzt der zuletzt benutzte.
      this.offen.delete(mandantId);
      this.offen.set(mandantId, vorhanden);
      raeumeGelegentlichAuf(vorhanden.db, mandantId, this.melde);
      return vorhanden.db;
    }

    const { db, sqlite } = oeffneMandantDb(this.pfadVon(mandantId));
    migriereMandant(db, this.migrationen);
    this.offen.set(mandantId, { db, sqlite });
    /*
     * Nach der Migration, nie davor: der Aufraeumlauf schreibt in `abrufe_tage`, und die
     * Tabelle gibt es erst, wenn die Migration durch ist. Und **nach** dem Eintrag in die
     * Karte, damit ein Fehler im Aufraeumen kein Handle verwaist zuruecklaesst.
     */
    raeumeGelegentlichAuf(db, mandantId, this.melde);

    if (this.offen.size > HANDLES) {
      const aeltester = this.offen.keys().next();
      if (!aeltester.done) this.schliesse(aeltester.value);
    }
    return db;
  }

  /**
   * Die rohe better-sqlite3-Verbindung derselben Datei, fuer vorbereitete Anweisungen im
   * Massenschreiben (`saeAus`). Oeffnet und migriert wie `hole`, es ist dasselbe Handle.
   */
  holeRoh(mandantId: string): SqliteDatabase {
    this.hole(mandantId);
    return (this.offen.get(mandantId) as Offen).sqlite;
  }

  /** Schliesst genau ein Handle. Die Datei bleibt liegen. */
  schliesse(mandantId: string): void {
    const eintrag = this.offen.get(mandantId);
    if (eintrag === undefined) return;
    eintrag.sqlite.close();
    this.offen.delete(mandantId);
  }

  /**
   * Entfernt die Datei eines Mandanten samt ihrer WAL-Begleiter.
   *
   * Erst schliessen, dann loeschen: eine offene SQLite-Datei unter Windows zu entfernen
   * scheitert, und unter Linux verschwaende der Prozess sonst ein Handle auf eine Datei,
   * die es nicht mehr gibt.
   */
  entferne(mandantId: string): void {
    this.schliesse(mandantId);
    const pfad = this.pfadVon(mandantId);
    for (const anhang of ["", "-wal", "-shm"]) {
      rmSync(`${pfad}${anhang}`, { force: true });
    }
  }

  /** Schliesst alles. Gehoert an das Ende des Prozesses und an das Ende jedes Tests. */
  schliesseAlle(): void {
    for (const eintrag of this.offen.values()) eintrag.sqlite.close();
    this.offen.clear();
  }

  /** Nur fuer Tests und Kennzahlen: wie viele Dateien sind gerade offen? */
  get anzahlOffen(): number {
    return this.offen.size;
  }
}
