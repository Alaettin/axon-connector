import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { wendeAn } from "../src/services/aenderungen.js";
import { holeBestand } from "../src/services/bestand.js";
import { baueEinen, type Pruefstand } from "./helpers/app.js";
import { ITEM, legeProbeAn, type Probe } from "./helpers/konnektor.js";

/**
 * Die Sammeländerung.
 *
 * **Entweder geht die ganze Liste durch oder keine Änderung.** Die Oberfläche sammelt, was
 * der Nutzer ändert, und schickt beim Speichern alles auf einmal; bricht der zwanzigste
 * Eintrag ab, darf sie nicht raten müssen, welche neunzehn schon stehen.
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

const bestand = () => holeBestand(stand.ctx, probe.mandantId, probe.konnektorId);
const anwenden = (liste: Parameters<typeof wendeAn>[4]) =>
  wendeAn(stand.ctx, probe.mandantId, probe.konnektorId, probe.schluessel, liste);

describe("Werte", () => {
  it("setzt einen Wert und ändert ihn wieder", () => {
    anwenden([
      {
        art: "wert",
        itemId: ITEM,
        propertyId: "ManufacturerName",
        sprache: "de",
        wert: "Anders GmbH",
      },
    ]);
    const w = bestand().werte.find(
      (x) => x.propertyId === "ManufacturerName" && x.sprache === "de",
    );
    expect(w?.wert).toBe("Anders GmbH");
  });

  it("entfernt die Zeile, wenn Wert und Datei leer sind", () => {
    anwenden([
      { art: "wert", itemId: ITEM, propertyId: "ManufacturerName", sprache: "de", wert: "" },
    ]);
    /*
     * Kein leerer Wert, sondern keine Zeile. Sonst ließe sich "gelöscht" nicht von "leer"
     * unterscheiden, und die öffentliche API führte eine propertyId mit leerem Inhalt,
     * statt sie auszulassen.
     */
    const w = bestand().werte.filter(
      (x) => x.propertyId === "ManufacturerName" && x.sprache === "de",
    );
    expect(w).toEqual([]);
  });

  it("legt kein Item stillschweigend an", () => {
    expect(() =>
      anwenden([{ art: "wert", itemId: "gibtsnicht", propertyId: "SerialNumber", wert: "x" }]),
    ).toThrow(/unknown itemId/);
  });

  it("weist ein Bild auf dem Ticketweg auch hier zurueck", () => {
    expect(() =>
      anwenden([
        {
          art: "wert",
          itemId: ITEM,
          propertyId: "Image",
          weg: "ticket",
          dateiId: probe.dateien.bild,
        },
      ]),
    ).toThrow(/Images must not use the ticket path/);
  });
});

describe("Eigenschaften", () => {
  it("legt eine an, ändert sie und entfernt sie wieder", () => {
    anwenden([{ art: "eigenschaft-neu", propertyId: "NeuesFeld", typ: "property" }]);
    expect(bestand().eigenschaften.some((e) => e.propertyId === "NeuesFeld")).toBe(true);

    anwenden([
      {
        art: "eigenschaft-aendern",
        propertyId: "NeuesFeld",
        name: "Ein Name",
        filter: { unit: ["kg"] },
        semanticIds: ["0173-1#02-AAO677#002"],
      },
    ]);
    const e = bestand().eigenschaften.find((x) => x.propertyId === "NeuesFeld");
    expect(e?.name).toBe("Ein Name");
    expect(e?.filter).toEqual({ unit: ["kg"] });

    anwenden([{ art: "eigenschaft-weg", propertyId: "NeuesFeld" }]);
    expect(bestand().eigenschaften.some((x) => x.propertyId === "NeuesFeld")).toBe(false);
  });

  it("nimmt beim Umbenennen die Werte mit und warnt vor der Folge", () => {
    const bericht = anwenden([
      { art: "eigenschaft-um", vorher: "ManufacturerName", nachher: "HerstellerName" },
    ]);

    const b = bestand();
    expect(b.eigenschaften.some((e) => e.propertyId === "HerstellerName")).toBe(true);
    // Ohne das Mitziehen zeigten die alten Werte auf eine Eigenschaft, die es nicht gibt.
    expect(b.werte.filter((w) => w.propertyId === "HerstellerName")).toHaveLength(2);
    expect(b.werte.filter((w) => w.propertyId === "ManufacturerName")).toHaveLength(0);

    /*
     * Es gibt keinen Änderungsverlauf. Die Warnung ist die einzige Stelle, an der jemand
     * erfährt, dass auf der DTI-Seite gleich still ein Feld verschwindet.
     */
    expect(bericht.warnungen.join(" ")).toContain("DTI");
  });

  it("laesst eine Kennung nicht auf eine schon belegte umbenennen", () => {
    expect(() =>
      anwenden([{ art: "eigenschaft-um", vorher: "SerialNumber", nachher: "ManufacturerName" }]),
    ).toThrow(/already exists/);
  });
});

describe("Alles oder nichts", () => {
  it("laesst nach einem ungueltigen Eintrag KEINE der Aenderungen stehen", () => {
    const vorher = bestand();

    expect(() =>
      anwenden([
        { art: "eigenschaft-neu", propertyId: "GehtDurch", typ: "property" },
        { art: "wert", itemId: ITEM, propertyId: "SerialNumber", wert: "geaendert" },
        // Der Stolperstein, an dritter Stelle: alles davor muss zurückgerollt werden.
        { art: "wert", itemId: "gibtsnicht", propertyId: "SerialNumber", wert: "x" },
      ]),
    ).toThrow(/unknown itemId/);

    const nachher = bestand();
    expect(nachher.eigenschaften.some((e) => e.propertyId === "GehtDurch")).toBe(false);
    expect(nachher.werte.find((w) => w.propertyId === "SerialNumber")?.wert).toBe(
      vorher.werte.find((w) => w.propertyId === "SerialNumber")?.wert,
    );
  });

  it("weist eine unbekannte Aenderungsart zurueck, statt sie zu ueberspringen", () => {
    expect(() =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      anwenden([{ art: "irgendwas" } as any]),
    ).toThrow(/Unknown change type/);
  });
});

describe("Items", () => {
  it("legt eines an, benennt es um und nimmt die Werte mit", () => {
    anwenden([{ art: "item-neu", itemId: "NEU001", hierarchiePfad: ["Segment A"] }]);
    anwenden([{ art: "wert", itemId: "NEU001", propertyId: "SerialNumber", wert: "SN-neu" }]);
    anwenden([{ art: "item-um", vorher: "NEU001", nachher: "NEU002" }]);

    const b = bestand();
    expect(b.items.some((i) => i.itemId === "NEU002")).toBe(true);
    expect(b.werte.some((w) => w.itemId === "NEU002" && w.wert === "SN-neu")).toBe(true);
  });

  it("warnt bei einer itemId ueber 50 Zeichen, ohne zu blockieren", () => {
    const bericht = anwenden([{ art: "item-neu", itemId: "A".repeat(60) }]);
    expect(bericht.warnungen.join(" ")).toContain("50");
  });

  it("entfernt ein Item samt seiner Werte", () => {
    anwenden([{ art: "item-weg", itemId: ITEM }]);
    const b = bestand();
    expect(b.items.some((i) => i.itemId === ITEM)).toBe(false);
    expect(b.werte.filter((w) => w.itemId === ITEM)).toEqual([]);
  });
});
