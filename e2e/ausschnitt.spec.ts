import { expect, test, type Request } from "@playwright/test";
import {
  abnahmeName,
  legeKonnektorAn,
  leseBlattEin,
  loescheKonnektor,
  type Angelegt,
} from "./hilfen";

/**
 * Die Oberflaeche laedt nicht mehr den ganzen Bestand (11.12.2026).
 *
 * Bis dahin holte der Rahmen bei jedem Betreten eines Konnektors und nach jedem Speichern
 * `/bestand` ohne Einschraenkung, also jeden Wert jedes Assets, auch wenn das Raster nur
 * sieben Spalten zeigt. Jetzt laedt der Rahmen die Struktur ohne Werte, das Raster meldet
 * seine Spalten, und nur deren Werte kommen nach. "Dokumente" brauchte den vollen Bestand
 * nur fuer die Zuordnungsliste einer Datei und fragt dafuer einen eigenen Endpunkt.
 *
 * Geprueft wird beides von aussen: welche Anfragen der Browser stellt, und dass trotzdem die
 * richtigen Werte und Zuordnungen dastehen. Ein Umbau, der schneller laedt und dabei Werte
 * verliert, waere keiner.
 */

const WERT = "Abnahme-Ausschnitt-Wert";
const DATEI = "ausschnitt-zuordnung.txt";

let k: Angelegt;
let assets: string[];

test.beforeAll(async ({ playwright }, testInfo) => {
  const anfrage = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
  });
  k = await legeKonnektorAn(anfrage, abnahmeName("ausschnitt"));
  expect((await leseBlattEin(anfrage, k.id)).items).toBe(7);

  const bestand = (await (
    await anfrage.get(`/api/konnektoren/${k.id}/bestand?werte=keine`)
  ).json()) as { items: { itemId: string }[] };
  assets = bestand.items.map((i) => i.itemId);

  const hoch = await anfrage.post(`/api/konnektoren/${k.id}/dateien`, {
    multipart: { datei: { name: DATEI, mimeType: "text/plain", buffer: Buffer.from("zuordnung") } },
  });
  expect(hoch.status()).toBe(201);
  const datei = (await hoch.json()) as { id: string };

  /*
   * Ein Datenpunkt ganz oben (`stelle: 0`), damit er ohne Scrollen im Raster steht, mit einem
   * Wert im ersten Asset; dazu ein Dokument-Datenpunkt, dem die Datei an zwei Assets
   * zugeordnet ist.
   */
  const gesetzt = await anfrage.post(`/api/konnektoren/${k.id}/aenderungen`, {
    data: {
      aenderungen: [
        { art: "eigenschaft-neu", propertyId: "AbnahmeAusschnitt", stelle: 0 },
        { art: "wert", itemId: assets[0], propertyId: "AbnahmeAusschnitt", wert: WERT },
        { art: "eigenschaft-neu", propertyId: "AbnahmeDokument", typ: "document" },
        { art: "wert", itemId: assets[0], propertyId: "AbnahmeDokument", dateiId: datei.id },
        { art: "wert", itemId: assets[2], propertyId: "AbnahmeDokument", dateiId: datei.id },
      ],
    },
  });
  expect(gesetzt.ok(), await gesetzt.text()).toBe(true);
  await anfrage.dispose();
});

test.afterAll(async ({ playwright }, testInfo) => {
  const anfrage = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
  });
  await loescheKonnektor(anfrage, k.id);
  await anfrage.dispose();
});

test("Das Raster laedt die Werte nur fuer seine Spalten, und sie stimmen", async ({ page }) => {
  const bestandsAnfragen: string[] = [];
  page.on("request", (r: Request) => {
    const url = new URL(r.url());
    if (url.pathname === `/api/konnektoren/${k.id}/bestand`) bestandsAnfragen.push(url.search);
  });

  await page.goto(`/k/${k.id}/assets`);
  await expect(page.getByRole("heading", { name: "Assets und Werte" })).toBeVisible();
  await expect(page.getByText(WERT, { exact: true })).toBeVisible();

  // Keine einzige Anfrage ohne Einschraenkung: die waere der alte, volle Bestand.
  expect(bestandsAnfragen.length).toBeGreaterThan(0);
  for (const suche of bestandsAnfragen) {
    expect(suche, `Anfrage ohne Ausschnitt: /bestand${suche}`).toMatch(/[?&](werte=keine|assets=)/);
  }
  const mitWerten = bestandsAnfragen.filter((s) => s.includes("assets="));
  expect(mitWerten.length).toBeGreaterThan(0);
  const angefragt = decodeURIComponent(new URLSearchParams(mitWerten.at(-1)).get("assets") ?? "");
  expect(angefragt.split(",")).toContain(assets[0]);
});

test("Dokumente zeigt die Zuordnungen einer Datei ohne den Bestand", async ({ page }) => {
  const bestandsAnfragen: string[] = [];
  page.on("request", (r: Request) => {
    const url = new URL(r.url());
    if (url.pathname === `/api/konnektoren/${k.id}/bestand`) bestandsAnfragen.push(url.search);
  });

  await page.goto(`/k/${k.id}/dokumente`);
  await page.getByText(DATEI).first().click();

  const tabelle = page.getByText("AbnahmeDokument");
  await expect(tabelle).toHaveCount(2);
  await expect(page.getByText(assets[0], { exact: true })).toBeVisible();
  await expect(page.getByText(assets[2], { exact: true })).toBeVisible();
  await expect(page.getByText(assets[1], { exact: true })).toHaveCount(0);

  for (const suche of bestandsAnfragen) {
    expect(suche, `Anfrage ohne Ausschnitt: /bestand${suche}`).toMatch(/[?&](werte=keine|assets=)/);
  }
});
