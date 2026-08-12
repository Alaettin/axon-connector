import { expect, test } from "@playwright/test";
import {
  abnahmeName,
  legeKonnektorAn,
  leseBlattEin,
  loescheKonnektor,
  type Angelegt,
} from "./hilfen";

/**
 * Die sechs Bildschirme, an einem eigens angelegten Konnektor mit echten Daten.
 *
 * Was hier geprueft wird, laesst sich im Vitest nicht nachbilden: das virtualisierte Raster
 * mit seinen mitwandernden Koepfen, der Weg von der geaenderten Zelle bis zum gespeicherten
 * Wert, die Umbenennungswarnung, und der Aufruf aus der Konsole gegen die **echte**
 * oeffentliche API im gebauten Stand.
 */

let k: Angelegt;

test.beforeAll(async ({ playwright }, testInfo) => {
  const anfrage = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
  });
  k = await legeKonnektorAn(anfrage, abnahmeName("bereiche"));
  const bericht = await leseBlattEin(anfrage, k.id);
  // Die Zahlen aus der echten Datei. Steht hier etwas anderes, ist der Aufbau schiefgegangen
  // und alles Weitere misst den falschen Zustand.
  expect(bericht.items).toBe(7);
  expect(bericht.eigenschaften).toBeGreaterThan(150);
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

test("Konnektorliste: sie fuehrt in einen Konnektor hinein", async ({ page }) => {
  /*
   * Der erste Bildschirm nach der Anmeldung, und bis zum 12.08.2026 der einzige ohne
   * Abnahme. Deshalb fiel monatelang nicht auf, dass die Zeile zwar "Adresse kopieren" und
   * "Entfernen" trug, aber **keinen Weg hinein**: wer sich anmeldete, kam nicht an seine
   * Daten. Ein Bildschirm ohne Pruefung ist ein Bildschirm, dessen Fehler niemand sieht.
   */
  await page.goto("/konnektoren");
  await expect(page.getByRole("heading", { name: "Konnektoren" })).toBeVisible();

  // Der Kopf traegt die Kennzahlen des Kontingents, nicht nur einen Titel.
  await expect(page.getByText("Konnektoren", { exact: true }).last()).toBeVisible();

  const zeile = page.getByText(k.name, { exact: true });
  await expect(zeile).toBeVisible();
  await zeile.click();
  await page.waitForURL(`**/k/${k.id}/assets`, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Assets und Werte" })).toBeVisible();
});

test("Assets und Werte: das Raster zeigt die echten Daten und speichert eine Aenderung", async ({
  page,
}) => {
  await page.goto(`/k/${k.id}/assets`);
  await expect(page.getByRole("heading", { name: "Assets und Werte" })).toBeVisible();

  // Kopfspalte und Kopfzeile tragen echte Namen aus der Datei.
  await expect(page.getByText("ManufacturerName", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("VNDP77EV202504291", { exact: true }).first()).toBeVisible();

  /*
   * Die Koepfe folgen dem Scrollen ueber `transform`, nicht ueber `position: sticky`. Das
   * ist genau die Stelle, an der eine Virtualisierung auseinanderfaellt, und der einzige
   * Weg, es zu pruefen, ist zu scrollen und nachzusehen: die Kopfzeile mit den Asset-IDs
   * muss oben stehen bleiben.
   */
  await page.getByText("ManufacturerName", { exact: true }).first().hover();
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(300);
  await expect(page.getByText("VNDP77EV202504291", { exact: true }).first()).toBeVisible();
  await page.mouse.wheel(0, -600);
  await page.waitForTimeout(300);

  /*
   * Eine Zelle aendern, speichern, und danach muss der neue Wert dastehen.
   *
   * Die Zellen sind Spans, erst der Klick macht daraus ein Eingabefeld. Deshalb wird ueber
   * den **Text** gegriffen und nicht ueber ein `input`, das es vorher gar nicht gibt.
   */
  const alt = page.getByText("VoltaNova GmbH", { exact: true });
  const vorher = await alt.count();
  await alt.first().click();
  const feld = page.locator("input:not([placeholder])").first();
  await expect(feld).toHaveValue("VoltaNova GmbH");
  await feld.fill("Neoception GmbH");
  await page.keyboard.press("Enter");

  await expect(page.getByText(/Änderung(en)? offen/)).toBeVisible();
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText(/Änderung(en)? offen/)).toBeHidden({ timeout: 15_000 });

  // Und zwar wirklich gespeichert, nicht nur im Bildschirm: neu laden und nachsehen.
  await page.reload();
  await expect(page.getByText("Neoception GmbH", { exact: true }).first()).toBeVisible({
    timeout: 15_000,
  });
  /*
   * Genau **eine** Zelle weniger traegt den alten Wert.
   *
   * Nicht null: `ManufacturerName` ist mehrsprachig, derselbe Text steht also in mehreren
   * Sprachzellen, und geaendert wurde nur die angeklickte. Auf null zu pruefen hiesse zu
   * verlangen, dass eine Aenderung stillschweigend auf alle Sprachen durchschlaegt, und das
   * waere in der DTI genau der Fehler, den niemand mehr findet.
   */
  await expect(page.getByText("VoltaNova GmbH", { exact: true })).toHaveCount(vorher - 1);
});

test("Datenmodell: die Spalten stehen und das Umbenennen warnt vor der Folge", async ({ page }) => {
  await page.goto(`/k/${k.id}/datenmodell`);
  await expect(page.getByRole("heading", { name: "Datenmodell" })).toBeVisible();
  await expect(page.getByText("MLP", { exact: true })).toBeVisible();
  await expect(page.getByText("Semantic ID", { exact: true })).toBeVisible();

  /*
   * Die Warnung ist der Grund, warum es diesen Bildschirm ueberhaupt gibt: eine umbenannte
   * propertyId bricht beim Kunden die Zuordnungsregeln der DTI, und das faellt sonst erst
   * dort auf. Sie muss beim Tippen erscheinen, nicht erst beim Speichern.
   */
  await page.getByText("ManufacturerName", { exact: true }).first().click();
  const feld = page.locator("input:not([placeholder])").first();
  await expect(feld).toHaveValue("ManufacturerName");
  await feld.fill("ManufacturerNameX");
  await expect(page.getByText(/Die DTI hat ihre Zuordnungsregeln/)).toBeVisible();

  // Nicht speichern: der Bestand gehoert der naechsten Pruefung unveraendert.
  await page.keyboard.press("Escape");
});

test("Dokumente: ohne Dateien ein Leerzustand, keine leere Flaeche", async ({ page }) => {
  await page.goto(`/k/${k.id}/dokumente`);
  await expect(page.getByText("Noch keine Dokumente")).toBeVisible();
});

test("API: der Aufruf aus der Konsole geht wirklich hinaus und kommt mit 200 zurueck", async ({
  page,
}) => {
  await page.goto(`/k/${k.id}/api`);
  await expect(page.getByText("Base URL")).toBeVisible();
  expect(await page.locator("text=/^\\/product\\//").count()).toBeGreaterThanOrEqual(5);

  await page.getByText("/model", { exact: true }).first().click();
  await page.getByRole("button", { name: "Aufrufen" }).click();

  /*
   * Bis zum 12.08.2026 scheiterte genau das im gebauten Stand: `connect-src 'self'` sperrte
   * den Aufruf, wenn die oeffentliche Basis-Adresse auf einer anderen Herkunft liegt, und
   * die Konsole meldete "Failed to fetch", waehrend die API tadellos antwortete. Nur der
   * gebaute Dienst schickt die Sicherheitskopfzeilen mit, im Vite-Betrieb waere das hier
   * gruen geblieben.
   */
  await expect(page.getByText(/200 OK/)).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("pre").first()).toContainText("ManufacturerName");
});

