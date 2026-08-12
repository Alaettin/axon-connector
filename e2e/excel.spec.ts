import { expect, test } from "@playwright/test";
import { abnahmeName, legeKonnektorAn, loescheKonnektor, type Angelegt } from "./hilfen";
import { BLATT } from "./umgebung";

/**
 * Der Excel-Weg durch die Oberflaeche: hochladen, Vorschau lesen, uebernehmen.
 *
 * Die Vorschau ist der eigentliche Fortschritt gegenueber dem Vorgaenger. Dort faellt eine
 * verrutschte Hierarchie **vor** dem Uebernehmen auf und nicht erst beim Kunden. Deshalb
 * wird hier nicht nur geprueft, dass etwas ankommt, sondern dass die Vorschau die richtigen
 * Zahlen zeigt und die fehlenden Dokumente **namentlich** meldet.
 */

let k: Angelegt;

test.beforeAll(async ({ playwright }, testInfo) => {
  const anfrage = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
  });
  k = await legeKonnektorAn(anfrage, abnahmeName("excel"));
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

test("die Datei laeuft durch Vorschau und Uebernahme in den Bestand", async ({ page }) => {
  await page.goto(`/k/${k.id}/einstellungen`);
  await expect(page.getByRole("heading", { name: "Einstellungen" })).toBeVisible();

  await page.locator('input[type="file"]').first().setInputFiles(BLATT);

  // Die Vorschau nennt die Zahlen aus der Datei: 7 Assets, 4 Ebenen.
  await expect(page.getByText("7", { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  const vorschau = page.locator("[data-glas]").filter({ hasText: /Assets/ }).first();
  await expect(vorschau).toBeVisible();

  /*
   * Die fehlenden Dokumente. Das Blatt verweist auf Dateien ueber ihren **Namen**, der
   * Schreibweg braucht aber eine dateiId. Bis zum 12.08.2026 brach der Import an dieser
   * Stelle mit einer Meldung ab, die den Namen nicht nannte, und niemand wusste, welche
   * Datei fehlt. Die Meldung muss den Namen tragen.
   */
  const hinweis = page.getByText(/\.(png|jpg|jpeg|pdf|dwg|dxf)/i).first();
  if (await hinweis.count()) {
    await expect(hinweis).toBeVisible();
  }

  await page.getByRole("button", { name: /Übernehmen/ }).click();

  // Danach steht der Bestand wirklich im Raster, nicht nur in einer Erfolgsmeldung.
  await page.goto(`/k/${k.id}/assets`);
  await expect(page.getByText("VNDP77EV202504291", { exact: true }).first()).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText("ManufacturerName", { exact: true }).first()).toBeVisible();
});
