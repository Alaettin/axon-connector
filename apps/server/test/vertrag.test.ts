import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { mandanten } from "../src/db/schema.steuer.js";
import { werte as werteTabelle } from "../src/db/schema.mandant.js";
import { vergissAlles } from "../src/konnektorapi/aufloesung.js";
import { saeAus } from "../src/services/aussaat.js";
import { setzeEinstellungen } from "../src/services/konnektorEinstellungen.js";
import { baueEinen, type Pruefstand } from "./helpers/app.js";
import { ITEM, legeProbeAn, type Probe } from "./helpers/konnektor.js";
import {
  SPEC_VORHANDEN,
  listenValidierer,
  mitTypeAlsZahl,
  validiererFuer,
  vertragsfehler,
} from "./helpers/vertrag.js";

/**
 * Vertragstests: jede Antwort der oeffentlichen API wird gegen das Schema aus
 * `Connector Guide/connector-1.0.0.json` gehalten.
 *
 * Nicht gegen abgeschriebene Typen. Wer die Schemata von Hand nachbaut, prueft seine
 * eigene Lesart der Spec und nicht die Spec.
 */

/*
 * Ohne die Spec danebenliegend gibt es nichts zu messen. Ein roter Test wegen einer
 * fehlenden fremden Datei sagt nichts ueber den Code; ein uebersprungener mit Grund schon.
 */
const beschreibe = describe.skipIf(!SPEC_VORHANDEN);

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

const modellListe = listenValidierer("DataModelProperty");
const modellListeZahl = listenValidierer("DataModelProperty", mitTypeAlsZahl);
const ebenenListe = listenValidierer("ProductHierarchyLevel");
const baumListe = listenValidierer("ProductHierarchyNode");
const werteListe = listenValidierer("ProductProperty");
const versionen = validiererFuer("VersionsResponse");
const ergebnis = validiererFuer("Result");

beschreibe("GET /health", () => {
  it("antwortet mit 200 und ohne Rumpf", async () => {
    const a = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/health` });
    expect(a.statusCode).toBe(200);
    expect(a.body).toBe("");
  });
});

beschreibe("GET /versions", () => {
  it("haelt den Vertrag und liefert gueltiges Semver", async () => {
    const a = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/versions` });
    expect(a.statusCode).toBe(200);
    expect(vertragsfehler(versionen, a.json())).toBe("");
    expect(a.json()).toMatchObject({ spec: { version: "1.0.0" } });
  });
});

beschreibe("GET /model", () => {
  it("haelt den Vertrag in der Zahlenstellung, der Vorgabe", async () => {
    const a = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/model` });
    expect(a.statusCode).toBe(200);
    // Gegen das abgewandelte Schema: die eine dokumentierte Abweichung.
    expect(vertragsfehler(modellListeZahl, a.json())).toBe("");
    const zeilen = a.json() as { id: string; type: number }[];
    expect(zeilen.find((z) => z.id === "Image")?.type).toBe(1);
    expect(zeilen.find((z) => z.id === "SerialNumber")?.type).toBe(0);
  });

  it("haelt den unveraenderten Vertrag in der Zeichenkettenstellung", async () => {
    setzeEinstellungen(stand.ctx, probe.mandantId, probe.konnektorId, {
      propertyTypeFormat: "zeichenkette",
    });
    const a = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/model` });
    // Hier gegen die **unveraenderte** Datei.
    expect(vertragsfehler(modellListe, a.json())).toBe("");
    const zeilen = a.json() as { id: string; type: string }[];
    expect(zeilen.find((z) => z.id === "Image")?.type).toBe("Document");
  });

  it("traegt Beschreibung, Filter und semantische Kennungen, anders als der Vorgaenger", async () => {
    const a = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/model` });
    const spannung = (a.json() as Record<string, unknown>[]).find((z) => z["id"] === "NominalVoltage");
    expect(spannung).toMatchObject({
      description: "Nennspannung des Batteriepacks in Volt",
      filters: { unit: ["V"] },
      semanticIds: ["0173-1#02-AAO677#002"],
    });
  });

  it("setzt einen ETag, und der aendert sich, wenn sich die Daten aendern", async () => {
    const erst = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/model` });
    const etag = erst.headers["etag"];
    expect(etag).toBeDefined();

    // Zweimal dasselbe abfragen aendert nichts.
    const nochmal = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/model` });
    expect(nochmal.headers["etag"]).toBe(etag);

    // Eine echte Aenderung an den Daten muss ihn aber verschieben, sonst liefert die
    // Gegenseite dauerhaft den alten Stand aus ihrem Cache.
    saeAus(stand.ctx, probe.mandantId, probe.konnektorId, probe.schluessel, {
      eigenschaften: [{ propertyId: "NeuDazu", typ: "property" }],
    });
    const danach = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/model` });
    expect(danach.headers["etag"]).not.toBe(etag);
    expect(danach.json()).toHaveLength(1);
  });
});

