import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Mandantenspeicher } from "../src/db/mandanten.js";
import { abrufe, abrufeTage } from "../src/db/schema.mandant.js";
import {
  AUFBEWAHRUNG_TAGE,
  raeumeProtokollAuf,
  vergissAufraeumstand,
} from "../src/services/protokoll.js";
import { holeMonitoring } from "../src/services/bestand.js";
import { MIGRATIONEN } from "./helpers/app.js";
import type { MandantDb } from "../src/db/client.js";

/**
 * Der Aufräumlauf für das Abrufprotokoll.
 *
 * `abrufe` ist die einzige Tabelle, die von allein wächst. Was hier gemessen wird, ist nicht
 * nur, dass die alten Zeilen verschwinden, sondern dass ihre **Summen erhalten bleiben**:
 * ein Aufräumlauf, der Zahlen verliert, ist Datenverlust mit einem freundlichen Namen.
 */

const TAG = 24 * 60 * 60 * 1000;
const JETZT = Date.UTC(2026, 7, 12, 12, 0, 0);

let verzeichnis: string;
let speicher: Mandantenspeicher;

beforeEach(() => {
  /*
   * Die Uhr wird auf `JETZT` gestellt, und das ist keine Feinheit: alle Zeilen dieser Datei
   * liegen relativ zu diesem Zeitpunkt, `holeMonitoring` rechnet aber mit `Date.now()`.
   * Ohne die feste Uhr wandert der Rueckblick mit dem Kalender davon, und der Test faellt
   * irgendwann um, ohne dass jemand etwas geaendert haette: gemessen am 07.09.2026, als die
   * "40 Tage alten" Abrufe aus einem 60-Tage-Fenster fielen, weil zwischen dem Schreiben des
   * Tests und dem Lauf 26 echte Tage lagen. Nur `Date` wird ersetzt, nicht die Zeitgeber:
   * hier laeuft nichts asynchron, und ein angehaltener `setTimeout` haette nur Nebenwirkungen.
   */
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(JETZT);
  verzeichnis = mkdtempSync(join(tmpdir(), "axon-protokoll-"));
  speicher = new Mandantenspeicher(verzeichnis, MIGRATIONEN.mandant);
  vergissAufraeumstand();
});
afterEach(() => {
  speicher.schliesseAlle();
  rmSync(verzeichnis, { recursive: true, force: true });
  vi.useRealTimers();
});

/** Schreibt einen Abruf mit gewähltem Alter. */
function schreibe(
  db: MandantDb,
  id: string,
  vorTagen: number,
  status = 200,
  dauerMs = 10,
  konnektorId = "k1",
) {
  db.insert(abrufe)
    .values({
      id,
      konnektorId,
      zeitpunkt: JETZT - vorTagen * TAG,
      endpunkt: "/model",
      itemId: null,
      status,
      dauerMs,
      grund: null,
    })
    .run();
}

describe("Aufräumlauf", () => {
  it("faltet alles über 30 Tage zu Tageswerten und lässt die jungen Zeilen stehen", () => {
    const db = speicher.hole("m1");

    // Zwei alte Abrufe am selben Tag, einer davon ein Fehler.
    schreibe(db, "alt-1", 40, 200, 12);
    schreibe(db, "alt-2", 40, 503, 30);
    // Einer an einem anderen alten Tag.
    schreibe(db, "alt-3", 41, 200, 7);
    // Zwei junge, die unberührt bleiben müssen.
    schreibe(db, "neu-1", 2, 200, 5);
    schreibe(db, "neu-2", 0, 404, 6);

    const weg = raeumeProtokollAuf(db, JETZT);
    expect(weg).toBe(3);

    const uebrig = db.select().from(abrufe).all();
    expect(uebrig.map((z) => z.id).sort()).toEqual(["neu-1", "neu-2"]);

    const tage = db.select().from(abrufeTage).all().sort((a, b) => a.tag.localeCompare(b.tag));
    expect(tage).toHaveLength(2);

    // Der Tag mit den zwei Abrufen: beide gezählt, ein Fehler, Dauer summiert.
    const zwei = tage.find((t) => t.anzahl === 2);
    expect(zwei?.fehler).toBe(1);
    expect(zwei?.dauerSummeMs).toBe(42);

    const eins = tage.find((t) => t.anzahl === 1);
    expect(eins?.fehler).toBe(0);
    expect(eins?.dauerSummeMs).toBe(7);
  });

  it("rechnet einen zweiten Lauf auf denselben Tag hinzu, statt ihn zu überschreiben", () => {
    const db = speicher.hole("m1");
    schreibe(db, "a", 40, 200, 10);
    raeumeProtokollAuf(db, JETZT);

    // Ein Nachzügler am selben Tag, etwa aus einem Import.
    schreibe(db, "b", 40, 500, 20);
    raeumeProtokollAuf(db, JETZT);

    const tage = db.select().from(abrufeTage).all();
    expect(tage).toHaveLength(1);
    expect(tage[0]?.anzahl).toBe(2);
    expect(tage[0]?.fehler).toBe(1);
    expect(tage[0]?.dauerSummeMs).toBe(30);
  });

  it("hält die Konnektoren auseinander", () => {
    const db = speicher.hole("m1");
    schreibe(db, "a", 40, 200, 10, "k1");
    schreibe(db, "b", 40, 200, 10, "k2");
    raeumeProtokollAuf(db, JETZT);

    const tage = db.select().from(abrufeTage).all();
    expect(tage).toHaveLength(2);
    expect(tage.map((t) => t.konnektorId).sort()).toEqual(["k1", "k2"]);
  });

  it("tut nichts, wenn nichts alt ist, und schreibt dann auch keine Tageszeile", () => {
    const db = speicher.hole("m1");
    schreibe(db, "neu", 1);
    expect(raeumeProtokollAuf(db, JETZT)).toBe(0);
    expect(db.select().from(abrufe).all()).toHaveLength(1);
    expect(db.select().from(abrufeTage).all()).toEqual([]);
  });

  it("lässt genau an der Grenze nichts verschwinden, was noch zählt", () => {
    const db = speicher.hole("m1");
    // Eine Millisekunde jünger als die Grenze: bleibt.
    db.insert(abrufe)
      .values({
        id: "grenze",
        konnektorId: "k1",
        zeitpunkt: JETZT - AUFBEWAHRUNG_TAGE * TAG + 1,
        endpunkt: "/model",
        itemId: null,
        status: 200,
        dauerMs: 1,
        grund: null,
      })
      .run();
    expect(raeumeProtokollAuf(db, JETZT)).toBe(0);
    expect(db.select().from(abrufe).all()).toHaveLength(1);
  });
});

