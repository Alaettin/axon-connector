import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { baueBlatt, verknuepfeDateien, zerlegeBlatt } from "../src/services/excel.js";
import { mimeAusName } from "../src/services/mime.js";
import { pruefeWeg } from "../src/services/pruefungen.js";
import type { Bestand } from "../src/services/bestand.js";

/**
 * Der Excel-Weg, gemessen an einer **echten Kundendatei**.
 *
 * `fixtures/blatt.xlsx` ist Zelle für Zelle die Datei, aus der auch die Prototypen ihre
 * Beispieldaten ziehen: 268 Zeilen, 7 Assets, 4 Hierarchieebenen, 250 Datenpunkte,
 * Batteriepass nach EU 2023/1542. Ein selbst gebautes Blatt würde nur die eigene Vorstellung
 * vom Format prüfen.
 *
 * Ersetzt sind einzig die Personendaten: die sechs Visitenkarten heißen `person-01` bis
 * `person-06` und tragen erfundene Namen, Anschriften und Rufnummern. Alles Fachliche bleibt,
 * denn genau dessen Struktur soll hier gemessen werden. Erzeugt von
 * `scripts/anonymisiere-blatt.mjs`.
 */
const ECHTE_DATEI = fileURLToPath(new URL("./fixtures/blatt.xlsx", import.meta.url));

describe("Zerlegung der echten Kundendatei", () => {
  it("liest Ebenen, Assets, Eigenschaften und Werte", async () => {
    const z = await zerlegeBlatt(readFileSync(ECHTE_DATEI));

    expect(z.ueberblick.assets).toBe(7);
    expect(z.ueberblick.ebenen).toBe(4);
    expect(z.aussaat.ebenen?.map((e) => e.name)).toEqual([
      "Segment",
      "Main Group",
      "Group",
      "Class",
    ]);
    expect(z.aussaat.items?.[0]?.itemId).toBe("VNDP77EV202504291");
    expect(z.ueberblick.sprachen).toEqual(["de", "en"]);
    // 250 Datenpunkte, aber mehrsprachige teilen sich eine Eigenschaft.
    expect(z.ueberblick.eigenschaften).toBeGreaterThan(150);
    expect(z.ueberblick.werte).toBeGreaterThan(200);
  });

  it("trennt das Sprachpräfix ab, statt es in die propertyId zu nehmen", async () => {
    const z = await zerlegeBlatt(readFileSync(ECHTE_DATEI));
    const namen = z.aussaat.eigenschaften?.map((e) => e.propertyId) ?? [];

    // Der Vorgänger dokumentiert an dieser Stelle `EN:ProductName`, liefert aber den
    // bereinigten Namen. Wer nach der Doku baut, findet die Eigenschaft nie.
    expect(namen).toContain("ManufacturerName");
    expect(namen.some((n) => n.startsWith("EN:") || n.startsWith("DE:"))).toBe(false);
  });

  it("erkennt mehrsprachige Eigenschaften am Präfix", async () => {
    const z = await zerlegeBlatt(readFileSync(ECHTE_DATEI));
    const name = z.aussaat.eigenschaften?.find((e) => e.propertyId === "ManufacturerName");
    const seriennummer = z.aussaat.eigenschaften?.find((e) => e.propertyId === "SerialNumber");
    expect(name?.mlp).toBe(true);
    expect(seriennummer?.mlp).toBe(false);
  });

  it("erkennt Dokumentzeilen am Typ in Spalte B", async () => {
    const z = await zerlegeBlatt(readFileSync(ECHTE_DATEI));
    const bild = z.aussaat.eigenschaften?.find((e) => e.propertyId === "Image");
    expect(bild?.typ).toBe("document");
  });

  it("baut den Hierarchiebaum aus den Pfaden", async () => {
    const z = await zerlegeBlatt(readFileSync(ECHTE_DATEI));
    const wurzeln = z.aussaat.knoten?.filter((k) => k.level === 1) ?? [];
    // Batteriepack und Visitenkarten, zwei verschiedene Segmente.
    expect(wurzeln.length).toBeGreaterThanOrEqual(2);
    expect(wurzeln.map((k) => k.name)).toContain("Visitenkarten");
  });

  it("beanstandet die echte Datei nicht als fehlerhaft", async () => {
    const z = await zerlegeBlatt(readFileSync(ECHTE_DATEI));
    const fehler = z.beanstandungen.filter((b) => b.art === "fehler");
    expect(fehler, JSON.stringify(fehler)).toEqual([]);
  });

  it("behauptet in der Zerlegung noch keinen Abholweg", async () => {
    /*
     * Die Zerlegung kennt keine Datenbank und damit keinen MIME-Typ. Vorher stand hier
     * `weg: "wert"`, also `By Value`, und das ist laut Guide nur fuer Bilder erlaubt. Wer
     * die Zerlegung ohne `verknuepfeDateien` weiterreicht, saete damit Datenblaetter auf
     * dem Wertweg aus.
     */
    const z = await zerlegeBlatt(readFileSync(ECHTE_DATEI));
    expect((z.aussaat.werte ?? []).every((w) => w.weg === undefined)).toBe(true);
  });
});

