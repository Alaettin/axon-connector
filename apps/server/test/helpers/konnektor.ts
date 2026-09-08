import { mandanten } from "../../src/db/schema.steuer.js";
import { nimmDatei } from "../../src/services/dateien.js";
import { legeKonnektorAn } from "../../src/services/konnektoren.js";
import { saeAus, type Aussaat } from "../../src/services/aussaat.js";
import { vergissAlles } from "../../src/konnektorapi/aufloesung.js";
import type { Pruefstand } from "./app.js";

/**
 * Ein Konnektor mit plausiblen Industriedaten, wie ihn die Vertragstests brauchen.
 *
 * Die Daten sind an den Entwuerfen aus Claude Design entlanggebaut (Batteriepass nach
 * EU 2023/1542): ein zweisprachiger Herstellername, eine sprachunabhaengige Seriennummer,
 * ein Bild, ein Datenblatt und eine CAD-Zeichnung. Damit sind alle drei Abholwege und der
 * Sprachrueckfall in einem Bestand abgedeckt.
 */

export interface Probe {
  konnektorId: string;
  mandantId: string;
  schluessel: string;
  /** Die Wurzel der oeffentlichen API, ohne abschliessenden Schraegstrich. */
  wurzel: string;
  dateien: { bild: string; datenblatt: string; zeichnung: string };
}

export const ITEM = "VNDP77EV202504291";

export async function legeProbeAn(stand: Pruefstand, name = "vn-produktdaten-01"): Promise<Probe> {
  vergissAlles();
  const mandantId = stand.ctx.steuer.select({ id: mandanten.id }).from(mandanten).all()[0]
    ?.id as string;
  const k = legeKonnektorAn(stand.ctx, mandantId, name);

  // Ein echtes PNG (der Kopf reicht), ein grosses Datenblatt, eine CAD-Zeichnung.
  const bild = await nimmDatei(
    stand.ctx,
    mandantId,
    k.id,
    "vorschau.png",
    Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"),
  );
  const datenblatt = await nimmDatei(
    stand.ctx,
    mandantId,
    k.id,
    "VN-DP77-Datenblatt (DE).pdf",
    Buffer.alloc(120_000, 7),
  );
  const zeichnung = await nimmDatei(
    stand.ctx,
    mandantId,
    k.id,
    "gehaeuse.dwg",
    Buffer.alloc(80_000, 3),
  );

  const aussaat: Aussaat = {
    ebenen: [
      { level: 1, name: "Segment" },
      { level: 2, name: "Main Group" },
      { level: 3, name: "Group" },
      { level: 4, name: "Class" },
    ],
    knoten: [
      { level: 1, name: "27 Electric engineering", eltern: null },
      { level: 2, name: "27-05 Accumulator, battery", eltern: "27 Electric engineering" },
      { level: 3, name: "27-05-10 Traction battery", eltern: "27-05 Accumulator, battery" },
      { level: 4, name: "27-05-10-01 Electric vehicle battery", eltern: "27-05-10 Traction battery" },
    ],
    eigenschaften: [
      { propertyId: "ManufacturerName", name: "Hersteller", typ: "property", mlp: true },
      { propertyId: "SerialNumber", name: "Seriennummer", typ: "property", mlp: false },
      {
        propertyId: "NominalVoltage",
        name: "Nennspannung",
        beschreibung: "Nennspannung des Batteriepacks in Volt",
        typ: "property",
        mlp: false,
        filter: { unit: ["V"] },
        semanticIds: ["0173-1#02-AAO677#002"],
      },
      { propertyId: "Image", name: "Produktbild", typ: "document", mlp: false },
      { propertyId: "Doc1DigitalFile", name: "Datenblatt", typ: "document", mlp: true },
      { propertyId: "Step", name: "CAD-Zeichnung", typ: "document", mlp: false },
      // Ohne ausdruecklichen Abholweg, genau wie der Excel-Import ihn anlegt. Das ist der
      // haeufige Fall, und lange war er der einzige ungeprueft.
      { propertyId: "Doc2Handbuch", name: "Handbuch", typ: "document", mlp: false },
      { propertyId: "Webaddress", name: "Website", typ: "document", mlp: false },
      // Eine Eigenschaft ohne einen einzigen Wert. Ein zulaessiger Zwischenstand, und die
      // Antwort muss sie schlicht auslassen.
      { propertyId: "OhneWert", name: "Niemals gefuellt", typ: "property", mlp: false },
    ],
    items: [
      {
        itemId: ITEM,
        hierarchiePfad: [
          "27 Electric engineering",
          "27-05 Accumulator, battery",
          "27-05-10 Traction battery",
          "27-05-10-01 Electric vehicle battery",
        ],
      },
      { itemId: "VNDP77EV202504292", hierarchiePfad: ["27 Electric engineering"] },
    ],
    werte: [
      { itemId: ITEM, propertyId: "ManufacturerName", sprache: "de", wert: "Neoception GmbH" },
      { itemId: ITEM, propertyId: "ManufacturerName", sprache: "en", wert: "Neoception Inc." },
      // Kein `fr`: genau daran wird der Sprachrueckfall gemessen.
      { itemId: ITEM, propertyId: "SerialNumber", wert: "SN-2025-04291" },
      { itemId: ITEM, propertyId: "NominalVoltage", wert: "400" },
      { itemId: ITEM, propertyId: "Image", weg: "wert", dateiId: "" },
      { itemId: ITEM, propertyId: "Doc1DigitalFile", sprache: "de", weg: "ticket", dateiId: "" },
      { itemId: ITEM, propertyId: "Step", weg: "ticket", dateiId: "" },
      // Kein `weg`: der Server leitet ihn ab. Ein PDF ist kein Bild, also das Ticket.
      { itemId: ITEM, propertyId: "Doc2Handbuch", dateiId: "" },
      {
        itemId: ITEM,
        propertyId: "Webaddress",
        weg: "referenz",
        wert: "https://neoception.invalid/produkte/vn-dp77",
      },
    ],
  };

  // Die Dateikennungen stehen erst nach dem Hochladen fest.
  const nachId: Record<string, string> = {
    Image: bild.id,
    Doc1DigitalFile: datenblatt.id,
    Step: zeichnung.id,
    Doc2Handbuch: datenblatt.id,
  };
  for (const w of aussaat.werte ?? []) {
    if (w.dateiId === "") w.dateiId = nachId[w.propertyId];
  }

  saeAus(stand.ctx, mandantId, k.id, k.schluessel, aussaat);

  return {
    konnektorId: k.id,
    mandantId,
    schluessel: k.schluessel,
    wurzel: `/c/${k.schluessel}/${name}`,
    dateien: { bild: bild.id, datenblatt: datenblatt.id, zeichnung: zeichnung.id },
  };
}