describe("Das Monitoring zählt die gefalteten Tage mit", () => {
  it("zeigt nach dem Aufräumen nicht weniger als vorher", () => {
    const db = speicher.hole("m4");
    // Drei alte Abrufe, einer davon ein Fehler, und zwei junge.
    schreibe(db, "alt-1", 40, 200, 10);
    schreibe(db, "alt-2", 40, 500, 20);
    schreibe(db, "alt-3", 45, 200, 30);
    schreibe(db, "neu-1", 1, 200, 4);
    schreibe(db, "neu-2", 1, 200, 6);

    const ctx = { mandanten: speicher } as unknown as Parameters<typeof holeMonitoring>[0];
    // 60 Tage, damit auch die gefalteten Tage im Fenster liegen.
    const davor = holeMonitoring(ctx, "m4", "k1", 60 * 24);
    expect(davor.gesamt).toBe(5);
    expect(davor.fehler).toBe(1);
    expect(davor.gefaltet).toBe(0);

    raeumeProtokollAuf(db, JETZT);
    const danach = holeMonitoring(ctx, "m4", "k1", 60 * 24);

    /*
     * Die Summe bleibt. Genau das war die Gefahr: `abrufe` ist leerer, und wer nur dort
     * zählt, meldet dem Kunden plötzlich zwei statt fünf Abrufen, ohne dass sich draußen
     * etwas geändert hätte.
     */
    expect(danach.gesamt).toBe(5);
    expect(danach.fehler).toBe(1);
    expect(danach.gefaltet).toBe(3);
    expect(danach.gefalteteDauerMs).toBe(60);
    // Die Liste und die Aufschlüsselung je Endpunkt zeigen nur noch die jungen.
    expect(danach.letzte).toHaveLength(2);
    expect(danach.jeEndpunkt[0]?.anzahl).toBe(2);
  });
});

describe("Der Lauf hängt am Öffnen der Mandantendatei", () => {
  it("räumt beim Zugriff auf, und danach höchstens einmal je Tag", () => {
    // Vorbereiten: Datei anlegen, alte Zeilen hineinschreiben, Handle wegwerfen.
    const vorher = speicher.hole("m2");
    schreibe(vorher, "alt", 40);
    speicher.schliesse("m2");
    vergissAufraeumstand();

    const db = speicher.hole("m2");
    expect(db.select().from(abrufe).all()).toEqual([]);
    expect(db.select().from(abrufeTage).all()).toHaveLength(1);

    /*
     * Gegenprobe zur Sperre: noch eine alte Zeile, ein weiterer Zugriff. Sie muss stehen
     * bleiben, denn heute wurde für diesen Mandanten schon aufgeräumt. Ohne diese Sperre
     * liefe der Lauf bei jedem Seitenaufruf, und `hole` steht im heißen Pfad.
     */
    schreibe(db, "alt-2", 40);
    speicher.hole("m2");
    expect(db.select().from(abrufe).all()).toHaveLength(1);
  });

  it("gibt die Datei auch dann heraus, wenn das Aufräumen scheitert", () => {
    const db = speicher.hole("m3");
    schreibe(db, "alt", 40);
    // Die Tabelle wegnehmen, auf die der Lauf schreibt. Erst danach schliessen.
    db.run(sql`drop table abrufe_tage`);
    speicher.schliesse("m3");
    vergissAufraeumstand();

    const meldungen: string[] = [];
    const zweiter = new Mandantenspeicher(verzeichnis, MIGRATIONEN.mandant, (t) => {
      meldungen.push(t);
    });
    try {
      // Der Zugriff muss durchgehen. Aufräumen ist Hausarbeit, kein Türsteher.
      const wieder = zweiter.hole("m3");
      expect(wieder.select().from(abrufe).all()).toHaveLength(1);
    } finally {
      zweiter.schliesseAlle();
    }
    // Still scheitern darf er aber nicht.
    expect(meldungen.join("\n")).toContain("ließ sich nicht aufräumen");
  });
});