beschreibe("Hierarchie", () => {
  it("liefert die Ebenen vertragskonform", async () => {
    const a = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/product/hierarchy/levels` });
    expect(vertragsfehler(ebenenListe, a.json())).toBe("");
    expect(a.json()).toHaveLength(4);
    expect((a.json() as { level: number }[])[0]?.level).toBe(1);
  });

  it("baut den Baum, statt wie der Vorgaenger immer [] zu liefern", async () => {
    const a = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/product/hierarchies` });
    expect(vertragsfehler(baumListe, a.json())).toBe("");
    const baum = a.json() as { name: string; children: unknown[] | null }[];
    expect(baum).toHaveLength(1);
    expect(baum[0]?.name).toBe("27 Electric engineering");
    expect(baum[0]?.children).toHaveLength(1);
  });

  it("liefert den Pfad eines Assets mit den Knotennamen", async () => {
    const a = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/product/${ITEM}/hierarchy` });
    expect(vertragsfehler(ebenenListe, a.json())).toBe("");
    expect((a.json() as { level: number; name: string }[])[0]).toEqual({
      level: 1,
      name: "27 Electric engineering",
    });
  });

  it("antwortet auf eine unbekannte itemId mit 404 und einem Result", async () => {
    const a = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/product/gibtsnicht/hierarchy` });
    expect(a.statusCode).toBe(404);
    expect(vertragsfehler(ergebnis, a.json())).toBe("");
    expect((a.json() as { messages: { code: string }[] }).messages[0]?.code).toBe("item-not-found");
  });
});

beschreibe("GET /product/ids", () => {
  it("liefert alle Item-IDs, Vorgabe an", async () => {
    const a = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/product/ids` });
    expect(a.statusCode).toBe(200);
    expect(a.json()).toEqual([ITEM, "VNDP77EV202504292"]);
  });

  it("ist abschaltbar und sagt dann, dass es ihn nicht gibt", async () => {
    setzeEinstellungen(stand.ctx, probe.mandantId, probe.konnektorId, { idsBereitstellen: false });
    const a = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/product/ids` });
    expect(a.statusCode).toBe(404);
    expect(vertragsfehler(ergebnis, a.json())).toBe("");
  });
});

