import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { wendeAn } from "../src/services/aenderungen.js";
import { holeBestand } from "../src/services/bestand.js";
import { baueBaum } from "../src/services/hierarchie.js";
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

/**
 * Die Stelle, an der ein neuer Eintrag landet.
 *
 * Bis zum 24.08.2026 wurde `sortierung` beim Anlegen nie gesetzt und fiel auf die Vorgabe
 * `0`: jeder neue Datenpunkt sprang beim Speichern an den **Anfang**, egal an welcher Fuge
 * das Pluszeichen geklickt wurde. Diese Gruppe misst das Gegenteil.
 */
describe("Reihenfolge", () => {
  const kennungen = () => bestand().eigenschaften.map((e) => e.propertyId);
  const assets = () => bestand().items.map((i) => i.itemId);

  it("setzt einen neuen Datenpunkt an die gewuenschte Stelle", () => {
    const vorher = kennungen();
    expect(vorher.length).toBeGreaterThan(2);

    anwenden([{ art: "eigenschaft-neu", propertyId: "AnZweiterStelle", stelle: 1 }]);

    const nachher = kennungen();
    expect(nachher[1]).toBe("AnZweiterStelle");
    // Der Rest behaelt seine Reihenfolge, es wird nur eingeschoben.
    expect(nachher.filter((k) => k !== "AnZweiterStelle")).toEqual(vorher);
  });

  it("haengt ohne Stelle hinten an, nicht vorn", () => {
    anwenden([{ art: "eigenschaft-neu", propertyId: "OhneStelle" }]);
    expect(kennungen().at(-1)).toBe("OhneStelle");
  });

  it("ordnet zwei Datenpunkte einer Sammeländerung richtig ein", () => {
    const vorher = kennungen();
    anwenden([
      { art: "eigenschaft-neu", propertyId: "Erste", stelle: 0 },
      { art: "eigenschaft-neu", propertyId: "Dritte", stelle: 2 },
    ]);
    const nachher = kennungen();
    expect(nachher[0]).toBe("Erste");
    expect(nachher[2]).toBe("Dritte");
    expect(nachher[1]).toBe(vorher[0]);
  });

  it("zieht eine Stelle jenseits der Liste auf das Ende statt abzubrechen", () => {
    anwenden([{ art: "eigenschaft-neu", propertyId: "WeitDraussen", stelle: 9999 }]);
    expect(kennungen().at(-1)).toBe("WeitDraussen");
  });

  it("setzt auch ein neues Asset an die gewuenschte Stelle", () => {
    const vorher = assets();
    anwenden([{ art: "item-neu", itemId: "NEU-VORNE", stelle: 0 }]);
    const nachher = assets();
    expect(nachher[0]).toBe("NEU-VORNE");
    expect(nachher.filter((k) => k !== "NEU-VORNE")).toEqual(vorher);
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

/**
 * Die Hierarchie.
 *
 * Der heikle Teil ist nicht das Umhängen selbst, sondern was **daneben** mitwandern muss:
 * die Pfade aller anderen Assets, wenn eine Ebene entsteht oder wegfällt, und der Baum aus
 * `GET /product/hierarchies`, der eine Ableitung der Pfade ist und keine eigene Wahrheit.
 */
describe("Hierarchie", () => {
  const pfadVon = (itemId: string) =>
    bestand().items.find((i) => i.itemId === itemId)?.hierarchiePfad ?? [];

  it("hängt genau ein Asset um und lässt die anderen stehen", () => {
    anwenden([
      {
        art: "item-hierarchie",
        itemId: "VNDP77EV202504292",
        hierarchiePfad: ["28 Mechanical engineering"],
      },
    ]);
    expect(pfadVon("VNDP77EV202504292")).toEqual(["28 Mechanical engineering"]);
    // Das andere Asset teilte die erste Stufe und bleibt, wo es war.
    expect(pfadVon(ITEM)[0]).toBe("27 Electric engineering");
  });

  it("weist eine unbekannte itemId zurück, statt still nichts zu tun", () => {
    expect(() =>
      anwenden([{ art: "item-hierarchie", itemId: "GIBTESNICHT", hierarchiePfad: ["x"] }]),
    ).toThrow(/Unknown itemId/);
  });

  it("leitet den Baum nach dem Umhängen neu ab", () => {
    anwenden([
      {
        art: "item-hierarchie",
        itemId: "VNDP77EV202504292",
        hierarchiePfad: ["28 Mechanical engineering"],
      },
    ]);
    const wurzeln = baueBaum(stand.ctx, probe.mandantId, probe.konnektorId);
    const namen = wurzeln.map((w) => w.name).sort();
    /*
     * Der neue Knoten muss da sein. Wäre der Baum nicht neu abgeleitet, stünde er nicht
     * drin, und `/product/hierarchies` widerspräche `/product/{itemId}/hierarchy`, ohne dass
     * irgendetwas fehlschlägt.
     */
    expect(namen).toContain("28 Mechanical engineering");
    expect(namen).toContain("27 Electric engineering");
  });

  it("benennt eine Ebene um, ohne einen Pfad anzufassen", () => {
    anwenden([{ art: "ebene-um", level: 2, name: "Hauptgruppe" }]);
    const b = bestand();
    expect(b.ebenen.find((e) => e.level === 2)?.name).toBe("Hauptgruppe");
    expect(pfadVon(ITEM)).toHaveLength(4);
    expect(pfadVon(ITEM)[1]).toBe("27-05 Accumulator, battery");
  });

  it("schiebt beim Einfügen einer Ebene jeden Pfad mit", () => {
    anwenden([{ art: "ebene-neu", level: 2, name: "Zwischenstufe" }]);

    const b = bestand();
    expect(b.ebenen.map((e) => `${String(e.level)}:${e.name}`)).toEqual([
      "1:Segment",
      "2:Zwischenstufe",
      "3:Main Group",
      "4:Group",
      "5:Class",
    ]);

    /*
     * **Das ist der eigentliche Prüfpunkt.** Ohne das Mitwandern stünde
     * "27-05 Accumulator, battery" danach auf der neuen Ebene 2 und damit unter dem falschen
     * Namen. Der Fehler wäre in der Oberfläche unsichtbar und fiele erst in der DTI auf.
     */
    expect(pfadVon(ITEM)).toEqual([
      "27 Electric engineering",
      "",
      "27-05 Accumulator, battery",
      "27-05-10 Traction battery",
      "27-05-10-01 Electric vehicle battery",
    ]);
    // Der kurze Pfad reicht nicht bis zur Stelle und bleibt unverändert.
    expect(pfadVon("VNDP77EV202504292")).toEqual(["27 Electric engineering"]);
  });

  it("schließt beim Entfernen einer Ebene die Lücke in jedem Pfad", () => {
    anwenden([{ art: "ebene-weg", level: 2 }]);

    const b = bestand();
    expect(b.ebenen.map((e) => `${String(e.level)}:${e.name}`)).toEqual([
      "1:Segment",
      "2:Group",
      "3:Class",
    ]);
    expect(pfadVon(ITEM)).toEqual([
      "27 Electric engineering",
      "27-05-10 Traction battery",
      "27-05-10-01 Electric vehicle battery",
    ]);
  });

  it("lässt die letzte Ebene nicht entfernen", () => {
    anwenden([{ art: "ebene-weg", level: 4 }]);
    anwenden([{ art: "ebene-weg", level: 3 }]);
    anwenden([{ art: "ebene-weg", level: 2 }]);
    /*
     * Ohne eine einzige Ebene wäre der Bestand nicht mehr in ein Excel-Blatt zu schreiben:
     * dessen Format verlangt den Hierarchieblock, und ein leerer Block ist dort kein
     * zulässiger Zustand.
     */
    expect(() => anwenden([{ art: "ebene-weg", level: 1 }])).toThrow(/last hierarchy level/);
  });

  it("lässt keine Lücke in den Ebenen entstehen", () => {
    expect(() => anwenden([{ art: "ebene-neu", level: 9, name: "Zu tief" }])).toThrow(/gap/);
  });

  it("weist Steuerzeichen in einem Knotennamen zurück", () => {
    expect(() =>
      anwenden([
        { art: "item-hierarchie", itemId: ITEM, hierarchiePfad: ["gut", "b\u0000se"] },
      ]),
    ).toThrow(/XML cannot carry/);
  });

  it("nimmt die ganze Liste zurück, wenn eine spätere Änderung scheitert", () => {
    expect(() =>
      anwenden([
        { art: "ebene-um", level: 1, name: "Bereich" },
        { art: "item-hierarchie", itemId: "GIBTESNICHT", hierarchiePfad: ["x"] },
      ]),
    ).toThrow();
    // Die erste Änderung darf nicht stehen geblieben sein.
    expect(bestand().ebenen.find((e) => e.level === 1)?.name).toBe("Segment");
  });
});