describe("Der Abholweg entsteht beim Verknuepfen, nicht im Blatt", () => {
  /*
   * Der Weg, auf dem der Fehler entstand. `verknuepfeDateien` setzte fest `weg: "wert"`,
   * und damit konnte der Excel-Import **gar kein Ticket erzeugen**: jedes PDF, jede
   * STEP-Datei und jedes EDZ-Paket ging als Base64 mitten in die Antwort von `/values`.
   *
   * Die echte Kundendatei enthaelt genau diese Mischung, deshalb wird hier an ihr gemessen
   * und nicht an einem selbst gebauten Blatt.
   */
  const verknuepft = async () => {
    const z = await zerlegeBlatt(readFileSync(ECHTE_DATEI));
    const namen = new Set(
      (z.aussaat.werte ?? []).map((w) => (w.wert ?? "").trim()).filter((n) => n !== ""),
    );
    // Jeder genannte Dateiname gilt als hochgeladen, sonst laesst der Import ihn aus.
    const nachName = new Map([...namen].map((n) => [n, `datei-${n}`]));
    verknuepfeDateien(z, nachName);

    /*
     * `verknuepfeDateien` leert `wert`, sobald eine Datei haengt: der Inhalt kommt ab dann
     * aus der Datei. Der MIME-Typ muss deshalb **an der Datei** abgelesen werden und nicht
     * mehr am Zellwert, genau wie es `saeAus` ueber die Tabelle `dateien` tut.
     */
    const nameNachId = new Map([...nachName].map(([name, id]) => [id, name]));
    const wegVon = (propertyId: string) =>
      (z.aussaat.werte ?? []).find((w) => w.propertyId === propertyId)?.weg;
    return { z, wegVon, nameNachId };
  };

  it("schickt ein PDF auf den Ticketweg", async () => {
    const { wegVon } = await verknuepft();
    expect(wegVon("Doc1DigitalFile")).toBe("ticket");
    expect(wegVon("Doc2DigitalFile")).toBe("ticket");
  });

  it("schickt STEP und EDZ auf den Ticketweg", async () => {
    const { wegVon } = await verknuepft();
    expect(wegVon("Step")).toBe("ticket");
    expect(wegVon("Step2")).toBe("ticket");
    expect(wegVon("EDZ")).toBe("ticket");
  });

  it("laesst ein Bild auf dem Wertweg", async () => {
    const { wegVon } = await verknuepft();
    // Bilder duerfen `By Value`, und der Ticketweg ist fuer sie verboten.
    expect(wegVon("Image")).toBe("wert");
    expect(wegVon("MarkingFile1")).toBe("wert");
    expect(wegVon("logo")).toBe("wert");
  });

  it("erzeugt nur Wege, die die Sperre der Aussaat passieren", async () => {
    /*
     * Die Gegenprobe zur neuen Sperre `dokument-kein-wert`: was der Excel-Weg baut, muss
     * `pruefeWeg` passieren. Sonst ist der Fehler nur verschoben, und der Import bricht
     * beim Kunden statt eine falsche Antwort zu schicken.
     *
     * Geprueft wird mit **derselben** Ableitung des MIME-Typs, die auch `nimmDatei`
     * benutzt, denn genau der Wert steht spaeter an der Datei.
     */
    const { z, nameNachId } = await verknuepft();
    const dokumente = new Set(
      (z.aussaat.eigenschaften ?? []).filter((e) => e.typ === "document").map((e) => e.propertyId),
    );

    let geprueft = 0;
    for (const w of z.aussaat.werte ?? []) {
      const istDokument = dokumente.has(w.propertyId);
      const dateiName = w.dateiId === undefined ? undefined : nameNachId.get(w.dateiId);
      const mime = dateiName === undefined ? null : mimeAusName(dateiName);
      expect(
        () => pruefeWeg(w.propertyId, istDokument, w.weg ?? "wert", w.wert ?? "", mime),
        `${w.propertyId} (${w.wert}) auf ${w.weg}`,
      ).not.toThrow();
      if (istDokument) geprueft += 1;
    }
    // Ein Durchlauf ohne ein einziges Dokument wuerde nichts beweisen.
    expect(geprueft).toBeGreaterThan(5);
  });
});