beschreibe("POST /values", () => {
  const werte = async (rumpf: unknown) =>
    await stand.app.inject({
      method: "POST",
      url: `${probe.wurzel}/product/${ITEM}/values`,
      ...(rumpf === undefined ? {} : { payload: rumpf as object }),
    });

  it("haelt den Vertrag", async () => {
    const a = await werte({ propertiesWithLanguage: { languages: ["de"], propertyIds: [] } });
    expect(a.statusCode).toBe(200);
    expect(vertragsfehler(werteListe, a.json())).toBe("");
  });

  it("nimmt einen fehlenden Rumpf an und liefert dann alles", async () => {
    const a = await werte(undefined);
    expect(a.statusCode).toBe(200);
    expect(vertragsfehler(werteListe, a.json())).toBe("");
    // Beide Sprachvarianten des Herstellernamens.
    const namen = (a.json() as { propertyId: string }[]).filter(
      (z) => z.propertyId === "ManufacturerName",
    );
    expect(namen).toHaveLength(2);
  });

  it("nimmt null und [] an jeder Stelle an, an der die Spec ein Array fuehrt", async () => {
    for (const rumpf of [
      {},
      { propertiesWithLanguage: null, propertiesWithoutLanguage: null },
      { propertiesWithLanguage: { languages: null, propertyIds: null } },
      { propertiesWithLanguage: { languages: [], propertyIds: [] } },
      { propertiesWithoutLanguage: { propertyIds: [] } },
    ]) {
      const a = await werte(rumpf);
      // Ein 500 darauf waere ein Konformitaetsfehler, kein Randfall.
      expect(a.statusCode, JSON.stringify(rumpf)).toBe(200);
      expect(vertragsfehler(werteListe, a.json())).toBe("");
    }
  });

  it("nimmt je propertyId die erste passende Sprache aus der Vorzugsliste", async () => {
    const a = await werte({
      propertiesWithLanguage: { languages: ["en", "de"], propertyIds: ["ManufacturerName"] },
    });
    const zeilen = a.json() as { propertyId: string; value: string; valueLanguage?: string }[];
    expect(zeilen).toHaveLength(1);
    expect(zeilen[0]?.valueLanguage).toBe("en");
    expect(zeilen[0]?.value).toBe("Neoception Inc.");

    const andersherum = await werte({
      propertiesWithLanguage: { languages: ["de", "en"], propertyIds: ["ManufacturerName"] },
    });
    expect((andersherum.json() as { valueLanguage: string }[])[0]?.valueLanguage).toBe("de");
  });

  it("laesst die propertyId aus, wenn keine angefragte Sprache passt", async () => {
    const a = await werte({
      propertiesWithLanguage: { languages: ["fr"], propertyIds: ["ManufacturerName"] },
    });
    expect(a.json()).toEqual([]);
  });

  it("faellt auf en zurueck, wenn die Einstellung es sagt", async () => {
    setzeEinstellungen(stand.ctx, probe.mandantId, probe.konnektorId, { sprachRueckfall: "en" });
    const a = await werte({
      propertiesWithLanguage: { languages: ["fr"], propertyIds: ["ManufacturerName"] },
    });
    const zeilen = a.json() as { valueLanguage: string }[];
    expect(zeilen).toHaveLength(1);
    expect(zeilen[0]?.valueLanguage).toBe("en");
  });

  it("liefert einen sprachunabhaengigen Wert ohne valueLanguage", async () => {
    const a = await werte({ propertiesWithoutLanguage: { propertyIds: ["SerialNumber"] } });
    const zeilen = a.json() as Record<string, unknown>[];
    expect(zeilen).toHaveLength(1);
    expect(zeilen[0]?.["value"]).toBe("SN-2025-04291");
    expect(zeilen[0]).not.toHaveProperty("valueLanguage");
  });

  it("laesst eine unbekannte propertyId schlicht aus, ohne Fehler", async () => {
    const a = await werte({
      propertiesWithoutLanguage: { propertyIds: ["SerialNumber", "GibtEsNicht"] },
    });
    expect(a.statusCode).toBe(200);
    expect(a.json()).toHaveLength(1);
  });

  it("laesst eine Eigenschaft ohne Wert aus", async () => {
    const a = await werte({ propertiesWithoutLanguage: { propertyIds: ["OhneWert"] } });
    expect(a.json()).toEqual([]);
  });

  it("antwortet auf eine unbekannte itemId mit 404 und Result", async () => {
    const a = await stand.app.inject({
      method: "POST",
      url: `${probe.wurzel}/product/gibtsnicht/values`,
      payload: {},
    });
    expect(a.statusCode).toBe(404);
    expect(vertragsfehler(ergebnis, a.json())).toBe("");
  });

  it("weist mehr als 500 propertyIds mit 400 und einer genannten Grenze ab", async () => {
    const viele = Array.from({ length: 501 }, (_, i) => `p${String(i)}`);
    const a = await werte({ propertiesWithoutLanguage: { propertyIds: viele } });
    expect(a.statusCode).toBe(400);
    expect(vertragsfehler(ergebnis, a.json())).toBe("");
    expect((a.json() as { messages: { text: string }[] }).messages[0]?.text).toContain("500");
  });
});

