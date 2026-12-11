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
 * `/bestand` ohne Einschraenkung, also jeden Wert jedes Assets. Jetzt laedt der Rahmen die
 * Struktur ohne Werte (`/bestand?werte=keine`), das Raster meldet die sichtbaren Spalten,
 * und nur deren Werte kommen ueber `/werte?assets=` nach, je Asset einmal. "Dokumente"
 * fragt die Zuordnungen einer Datei an einem eigenen Endpunkt.
 *
 * Geprueft wird beides von aussen: welche Anfragen der Browser stellt, und dass trotzdem die
 * richtigen Werte und Zuordnungen dastehen. Ein Umbau, der schneller laedt und dabei Werte
 * verliert, waere keiner.
 */

const WERT = "Abnahme-Ausschnitt-Wert";
const DATEI = "ausschnitt-zuordnung.txt";
/** So viele Assets kommen zum Blatt dazu, damit es nach rechts etwas zu scrollen gibt. */
const ZUSATZ = 40;
const LETZTES = `ZUSATZ-${String(ZUSATZ - 1).padStart(2, "0")}`;
const LETZTER_WERT = "Abnahme-Wert-ganz-rechts";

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
        ...Array.from({ length: ZUSATZ }, (_, i) => ({
          art: "item-neu",
          itemId: `ZUSATZ-${String(i).padStart(2, "0")}`,
        })),
        { art: "wert", itemId: LETZTES, propertyId: "AbnahmeAusschnitt", wert: LETZTER_WERT },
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

/** Die Assets einer `/werte`-Anfrage. */
function angefragt(url: URL): string[] {
  return (url.searchParams.get("assets") ?? "").split(",").filter(Boolean);
}

test("Das Raster laedt die Werte nur fuer seine Spalten, und sie stimmen", async ({ page }) => {
  const bestandsAnfragen: string[] = [];
  const werteAnfragen: string[][] = [];
  page.on("request", (r: Request) => {
    const url = new URL(r.url());
    if (url.pathname === `/api/konnektoren/${k.id}/bestand`) bestandsAnfragen.push(url.search);
    if (url.pathname === `/api/konnektoren/${k.id}/werte`) werteAnfragen.push(angefragt(url));
  });

  await page.goto(`/k/${k.id}/assets`);
  await expect(page.getByRole("heading", { name: "Assets und Werte" })).toBeVisible();
  await expect(page.getByText(WERT, { exact: true })).toBeVisible();

  // Der Bestand kommt nur noch als Struktur; ein `/bestand` mit Werten waere der alte Weg.
  expect(bestandsAnfragen.length).toBeGreaterThan(0);
  for (const suche of bestandsAnfragen) {
    expect(suche, `Bestand mit Werten: /bestand${suche}`).toMatch(/[?&]werte=keine/);
  }
  const erste = werteAnfragen.flat();
  expect(erste).toContain(assets[0]);
  // Nur die sichtbaren Spalten samt Vorlauf, nicht alle 47 Assets.
  expect(erste.length).toBeLessThan(assets.length + ZUSATZ);
  expect(erste).not.toContain(LETZTES);
});

test("Scrollen laedt nur die neu sichtbaren Assets, zurueck kommt aus dem Speicher", async ({
  page,
}) => {
  const werteAnfragen: string[][] = [];
  page.on("request", (r: Request) => {
    const url = new URL(r.url());
    if (url.pathname === `/api/konnektoren/${k.id}/werte`) werteAnfragen.push(angefragt(url));
  });

  await page.goto(`/k/${k.id}/assets`);
  await expect(page.getByText(WERT, { exact: true })).toBeVisible();
  await expect.poll(() => werteAnfragen.length).toBeGreaterThan(0);
  const vorher = new Set(werteAnfragen.flat());
  werteAnfragen.length = 0;

  await page.locator("[data-raster]").evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  await expect(page.getByText(LETZTER_WERT, { exact: true })).toBeVisible({ timeout: 15_000 });
  const nachgeladen = werteAnfragen.flat();
  expect(nachgeladen).toContain(LETZTES);
  // Kein Asset zweimal: was schon geladen war, wird nicht noch einmal gefragt.
  for (const a of nachgeladen) expect(vorher.has(a), `doppelt geladen: ${a}`).toBe(false);

  // Zurueck an den Anfang: alles schon im Speicher, keine einzige Anfrage.
  werteAnfragen.length = 0;
  await page.locator("[data-raster]").evaluate((el) => {
    el.scrollLeft = 0;
  });
  await expect(page.getByText(WERT, { exact: true })).toBeVisible();
  await page.waitForTimeout(600);
  expect(werteAnfragen).toEqual([]);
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