/** Baut ein Blatt aus Zeilen, um einen einzelnen Fehlerfall zu erzeugen. */
async function blattAus(zeilen: (string | undefined)[][], blattnamen = ["Asset data"]) {
  const mappe = new ExcelJS.Workbook();
  for (const [i, n] of blattnamen.entries()) {
    const b = mappe.addWorksheet(n);
    if (i === 0) for (const z of zeilen) b.addRow(z);
  }
  return Buffer.from(await mappe.xlsx.writeBuffer());
}

const GESUND = [
  ["Element", "Type", "ASSET001", "ASSET002"],
  ["Hierarchy levels"],
  ["Segment", "", "27 Electric", "27 Electric"],
  ["Main Group", "", "27-05 Battery", "27-05 Battery"],
  [],
  ["EN:ManufacturerName", "Property", "VoltaNova", "VoltaNova"],
  ["SerialNumber", "Property", "SN-1", "SN-2"],
];

describe("Die drei Beanstandungen, die den Vorgänger teuer machen", () => {
  it("meldet eine leere Zeile mitten im Hierarchieblock, mit beiden Zeilennummern", async () => {
    const kaputt = [
      ["Element", "Type", "ASSET001"],
      ["Hierarchy levels"],
      ["Segment", "", "27 Electric"],
      [], // <-- versehentlich, hier endet der Block zu früh
      ["Main Group", "", "27-05 Battery"],
      ["SerialNumber", "Property", "SN-1"],
    ];
    const z = await zerlegeBlatt(await blattAus(kaputt));

    // Nur eine Ebene erkannt, der Rest rutschte in die Datenpunkte.
    expect(z.ueberblick.ebenen).toBe(1);
    const gemeldet = z.beanstandungen.find((b) => b.text.includes("keinen Typ in Spalte B"));
    expect(gemeldet, "die Beanstandung fehlt").toBeDefined();
    expect(gemeldet?.zeile).toBe(5);
    // Sie nennt auch, **wo** der Block zu früh endet. Ohne diese Zahl sucht man lange.
    expect(gemeldet?.text).toContain("Zeile 4 ist leer");
  });

  it("meldet, dass nur das erste Blatt gelesen wird, und nennt die anderen", async () => {
    const z = await zerlegeBlatt(await blattAus(GESUND, ["Asset data", "Notizen", "Alt"]));
    const gemeldet = z.beanstandungen.find((b) => b.text.includes("Blätter"));
    expect(gemeldet).toBeDefined();
    expect(gemeldet?.text).toContain('"Notizen"');
    expect(gemeldet?.text).toContain('"Alt"');
  });

  it("weist eine Asset-ID mit unzulässigen Zeichen als Fehler zurück", async () => {
    const kaputt = GESUND.map((z) => [...z]);
    kaputt[0] = ["Element", "Type", "ASSET 001", "ASSET002"];
    const z = await zerlegeBlatt(await blattAus(kaputt));
    const fehler = z.beanstandungen.filter((b) => b.art === "fehler");
    expect(fehler[0]?.text).toContain("unzulässige Zeichen");
  });

  it("warnt bei einer Asset-ID über 50 Zeichen, ohne zu blockieren", async () => {
    const lang = "A".repeat(60);
    const kaputt = GESUND.map((z) => [...z]);
    kaputt[0] = ["Element", "Type", lang];
    const z = await zerlegeBlatt(await blattAus(kaputt));
    expect(z.beanstandungen.some((b) => b.art === "warnung" && b.text.includes("50"))).toBe(true);
    expect(z.beanstandungen.some((b) => b.art === "fehler")).toBe(false);
  });

  it("meldet eine doppelte Asset-ID", async () => {
    const kaputt = GESUND.map((z) => [...z]);
    kaputt[0] = ["Element", "Type", "ASSET001", "ASSET001"];
    const z = await zerlegeBlatt(await blattAus(kaputt));
    expect(z.beanstandungen.some((b) => b.text.includes("mehrfach in Zeile 1"))).toBe(true);
  });

  it("toleriert den Nachlauf aus leeren Zeilen am Dateiende", async () => {
    const mitNachlauf = [...GESUND, [], [], [], []];
    const z = await zerlegeBlatt(await blattAus(mitNachlauf));
    expect(z.beanstandungen.filter((b) => b.art === "fehler")).toEqual([]);
    expect(z.ueberblick.eigenschaften).toBe(2);
  });
});

