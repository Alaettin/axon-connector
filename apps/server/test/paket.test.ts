import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { holeBestand, holeDateien } from "../src/services/bestand.js";
import { baueP, lisP } from "../src/services/paket.js";
import { holeEinstellungen, setzeEinstellungen } from "../src/services/konnektorEinstellungen.js";
import { listeKonnektoren } from "../src/services/konnektoren.js";
import { baueEinen, type Pruefstand } from "./helpers/app.js";
import { ITEM, legeProbeAn, type Probe } from "./helpers/konnektor.js";

/**
 * Export und Import als eine ZIP-Datei.
 *
 * Es gibt keine automatische Sicherung, das ist der Ersatz. Was er tragen muss, ist mehr als
 * eine Sicherung: Umzug zwischen Instanzen, Weitergabe an einen Kunden, Vorlagen und das
 * Nachstellen eines Fehlers.
 */

let stand: Pruefstand;
let probe: Probe;

beforeEach(async () => {
  stand = await baueEinen();
  await stand.anmelden();
  probe = await legeProbeAn(stand);
});
afterEach(async () => {
  await stand.close();
});

describe("Rundlauf", () => {
  it("liest zurueck, was es geschrieben hat, samt Dateien und Einstellungen", async () => {
    setzeEinstellungen(stand.ctx, probe.mandantId, probe.konnektorId, {
      propertyTypeFormat: "zeichenkette",
      idsBereitstellen: false,
    });
    const vorher = holeBestand(stand.ctx, probe.mandantId, probe.konnektorId);
    const dateienVorher = holeDateien(stand.ctx, probe.mandantId, probe.konnektorId);

    const paket = await baueP(stand.ctx, probe.mandantId, probe.konnektorId);
    expect(paket.dateiname).toMatch(/^vn-produktdaten-01-\d{4}-\d{2}-\d{2}\.zip$/);

    const bericht = await lisP(stand.ctx, probe.mandantId, paket.daten, { art: "neu" });
    const nachher = holeBestand(stand.ctx, probe.mandantId, bericht.konnektorId);

    expect(nachher.eigenschaften.map((e) => e.propertyId)).toEqual(
      vorher.eigenschaften.map((e) => e.propertyId),
    );
    expect(nachher.items.map((i) => i.itemId)).toEqual(vorher.items.map((i) => i.itemId));
    expect(nachher.werte.length).toBe(vorher.werte.length);
    expect(nachher.ebenen).toEqual(vorher.ebenen);

    // Die Dateien sind mitgekommen, mit denselben Namen und Groessen.
    const dateienNachher = holeDateien(stand.ctx, probe.mandantId, bericht.konnektorId);
    expect(dateienNachher.map((d) => d.name).sort()).toEqual(
      dateienVorher.map((d) => d.name).sort(),
    );
    expect(dateienNachher.map((d) => d.groesse).sort()).toEqual(
      dateienVorher.map((d) => d.groesse).sort(),
    );

    // Und die Einstellungen, sonst antwortet der Konnektor nach dem Umzug anders.
    const e = holeEinstellungen(stand.ctx, probe.mandantId, bericht.konnektorId);
    expect(e.propertyTypeFormat).toBe("zeichenkette");
    expect(e.idsBereitstellen).toBe(false);
  });

  it("haengt Dokumentwerte wieder an die richtige Datei", async () => {
    const paket = await baueP(stand.ctx, probe.mandantId, probe.konnektorId);
    const bericht = await lisP(stand.ctx, probe.mandantId, paket.daten, { art: "neu" });
    const nachher = holeBestand(stand.ctx, probe.mandantId, bericht.konnektorId);

    /*
     * Die Dateikennungen entstehen beim Einlesen **neu**. Ohne die Umschreibung zeigten die
     * Werte auf Kennungen aus der Quellinstanz, die es hier nicht gibt.
     */
    const bild = nachher.werte.find((w) => w.propertyId === "Image");
    expect(bild?.dateiId).not.toBeNull();
    expect(bild?.dateiName).toBe("vorschau.png");
    expect(bild?.mimeType).toBe("image/png");
  });

  it("weicht dem belegten Namen aus, statt zu scheitern", async () => {
    const paket = await baueP(stand.ctx, probe.mandantId, probe.konnektorId);
    const erst = await lisP(stand.ctx, probe.mandantId, paket.daten, { art: "neu" });
    const zweit = await lisP(stand.ctx, probe.mandantId, paket.daten, { art: "neu" });

    const namen = listeKonnektoren(stand.ctx, probe.mandantId).map((k) => k.name);
    expect(namen).toContain("vn-produktdaten-01");
    expect(namen).toContain("vn-produktdaten-01-2");
    const anzeige = listeKonnektoren(stand.ctx, probe.mandantId).map((k) => k.anzeigename);
    expect(anzeige).toContain("vn-produktdaten-01 (2)");
    expect(erst.konnektorId).not.toBe(zweit.konnektorId);
  });

  it("ueberschreibt einen bestehenden Konnektor, wenn es verlangt wird", async () => {
    const paket = await baueP(stand.ctx, probe.mandantId, probe.konnektorId);
    const zweiter = await legeProbeAn(stand, "zweiter");

    // Der zweite hat eigene Daten, die durch den Import verschwinden sollen.
    await lisP(stand.ctx, probe.mandantId, paket.daten, {
      art: "ueber",
      konnektorId: zweiter.konnektorId,
    });
    const nachher = holeBestand(stand.ctx, probe.mandantId, zweiter.konnektorId);
    expect(nachher.items.map((i) => i.itemId)).toContain(ITEM);
  });
});

describe("Kaputte Pakete", () => {
  it("weist eine Datei zurueck, die kein ZIP ist", async () => {
    await expect(
      lisP(stand.ctx, probe.mandantId, Buffer.from("kein zip, nur text"), { art: "neu" }),
    ).rejects.toThrow(/not a readable ZIP/);
  });

  it("weist ein ZIP ohne Manifest zurueck", async () => {
    const { zipSync } = await import("fflate");
    const leer = Buffer.from(zipSync({ "irgendwas.txt": Buffer.from("hallo") }));
    await expect(lisP(stand.ctx, probe.mandantId, leer, { art: "neu" })).rejects.toThrow(
      /must contain/,
    );
  });

  it("weist ein Paket aus einer neueren Fassung zurueck, statt es halb einzulesen", async () => {
    const { unzipSync, zipSync } = await import("fflate");
    const paket = await baueP(stand.ctx, probe.mandantId, probe.konnektorId);
    const teile = unzipSync(new Uint8Array(paket.daten));
    const manifest = JSON.parse(Buffer.from(teile["manifest.json"] as Uint8Array).toString()) as {
      fassung: number;
    };
    manifest.fassung = 99;
    teile["manifest.json"] = Buffer.from(JSON.stringify(manifest));

    await expect(
      lisP(stand.ctx, probe.mandantId, Buffer.from(zipSync(teile)), { art: "neu" }),
    ).rejects.toThrow(/newer version/);
  });
});
