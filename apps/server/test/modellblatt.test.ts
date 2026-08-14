import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { baueModellblatt, zerlegeModellblatt } from "../src/services/excel.js";
import type { BestandEigenschaft } from "../src/services/bestand.js";

/**
 * Das Datenmodell als eigenes Blatt, hinaus und wieder herein.
 *
 * Der Rundlauf ist die eigentliche Prüfung: `semanticIds` und `filters` stehen als
 * Mehrfachwerte **in einer Zelle**, und genau dort geht so etwas verloren. Ein Blatt, das
 * sich schreiben, aber nicht mehr lesen lässt, sieht bis zum Einlesen völlig in Ordnung aus.
 */

const MODELL: BestandEigenschaft[] = [
  {
    propertyId: "Voltage",
    name: "Spannung",
    beschreibung: "Nennspannung des Moduls",
    typ: "property",
    mlp: true,
    semanticIds: ["0173-1#02-AAO677#002", "https://admin-shell.io/idta/voltage/1/0"],
    filter: { region: ["EU", "US"], serie: ["A"] },
    belegt: 3,
  },
  {
    propertyId: "Datasheet",
    name: "Datenblatt",
    beschreibung: "",
    typ: "document",
    mlp: false,
    semanticIds: [],
    filter: {},
    belegt: 1,
  },
];

/** Ein Blatt aus Zeilen, damit ein Test nicht auf eine Beispieldatei angewiesen ist. */
async function blattAus(zeilen: unknown[][], name = "Data model"): Promise<Buffer> {
  const mappe = new ExcelJS.Workbook();
  const blatt = mappe.addWorksheet(name);
  for (const z of zeilen) blatt.addRow(z);
  return Buffer.from(await mappe.xlsx.writeBuffer());
}

const KOPF = ["ID", "Name", "Beschreibung", "Typ", "MLP", "Semantic ID", "Filter"];

describe("Rundlauf des Modellblatts", () => {
  it("liest wieder dasselbe Modell, das es geschrieben hat", async () => {
    const z = await zerlegeModellblatt(await baueModellblatt(MODELL));

    expect(z.beanstandungen).toEqual([]);
    expect(z.eigenschaften).toEqual([
      {
        propertyId: "Voltage",
        name: "Spannung",
        beschreibung: "Nennspannung des Moduls",
        typ: "property",
        mlp: true,
        semanticIds: ["0173-1#02-AAO677#002", "https://admin-shell.io/idta/voltage/1/0"],
        filter: { region: ["EU", "US"], serie: ["A"] },
      },
      {
        propertyId: "Datasheet",
        name: "Datenblatt",
        beschreibung: "",
        typ: "document",
        mlp: false,
        semanticIds: [],
        filter: {},
      },
    ]);
  });

  it("nimmt das benannte Blatt, auch wenn es nicht das erste ist", async () => {
    const mappe = new ExcelJS.Workbook();
    const erstes = mappe.addWorksheet("Deckblatt");
    erstes.addRow(["irgendetwas"]);
    const zweites = mappe.addWorksheet("Data model");
    zweites.addRow(KOPF);
    zweites.addRow(["Voltage", "Spannung", "", "Property", "nein", "", ""]);

    const z = await zerlegeModellblatt(Buffer.from(await mappe.xlsx.writeBuffer()));
    expect(z.ueberblick.blatt).toBe("Data model");
    expect(z.eigenschaften).toHaveLength(1);
  });
});

describe("Beanstandungen des Modellblatts", () => {
  it("weist ein Blatt ohne den erwarteten Kopf ab, statt es zu deuten", async () => {
    // Genau der Fall „falsche Datei erwischt": das Blatt des Bestandsexports.
    const z = await zerlegeModellblatt(
      await blattAus([["Element", "Type", "Asset1"], ["Hierarchy levels"]], "Asset data"),
    );
    expect(z.beanstandungen.filter((b) => b.art === "fehler")).toHaveLength(1);
    expect(z.eigenschaften).toEqual([]);
  });

  it("meldet eine doppelte ID als Fehler und übernimmt sie nicht zweimal", async () => {
    const z = await zerlegeModellblatt(
      await blattAus([
        KOPF,
        ["Voltage", "Spannung", "", "Property", "nein", "", ""],
        ["Voltage", "Spannung zwei", "", "Property", "nein", "", ""],
      ]),
    );
    expect(z.eigenschaften).toHaveLength(1);
    expect(z.beanstandungen.some((b) => b.art === "fehler" && b.zeile === 3)).toBe(true);
  });

  it("meldet unzulässige Zeichen in der ID", async () => {
    const z = await zerlegeModellblatt(
      await blattAus([KOPF, ["Volt age", "Spannung", "", "Property", "nein", "", ""]]),
    );
    expect(z.eigenschaften).toEqual([]);
    expect(z.beanstandungen.some((b) => b.art === "fehler")).toBe(true);
  });

  it("lässt einen Filter ohne Gleichheitszeichen aus und sagt es", async () => {
    const z = await zerlegeModellblatt(
      await blattAus([KOPF, ["Voltage", "", "", "Property", "nein", "", "region"]]),
    );
    expect(z.eigenschaften[0]?.filter).toEqual({});
    expect(z.beanstandungen.some((b) => b.art === "warnung" && b.zeile === 2)).toBe(true);
  });

  it("liest einen unbekannten Typ als Property und warnt", async () => {
    const z = await zerlegeModellblatt(
      await blattAus([KOPF, ["Voltage", "", "", "Eigenschaft", "nein", "", ""]]),
    );
    expect(z.eigenschaften[0]?.typ).toBe("property");
    expect(z.beanstandungen.some((b) => b.art === "warnung")).toBe(true);
  });

  it("meldet ein Blatt, in dem unter dem Kopf nichts steht", async () => {
    const z = await zerlegeModellblatt(await blattAus([KOPF]));
    expect(z.beanstandungen.some((b) => b.art === "fehler")).toBe(true);
  });

  it("überspringt Leerzeilen zwischen den Datenpunkten", async () => {
    const z = await zerlegeModellblatt(
      await blattAus([
        KOPF,
        ["Voltage", "", "", "Property", "nein", "", ""],
        [],
        ["Datasheet", "", "", "Document", "nein", "", ""],
        [],
      ]),
    );
    expect(z.beanstandungen).toEqual([]);
    expect(z.eigenschaften.map((e) => e.propertyId)).toEqual(["Voltage", "Datasheet"]);
  });
});