describe("Rundlauf", () => {
  it("liest wieder dasselbe, was es geschrieben hat", async () => {
    const erst = await zerlegeBlatt(await blattAus(GESUND));

    // Aus der Zerlegung einen Bestand bauen, wie ihn die Datenbank liefern würde.
    const bestand: Bestand = {
      sprachen: erst.ueberblick.sprachen,
      ebenen: erst.aussaat.ebenen ?? [],
      eigenschaften: (erst.aussaat.eigenschaften ?? []).map((e) => ({
        propertyId: e.propertyId,
        name: "",
        beschreibung: "",
        typ: e.typ ?? "property",
        mlp: e.mlp ?? false,
        filter: {},
        semanticIds: [],
        belegt: 0,
      })),
      items: (erst.aussaat.items ?? []).map((i) => ({
        itemId: i.itemId,
        hierarchiePfad: i.hierarchiePfad ?? [],
        werte: 0,
      })),
      werte: (erst.aussaat.werte ?? []).map((w) => ({
        itemId: w.itemId,
        propertyId: w.propertyId,
        sprache: w.sprache ?? "",
        wert: w.wert ?? "",
        weg: "wert",
        dateiId: null,
        dateiName: null,
        mimeType: null,
        groesse: null,
      })),
      ausschnitt: false,
      werteFuer: null,
    };

    const zweit = await zerlegeBlatt(await baueBlatt(bestand));

    expect(zweit.ueberblick.assets).toBe(erst.ueberblick.assets);
    expect(zweit.ueberblick.ebenen).toBe(erst.ueberblick.ebenen);
    expect(zweit.ueberblick.eigenschaften).toBe(erst.ueberblick.eigenschaften);
    expect(zweit.aussaat.ebenen).toEqual(erst.aussaat.ebenen);
    expect(zweit.aussaat.items).toEqual(erst.aussaat.items);
    // Die Werte in derselben Reihenfolge zu vergleichen wäre zu streng, die Menge nicht.
    const alsMenge = (w: { itemId: string; propertyId: string; sprache?: string; wert?: string }[]) =>
      new Set(w.map((x) => `${x.itemId}|${x.propertyId}|${x.sprache ?? ""}|${x.wert ?? ""}`));
    expect(alsMenge(zweit.aussaat.werte ?? [])).toEqual(alsMenge(erst.aussaat.werte ?? []));
  });
});
