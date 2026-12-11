import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { wendeAn } from "../src/services/aenderungen.js";
import { holeBestand, holeDateien } from "../src/services/bestand.js";
import { lisDateiInhalt, nimmDatei } from "../src/services/dateien.js";
import { holeEinstellungen, setzeEinstellungen } from "../src/services/konnektorEinstellungen.js";
import { baueP, lisP } from "../src/services/paket.js";
import { baueEinen, type Pruefstand } from "./helpers/app.js";
import { ITEM, legeProbeAn, type Probe } from "./helpers/konnektor.js";

/**
 * Der Gesamtexport in den Einstellungen ist seit dem 11.12.2026 der einzige Weg, einen
 * Konnektor als Ganzes zu sichern. Geprüft wird deshalb nicht, ob das Paket etwas enthält,
 * sondern ob nach Export und Einlesen **derselbe** Konnektor dasteht: Bestand in seiner
 * Reihenfolge, jede Datei Byte für Byte, die Einstellungen.
 *
 * Bewusst nicht im Paket: Schlüssel und Basis-Adresse (ein eingelesener Konnektor ist ein
 * neuer Zugang) und das Monitoring (Abrufe sind keine Daten des Konnektors).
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

/** Der Bestand, mit Dateinamen statt Dateikennungen: die Kennungen entstehen neu. */
function abbild(konnektorId: string) {
  const b = holeBestand(stand.ctx, probe.mandantId, konnektorId);
  const name = new Map(holeDateien(stand.ctx, probe.mandantId, konnektorId).map((d) => [d.id, d.name]));
  return {
    sprachen: b.sprachen,
    ebenen: b.ebenen,
    eigenschaften: b.eigenschaften,
    items: b.items,
    werte: b.werte.map(({ dateiId, ...rest }) => ({
      ...rest,
      datei: dateiId == null ? null : (name.get(dateiId) ?? "?"),
    })),
  };
}

async function dateienMitInhalt(konnektorId: string) {
  const liste = holeDateien(stand.ctx, probe.mandantId, konnektorId);
  const raus = [];
  for (const d of liste) {
    const { daten } = await lisDateiInhalt(stand.ctx, probe.mandantId, konnektorId, d.id);
    raus.push({
      name: d.name,
      mimeType: d.mimeType,
      groesse: d.groesse,
      zuordnungen: d.zuordnungen,
      inhalt: Buffer.from(daten).toString("base64"),
    });
  }
  return raus.sort((a, b) => a.name.localeCompare(b.name));
}

describe("Gesamtexport", () => {
  it("stellt nach Export und Einlesen denselben Konnektor her", async () => {
    // Alles, was ein Nutzer anfassen kann, einmal von der Vorgabe weg.
    wendeAn(stand.ctx, probe.mandantId, probe.konnektorId, probe.schluessel, [
      { art: "item-verschieben", itemId: "VNDP77EV202504292", stelle: 0 },
      { art: "eigenschaft-verschieben", propertyId: "OhneWert", stelle: 0 },
      {
        art: "eigenschaft-aendern",
        propertyId: "SerialNumber",
        beschreibung: "Seriennummer laut Typschild",
        semanticIds: ["0173-1#02-AAM556#002", "https://admin-shell.io/idta/x"],
        filter: { region: ["EU", "US"], serie: ["A"] },
      },
      { art: "wert", itemId: ITEM, propertyId: "Webaddress", wert: "https://example.com/p", weg: "referenz" },
    ]);
    setzeEinstellungen(stand.ctx, probe.mandantId, probe.konnektorId, {
      ...holeEinstellungen(stand.ctx, probe.mandantId, probe.konnektorId),
      sprachen: ["de", "en", "fr"],
    });
    // Eine Datei, die an keinem Wert hängt: hochgeladen ist hochgeladen.
    await nimmDatei(stand.ctx, probe.mandantId, probe.konnektorId, "lose.txt", Buffer.from("noch nicht zugeordnet"));

    const paket = await baueP(stand.ctx, probe.mandantId, probe.konnektorId);
    const bericht = await lisP(stand.ctx, probe.mandantId, paket.daten, { art: "neu" });

    expect(bericht.warnungen).toEqual([]);
    expect(abbild(bericht.konnektorId)).toEqual(abbild(probe.konnektorId));
    expect(await dateienMitInhalt(bericht.konnektorId)).toEqual(
      await dateienMitInhalt(probe.konnektorId),
    );
    expect(holeEinstellungen(stand.ctx, probe.mandantId, bericht.konnektorId)).toEqual(
      holeEinstellungen(stand.ctx, probe.mandantId, probe.konnektorId),
    );
  });
});
