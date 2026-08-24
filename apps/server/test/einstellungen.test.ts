import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { leseEinstellungen, VORGABEN } from "../src/services/einstellungen.js";
import { holeBestand } from "../src/services/bestand.js";
import { setzeEinstellungen } from "../src/services/konnektorEinstellungen.js";
import { baueEinen, type Pruefstand } from "./helpers/app.js";
import { legeProbeAn, type Probe } from "./helpers/konnektor.js";

/**
 * Die gepflegten Sprachen.
 *
 * Bis zum 24.08.2026 kannte die Anwendung nur die Sprachen, die schon in Werten vorkamen.
 * Eine Liste, die aus den Daten entsteht, kann den **ersten** Datensatz nicht erzeugen: eine
 * MultiLanguageProperty in einem frischen Konnektor hatte keine Sprachspalte und war deshalb
 * nie zu befuellen. Diese Datei misst beides, die Auslegung der Liste und ihre Wirkung im
 * Bestand.
 */

describe("Sprachliste auslegen", () => {
  it("ist ohne Eintrag leer, nicht mit de und en vorbelegt", () => {
    expect(leseEinstellungen("{}").sprachen).toEqual([]);
    expect(VORGABEN.sprachen).toEqual([]);
  });

  it("entdoppelt und sortiert", () => {
    expect(leseEinstellungen(JSON.stringify({ sprachen: ["en", "de", "en"] })).sprachen).toEqual([
      "de",
      "en",
    ]);
  });

  it("wirft einzelnen Unfug heraus, nicht die ganze Liste", () => {
    const gelesen = leseEinstellungen(
      JSON.stringify({ sprachen: ["de", "deutsch", 7, "", "fr-CA", null] }),
    );
    expect(gelesen.sprachen).toEqual(["de", "fr-CA"]);
  });

  it("nimmt eine Liste, die gar keine ist, als leer", () => {
    expect(leseEinstellungen(JSON.stringify({ sprachen: "de" })).sprachen).toEqual([]);
  });
});

describe("Sprachen im Bestand", () => {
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

  const bestand = () => holeBestand(stand.ctx, probe.mandantId, probe.konnektorId);

  it("zeigt eine gepflegte Sprache, bevor ein einziger Wert darin steht", () => {
    expect(bestand().sprachen).not.toContain("fr");

    setzeEinstellungen(stand.ctx, probe.mandantId, probe.konnektorId, { sprachen: ["fr"] });

    // Genau das war unmoeglich: die Spalte muss vor dem ersten Wert dasein.
    expect(bestand().sprachen).toContain("fr");
  });

  it("behaelt eine abgeleitete Sprache, auch wenn sie nicht gepflegt ist", () => {
    const vorher = bestand().sprachen;
    expect(vorher).toContain("de");

    setzeEinstellungen(stand.ctx, probe.mandantId, probe.konnektorId, { sprachen: ["fr"] });

    /*
     * Eine Sprache aus der gepflegten Liste zu nehmen loescht keine Werte. Waere sie danach
     * nicht mehr sichtbar, verschwaende die Oberflaeche Daten, die weiterhin ausgeliefert
     * werden.
     */
    expect(bestand().sprachen).toContain("de");
  });

  it("fuehrt eine Sprache nicht doppelt, wenn sie abgeleitet und gepflegt ist", () => {
    setzeEinstellungen(stand.ctx, probe.mandantId, probe.konnektorId, { sprachen: ["de"] });
    expect(bestand().sprachen.filter((s) => s === "de")).toHaveLength(1);
  });
});
