import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mandanten } from "../src/db/schema.steuer.js";
import { nimmDatei } from "../src/services/dateien.js";
import { pruefeDaten } from "../src/services/hinweise.js";
import { legeKonnektorAn } from "../src/services/konnektoren.js";
import { setzeEinstellungen } from "../src/services/konnektorEinstellungen.js";
import { saeAus } from "../src/services/aussaat.js";
import { baueEinen, type Pruefstand } from "./helpers/app.js";

let stand: Pruefstand;
let m: string;

beforeEach(async () => {
  stand = await baueEinen();
  await stand.anmelden();
  m = stand.ctx.steuer.select({ id: mandanten.id }).from(mandanten).all()[0]?.id as string;
});
afterEach(async () => {
  await stand.close();
});

describe("Hinweise zur Datenqualitaet", () => {
  it("findet leere Assets, Dokumentluecken und mehrsprachige Werte ohne Sprache", async () => {
    const k = legeKonnektorAn(stand.ctx, m, "Hinweise");
    const datei = await nimmDatei(stand.ctx, m, k.id, "a.pdf", Buffer.alloc(10, 1));
    setzeEinstellungen(stand.ctx, m, k.id, { sprachen: ["de"] });
    saeAus(stand.ctx, m, k.id, k.schluessel, {
      eigenschaften: [
        { propertyId: "Name", mlp: true },
        { propertyId: "Datenblatt", typ: "document" },
        { propertyId: "Zeichnung", typ: "document" },
      ],
      items: [{ itemId: "A" }, { itemId: "B" }, { itemId: "LEER" }],
      werte: [
        { itemId: "A", propertyId: "Name", sprache: "de", wert: "Pumpe" },
        { itemId: "B", propertyId: "Name", sprache: "", wert: "Pumpe" },
        { itemId: "A", propertyId: "Datenblatt", dateiId: datei.id },
      ],
    });

    const { hinweise, anzahl } = pruefeDaten(stand.ctx, m, k.id);
    expect(hinweise).toEqual(
      expect.arrayContaining([
        { art: "asset-ohne-werte", itemId: "LEER", propertyId: null },
        { art: "dokument-fehlt", itemId: "B", propertyId: "Datenblatt" },
        { art: "dokument-fehlt", itemId: "LEER", propertyId: "Datenblatt" },
        { art: "ohne-sprache", itemId: "B", propertyId: "Name" },
      ]),
    );
    // "Zeichnung" ist bei keinem Asset belegt: eine unbenutzte Spalte, keine Luecke.
    expect(hinweise.some((h) => h.propertyId === "Zeichnung")).toBe(false);
    expect(anzahl).toEqual({ "asset-ohne-werte": 1, "dokument-fehlt": 2, "ohne-sprache": 1 });
  });

  it("meldet einen Wert ohne Sprache nicht, solange keine Sprache festgelegt ist", () => {
    const k = legeKonnektorAn(stand.ctx, m, "Ohne Sprachen");
    saeAus(stand.ctx, m, k.id, k.schluessel, {
      eigenschaften: [{ propertyId: "Name", mlp: true }],
      items: [{ itemId: "A" }],
      werte: [{ itemId: "A", propertyId: "Name", sprache: "", wert: "Pumpe" }],
    });
    expect(pruefeDaten(stand.ctx, m, k.id).anzahl["ohne-sprache"]).toBe(0);
  });
});
