import { sql } from "drizzle-orm";
import type { MandantDb } from "../db/client.js";

/**
 * Der Aufräumlauf für das Abrufprotokoll.
 *
 * In `abrufe` steht eine Zeile je Zugriff von außen. Das ist die einzige Tabelle, die von
 * allein wächst, ohne dass jemand etwas einträgt: ein Konnektor, den eine DTI im
 * Minutentakt fragt, sammelt eine halbe Million Zeilen im Jahr. Nach 30 Tagen bleibt davon
 * je Tag und Konnektor eine Zeile in `abrufe_tage` übrig, die Einzelzeilen fallen weg.
 *
 * **Warum am Öffnen einer Mandantendatei und nicht an einem Zeitgeber:** der Lauf greift
 * genau dort, wo das Protokoll wächst. Ein Mandant, den niemand anfasst, bekommt auch keine
 * neuen Zeilen. Ein täglicher Lauf über alle Mandanten würde stattdessen jede Datei öffnen,
 * auch die seit Monaten unberührten, und den Handle-Zwischenspeicher mit Dateien füllen,
 * die niemand braucht.
 */

/** Wie lange die Einzelzeilen bleiben. Darüber hinaus zählt nur noch der Tageswert. */
export const AUFBEWAHRUNG_TAGE = 30;

/**
 * Faltet alles vor der Grenze zu Tageswerten und löscht die Einzelzeilen.
 *
 * In **einer** Transaktion: zwischen dem Zusammenfassen und dem Löschen darf nichts liegen,
 * sonst zählt ein Absturz in der Lücke die Zeilen beim nächsten Lauf ein zweites Mal.
 *
 * Gibt die Zahl der weggefallenen Einzelzeilen zurück, damit ein Aufrufer sie protokollieren
 * kann. Ein Aufräumlauf, dessen Wirkung niemand sieht, lässt sich nicht von einem
 * unterlassenen unterscheiden.
 */
export function raeumeProtokollAuf(db: MandantDb, jetzt = Date.now()): number {
  const grenze = jetzt - AUFBEWAHRUNG_TAGE * 24 * 60 * 60 * 1000;

  return db.transaction((tx) => {
    const offen =
      tx
        .all<{ anzahl: number }>(sql`select count(*) as anzahl from abrufe where zeitpunkt < ${grenze}`)
        .at(0)?.anzahl ?? 0;
    if (offen === 0) return 0;

    /*
     * `zeitpunkt` steht in Millisekunden, `date(..., 'unixepoch')` erwartet Sekunden. Die
     * Division ist Ganzzahldivision, denn beide Seiten sind Ganzzahlen, und das ist hier
     * genau richtig: der Tag in UTC, ohne Bruchteil.
     */
    tx.run(sql`
      insert into abrufe_tage (konnektor_id, tag, anzahl, fehler, dauer_summe_ms)
      select konnektor_id,
             date(zeitpunkt / 1000, 'unixepoch'),
             count(*),
             sum(case when status >= 400 then 1 else 0 end),
             sum(dauer_ms)
      from abrufe
      where zeitpunkt < ${grenze}
      group by 1, 2
      on conflict (konnektor_id, tag) do update set
        anzahl = anzahl + excluded.anzahl,
        fehler = fehler + excluded.fehler,
        dauer_summe_ms = dauer_summe_ms + excluded.dauer_summe_ms`);

    tx.run(sql`delete from abrufe where zeitpunkt < ${grenze}`);
    return offen;
  });
}

/**
 * Merkt sich je Mandant, wann zuletzt aufgeräumt wurde.
 *
 * Nur im Prozess, nicht auf der Platte: nach einem Neustart einmal zu viel aufzuräumen
 * kostet nichts, ein Eintrag in der Datenbank dagegen wäre ein weiterer Schreibzugriff im
 * heißen Pfad.
 */
const zuletzt = new Map<string, number>();

/** Höchstens einmal je Tag und Mandant. `hole` steht im heißen Pfad. */
const ABSTAND_MS = 24 * 60 * 60 * 1000;

/**
 * Der Einstieg für den Mandantenspeicher: räumt auf, wenn es an der Zeit ist, und tut sonst
 * nichts.
 *
 * Ein Fehler hier darf den Zugriff auf den Mandanten **nicht** verhindern. Aufräumen ist
 * Hausarbeit; wenn sie scheitert, ist das ein Fall fürs Protokoll und nicht für den Nutzer,
 * der gerade eine Seite laden will.
 */
export function raeumeGelegentlichAuf(
  db: MandantDb,
  mandantId: string,
  melde?: (text: string) => void,
  jetzt = Date.now(),
): void {
  const letzter = zuletzt.get(mandantId);
  if (letzter !== undefined && jetzt - letzter < ABSTAND_MS) return;
  zuletzt.set(mandantId, jetzt);

  try {
    const weg = raeumeProtokollAuf(db, jetzt);
    if (weg > 0) {
      melde?.(`Abrufprotokoll ${mandantId}: ${String(weg)} Einzelzeilen zu Tageswerten gefaltet.`);
    }
  } catch (ursache) {
    melde?.(`Abrufprotokoll ${mandantId} ließ sich nicht aufräumen: ${String(ursache)}`);
  }
}

/** Nur für Tests: den Merker vergessen, damit der nächste Aufruf wieder läuft. */
export function vergissAufraeumstand(): void {
  zuletzt.clear();
}