beschreibe("Dokumente, die drei Abholwege", () => {
  const werte = async (ids: string[]) =>
    (
      await stand.app.inject({
        method: "POST",
        url: `${probe.wurzel}/product/${ITEM}/values`,
        payload: { propertiesWithLanguage: { languages: [], propertyIds: ids } },
      })
    ).json() as Record<string, unknown>[];

  it("liefert ein Bild als Base64, niemals als Ticket", async () => {
    const [bild] = await werte(["Image"]);
    expect(bild?.["needsResolve"]).toBe(false);
    expect(bild?.["mimeType"]).toBe("image/png");
    // Der Kopf eines PNG, Base64.
    expect(String(bild?.["value"])).toMatch(/^iVBORw0KGgo/);
  });

  it("liefert languages ohne Sprache als leere Liste, nicht als null", async () => {
    // Die Spec erlaubt beides, der Abnehmer erwartet `[]`.
    for (const doku of await werte(["Image", "Step"])) {
      expect(doku["languages"], String(doku["propertyId"])).toEqual([]);
    }
  });

  it("liefert eine Adresse als Verweis, ohne sie selbst abzurufen", async () => {
    const [seite] = await werte(["Webaddress"]);
    expect(seite?.["value"]).toBe("https://neoception.invalid/produkte/vn-dp77");
    expect(seite?.["needsResolve"]).toBe(false);
  });

  it("liefert ein Datenblatt als Ticket, und das Ticket ist die propertyId", async () => {
    const [datenblatt] = await werte(["Doc1DigitalFile"]);
    expect(datenblatt?.["needsResolve"]).toBe(true);
    // Damit loest sich die Zuordnungsluecke der Spec auf: `propertyId` und Ticketwert sind
    // dasselbe, und die Antwort von /documents kann nicht zweideutig sein.
    expect(datenblatt?.["value"]).toBe("Doc1DigitalFile");
  });

  it("schreibt den Dateinamen auf das Muster der Spec um", async () => {
    const [datenblatt] = await werte(["Doc1DigitalFile"]);
    // Aus "VN-DP77-Datenblatt (DE).pdf" wird ein Name, den das Muster annimmt.
    expect(String(datenblatt?.["filename"])).toMatch(/^[A-Za-z0-9_-]+\.?[A-Za-z0-9_-]+$/);
  });

  it("loest das Ticket auf, mit denselben Begleitwerten wie zuvor", async () => {
    const [ausValues] = await werte(["Doc1DigitalFile"]);
    const a = await stand.app.inject({
      method: "POST",
      url: `${probe.wurzel}/product/${ITEM}/documents`,
      payload: { propertyIds: ["Doc1DigitalFile"], languages: [] },
    });
    expect(a.statusCode).toBe(200);
    expect(vertragsfehler(werteListe, a.json())).toBe("");

    const [ausDocuments] = a.json() as Record<string, unknown>[];
    expect(ausDocuments?.["needsResolve"]).toBe(false);
    expect(String(ausDocuments?.["value"]).length).toBeGreaterThan(1000);
    // Die Spec verlangt es nicht, der Guide schon: dieselben Werte wie vorher.
    for (const feld of ["valueLanguage", "mimeType", "filename"]) {
      expect(ausDocuments?.[feld], feld).toBe(ausValues?.[feld]);
    }
  });

  it("behandelt eine CAD-Zeichnung nicht als Bild, obwohl ihr Typ image/ traegt", async () => {
    const [zeichnung] = await werte(["Step"]);
    expect(zeichnung?.["mimeType"]).toBe("image/vnd.dwg");
    // Waere sie ein Bild, muesste sie inline kommen und duerfte kein Ticket sein.
    expect(zeichnung?.["needsResolve"]).toBe(true);
  });

  it("liefert ein Dokument ohne ausdruecklichen Weg als Ticket, nicht als Base64", async () => {
    /*
     * Der haeufige Fall: der Excel-Import nennt keinen Abholweg. Vorher wurde daraus
     * `weg: "wert"`, und das Dokument ging als Base64 mitten in die Antwort von /values.
     * Der Guide erlaubt `By Value` allein fuer Bilder.
     */
    const [handbuch] = await werte(["Doc2Handbuch"]);
    expect(handbuch?.["needsResolve"]).toBe(true);
    expect(handbuch?.["value"]).toBe("Doc2Handbuch");
    expect(handbuch?.["mimeType"]).toBe("application/pdf");
  });

  it("liefert eine Altzeile mit weg=wert trotzdem als Ticket", async () => {
    /*
     * Die Zeile wird **an der Pruefung vorbei** direkt in die Datenbank geschrieben, denn
     * genau so liegt Altbestand aus der Zeit vor dieser Regel vor. Der Schreibweg laesst
     * das heute nicht mehr zu, die Auslieferung muss es trotzdem richtig machen; sonst
     * braeuchte jede bestehende Datenbank erst eine Migration, bevor die Antwort stimmt.
     */
    const db = stand.ctx.mandanten.hole(probe.mandantId);
    db.update(werteTabelle)
      .set({ weg: "wert" })
      .where(
        and(
          eq(werteTabelle.konnektorId, probe.konnektorId),
          eq(werteTabelle.propertyId, "Doc2Handbuch"),
        ),
      )
      .run();

    const [handbuch] = await werte(["Doc2Handbuch"]);
    expect(handbuch?.["needsResolve"]).toBe(true);
    expect(handbuch?.["value"]).toBe("Doc2Handbuch");

    // Und der Rueckweg traegt: das Ticket loest sich auf, obwohl die Zeile `wert` sagt.
    const a = await stand.app.inject({
      method: "POST",
      url: `${probe.wurzel}/product/${ITEM}/documents`,
      payload: { propertyIds: ["Doc2Handbuch"], languages: [] },
    });
    expect(a.statusCode).toBe(200);
    const [ausDocuments] = a.json() as Record<string, unknown>[];
    expect(ausDocuments?.["needsResolve"]).toBe(false);
    expect(String(ausDocuments?.["value"]).length).toBeGreaterThan(1000);
  });

  it("laesst ein Datenblatt gar nicht erst auf den Wertweg", () => {
    /*
     * Die Spiegelregel zu `bild-kein-ticket`. Die Tabelle des Guides fuehrt `By Value` als
     * „supported only for image documents". Geprueft war lange nur die eine Richtung, und
     * damit sah die Regel wie eine geprueffte Regel aus.
     */
    expect(() =>
      saeAus(stand.ctx, probe.mandantId, probe.konnektorId, probe.schluessel, {
        eigenschaften: [{ propertyId: "Doc1DigitalFile", typ: "document" }],
        items: [{ itemId: ITEM }],
        werte: [
          {
            itemId: ITEM,
            propertyId: "Doc1DigitalFile",
            weg: "wert",
            dateiId: probe.dateien.datenblatt,
          },
        ],
      }),
    ).toThrow(/Only images may use the value path/);
  });

  it("laesst ein Bild gar nicht erst auf den Ticketweg", () => {
    /*
     * Der Guide verbietet den Ticketweg fuer Bilder ausdruecklich, und die OpenAPI
     * verlangt fuer Bilder sogar Base64. Ohne diese Sperre faellt es erst im AAS Viewer
     * auf, also beim Kunden. Sie greift beim **Schreiben**, nicht erst beim Ausliefern.
     */
    expect(() =>
      saeAus(stand.ctx, probe.mandantId, probe.konnektorId, probe.schluessel, {
        eigenschaften: [{ propertyId: "Image", typ: "document" }],
        items: [{ itemId: ITEM }],
        werte: [
          { itemId: ITEM, propertyId: "Image", weg: "ticket", dateiId: probe.dateien.bild },
        ],
      }),
    ).toThrow(/Images must not use the ticket path/);
  });
});

