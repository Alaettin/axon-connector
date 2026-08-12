import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Mandantenspeicher } from "../src/db/mandanten.js";
import { inhalte } from "../src/db/schema.mandant.js";
import { MIGRATIONEN } from "./helpers/app.js";

let verzeichnis: string;
let speicher: Mandantenspeicher;

beforeEach(() => {
  verzeichnis = mkdtempSync(join(tmpdir(), "axon-mandanten-"));
  speicher = new Mandantenspeicher(verzeichnis, MIGRATIONEN.mandant);
});
afterEach(() => {
  speicher.schliesseAlle();
  rmSync(verzeichnis, { recursive: true, force: true });
});

describe("Mandantenspeicher", () => {
  it("legt die Datei beim Oeffnen an und migriert sie dabei", () => {
    const db = speicher.hole("mandant-eins");
    expect(existsSync(join(verzeichnis, "mandant-eins.db"))).toBe(true);
    // Migriert heisst: die Tabellen sind da. Eine leere Abfrage beweist es.
    expect(db.select().from(inhalte).all()).toEqual([]);
  });

  it("gibt beim zweiten Aufruf dasselbe Handle zurueck", () => {
    expect(speicher.hole("m")).toBe(speicher.hole("m"));
    expect(speicher.anzahlOffen).toBe(1);
  });

  it("haelt hoechstens 50 Dateien offen und schliesst die aelteste", () => {
    for (let i = 0; i < 55; i += 1) speicher.hole(`m${String(i)}`);
    expect(speicher.anzahlOffen).toBeLessThanOrEqual(50);
    // Alle 55 Dateien liegen trotzdem da, geschlossen ist nicht geloescht.
    expect(readdirSync(verzeichnis).filter((n) => n.endsWith(".db"))).toHaveLength(55);
  });

  it("schiebt ein benutztes Handle ans Ende, es faellt also nicht als erstes heraus", () => {
    for (let i = 0; i < 50; i += 1) speicher.hole(`m${String(i)}`);
    const erstes = speicher.hole("m0");
    // Ein weiterer Zugriff verdraengt jetzt m1, nicht m0.
    speicher.hole("neu");
    expect(speicher.hole("m0")).toBe(erstes);
  });

  it("entfernt die Datei samt ihrer WAL-Begleiter", () => {
    speicher.hole("weg");
    speicher.entferne("weg");
    expect(readdirSync(verzeichnis).filter((n) => n.startsWith("weg"))).toHaveLength(0);
  });

  it("weist eine Kennung zurueck, die als Pfad ausbrechen wuerde", () => {
    expect(() => speicher.hole("../ausbruch")).toThrow(/Unzulaessige Mandantenkennung/);
  });
});