test("Monitoring: der eigene Aufruf taucht in den Zahlen auf", async ({ page }) => {
  await page.goto(`/k/${k.id}/monitoring`);
  await expect(page.getByRole("heading", { name: "Monitoring" })).toBeVisible();

  // Der Aufruf aus dem Bereich API lief ueber die oeffentliche Schnittstelle und muss
  // deshalb hier stehen. Die Zahlen sind echt, keine ist erfunden.
  await expect(page.getByText("Aufrufe", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Noch kein Abruf")).toBeHidden();
});

test("Einstellungen: der Schluessel ist maskiert und die Kundenanleitung traegt echte Werte", async ({
  page,
}) => {
  await page.goto(`/k/${k.id}/einstellungen`);
  await expect(page.getByRole("heading", { name: "Einstellungen" })).toBeVisible();

  // Voreingestellt maskiert: der Bildschirm wird auch einmal jemandem gezeigt.
  await expect(page.getByText(/•{8}/)).toBeVisible();
  await expect(page.getByText("Format von PropertyType")).toBeVisible();

  /*
   * Die Kundenanleitung. Sie ist nur etwas wert, wenn die Befehle die **echten** Werte
   * tragen; ein Platzhalter, den jemand ungeprueft weitergibt, kostet auf der anderen Seite
   * einen halben Tag.
   */
  await expect(page.getByText("Was der Kunde eintragen muss")).toBeVisible();
  const befehl = page.getByText(`curl -i ${k.basisAdresse}/health`);
  await expect(befehl).toBeVisible();
  await expect(page.getByText(`curl ${k.basisAdresse}/model`)).toBeVisible();
  // Kein Platzhalter: der Schluessel dieses Konnektors steht wirklich drin.
  expect(await befehl.textContent()).toContain(k.schluessel);
});
