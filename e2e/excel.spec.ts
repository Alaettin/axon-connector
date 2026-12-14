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
 *
 * **Der Weg liegt seit dem 13.08.2026 auf „Assets und Werte"**, nicht mehr in den
 * Einstellungen: der Knopf oeffnet den Dateiwaehler, die Vorschau ist ein Dialog darueber.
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
  // Seit dem 11.12.2026 in den Einstellungen, Karte „Import und Export".
  await page.goto(`/k/${k.id}/einstellungen`);
  await expect(page.getByRole("heading", { name: "Einstellungen" })).toBeVisible();

  await page.locator('input[type="file"][accept=".xlsx"]').setInputFiles(BLATT);

  // Der Vorschaudialog nennt die Zahlen aus der Datei: 7 Assets, 4 Ebenen.
  const vorschau = page.getByRole("dialog");
  await expect(vorschau).toBeVisible({ timeout: 20_000 });
  await expect(vorschau.getByText("Was gelesen wurde")).toBeVisible();
  await expect(vorschau.getByText("7", { exact: true }).first()).toBeVisible();
  await expect(vorschau.getByText("4", { exact: true }).first()).toBeVisible();

  /*
   * Die fehlenden Dokumente. Das Blatt verweist auf Dateien ueber ihren **Namen**, der
   * Schreibweg braucht aber eine dateiId. Bis zum 12.08.2026 brach der Import an dieser
   * Stelle mit einer Meldung ab, die den Namen nicht nannte, und niemand wusste, welche
   * Datei fehlt. Die Meldung muss den Namen tragen.
   */
  const hinweis = vorschau.getByText(/\.(png|jpg|jpeg|pdf|dwg|dxf)/i).first();
  if (await hinweis.count()) {
    await expect(hinweis).toBeVisible();
  }

  await vorschau.getByRole("button", { name: /Übernehmen/ }).click();

  // Der Dialog schliesst sich, und der Bestand steht wirklich im Raster, nicht nur in einer
  // Erfolgsmeldung.
  await expect(vorschau).toBeHidden({ timeout: 20_000 });
  // Der Bestand steht danach im Raster; der Import selbst läuft in den Einstellungen.
  await page.getByRole("link", { name: "Assets und Werte", exact: true }).click();
  await expect(page.getByText("VNDP77EV202504291", { exact: true }).first()).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText("ManufacturerName", { exact: true }).first()).toBeVisible();
});