beschreibe("Zugang", () => {
  it("antwortet auf einen unbekannten Schluessel mit 401 und Result", async () => {
    const a = await stand.app.inject({
      method: "GET",
      url: "/c/00000000-0000-4000-8000-000000000000/irgendwas/health",
    });
    expect(a.statusCode).toBe(401);
    expect(vertragsfehler(ergebnis, a.json())).toBe("");
  });

  it("antwortet auf einen falschen Namen ebenfalls mit 401, nicht mit 404", async () => {
    const a = await stand.app.inject({
      method: "GET",
      url: `/c/${probe.schluessel}/falscher-name/health`,
    });
    // 404 verriete, dass es diesen Schluessel gibt.
    expect(a.statusCode).toBe(401);
  });

  it("nennt bei einem Pfad in falscher Schreibweise die richtige", async () => {
    const a = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/Product/ids` });
    expect(a.statusCode).toBe(404);
    const text = (a.json() as { messages: { text: string }[] }).messages[0]?.text ?? "";
    expect(text).toContain("lower-case");
  });

  it("antwortet fuer einen stillgelegten Arbeitsbereich mit 503", async () => {
    // Ein stillgelegter Mandant behaelt seine Daten, seine Konnektoren antworten mit 503.
    stand.ctx.steuer.update(mandanten).set({ status: "stillgelegt" }).run();
    // Der Vorrat haelt den aktiven Stand noch fuenf Sekunden, hier wird nicht gewartet.
    vergissAlles();

    const a = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/health` });
    expect(a.statusCode).toBe(503);
    expect(vertragsfehler(ergebnis, a.json())).toBe("");
  });
});
