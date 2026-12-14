import type { Kontext } from "../kontext.js";
import { saeAus, type Aussaat } from "./aussaat.js";
import { ergaenzeSprachen } from "./konnektorEinstellungen.js";
import { legeKonnektorAn, listeKonnektoren, type Konnektor } from "./konnektoren.js";

/**
 * Ein kleiner, vollstaendig erfundener Bestand zum Ausprobieren: drei Antriebe in einer
 * zweistufigen Hierarchie, mehrsprachige und sprachunabhaengige Eigenschaften.
 */
const BEISPIEL: Aussaat = {
  ebenen: [
    { level: 1, name: "Group" },
    { level: 2, name: "Class" },
  ],
  knoten: [
    { name: "Drives", level: 1, eltern: null },
    { name: "Servo motors", level: 2, eltern: "Drives" },
    { name: "Frequency inverters", level: 2, eltern: "Drives" },
  ],
  eigenschaften: [
    { propertyId: "ManufacturerName", name: "Manufacturer name", mlp: true, semanticIds: ["0173-1#02-AAO677#002"] },
    { propertyId: "ManufacturerProductDesignation", name: "Product designation", mlp: true, semanticIds: ["0173-1#02-AAW338#001"] },
    { propertyId: "SerialNumber", name: "Serial number", semanticIds: ["0173-1#02-AAM556#002"] },
    { propertyId: "RatedVoltage", name: "Rated voltage", beschreibung: "Volt" },
    { propertyId: "RatedPower", name: "Rated power", beschreibung: "Kilowatt" },
    { propertyId: "YearOfConstruction", name: "Year of construction", semanticIds: ["0173-1#02-AAP906#001"] },
  ],
  items: [
    { itemId: "SM-1000-001", hierarchiePfad: ["Drives", "Servo motors"] },
    { itemId: "SM-2000-014", hierarchiePfad: ["Drives", "Servo motors"] },
    { itemId: "FI-7500-203", hierarchiePfad: ["Drives", "Frequency inverters"] },
  ],
  werte: [
    ...["SM-1000-001", "SM-2000-014", "FI-7500-203"].flatMap((itemId) => [
      { itemId, propertyId: "ManufacturerName", sprache: "de", wert: "Beispielwerk GmbH" },
      { itemId, propertyId: "ManufacturerName", sprache: "en", wert: "Example Works Ltd." },
    ]),
    { itemId: "SM-1000-001", propertyId: "ManufacturerProductDesignation", sprache: "de", wert: "Servomotor 1 kW" },
    { itemId: "SM-1000-001", propertyId: "ManufacturerProductDesignation", sprache: "en", wert: "Servo motor 1 kW" },
    { itemId: "SM-1000-001", propertyId: "SerialNumber", wert: "SM1000-24-00117" },
    { itemId: "SM-1000-001", propertyId: "RatedVoltage", wert: "400" },
    { itemId: "SM-1000-001", propertyId: "RatedPower", wert: "1.0" },
    { itemId: "SM-1000-001", propertyId: "YearOfConstruction", wert: "2024" },
    { itemId: "SM-2000-014", propertyId: "ManufacturerProductDesignation", sprache: "de", wert: "Servomotor 2 kW" },
    { itemId: "SM-2000-014", propertyId: "ManufacturerProductDesignation", sprache: "en", wert: "Servo motor 2 kW" },
    { itemId: "SM-2000-014", propertyId: "SerialNumber", wert: "SM2000-25-01402" },
    { itemId: "SM-2000-014", propertyId: "RatedVoltage", wert: "400" },
    { itemId: "SM-2000-014", propertyId: "RatedPower", wert: "2.0" },
    { itemId: "SM-2000-014", propertyId: "YearOfConstruction", wert: "2025" },
    { itemId: "FI-7500-203", propertyId: "ManufacturerProductDesignation", sprache: "de", wert: "Frequenzumrichter 7,5 kW" },
    { itemId: "FI-7500-203", propertyId: "ManufacturerProductDesignation", sprache: "en", wert: "Frequency inverter 7.5 kW" },
    { itemId: "FI-7500-203", propertyId: "SerialNumber", wert: "FI7500-23-20311" },
    { itemId: "FI-7500-203", propertyId: "RatedVoltage", wert: "480" },
    { itemId: "FI-7500-203", propertyId: "RatedPower", wert: "7.5" },
    { itemId: "FI-7500-203", propertyId: "YearOfConstruction", wert: "2023" },
  ],
};

/** Legt den Beispielkonnektor an; heisst „Beispiel“ schon einer, dann „Beispiel 2“ und so weiter. */
export function legeBeispielAn(ctx: Kontext, mandantId: string, anzeigename: string): Konnektor {
  const belegt = new Set(listeKonnektoren(ctx, mandantId).map((k) => k.anzeigename.toLowerCase()));
  let name = anzeigename;
  for (let n = 2; belegt.has(name.toLowerCase()); n += 1) name = `${anzeigename} ${String(n)}`;
  const k = legeKonnektorAn(ctx, mandantId, name);
  saeAus(ctx, mandantId, k.id, k.schluessel, BEISPIEL);
  ergaenzeSprachen(ctx, mandantId, k.id, ["de", "en"]);
  return k;
}
