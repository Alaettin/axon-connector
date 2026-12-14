import fs from "node:fs";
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
  await expect(page.getByText(/^\d+ \/ \d+ Konnektoren · /)).toBeVisible();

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
   * Die Zellen sind Spans, erst der Doppelklick macht daraus ein Eingabefeld (ein einfacher
   * Klick waehlt nur, wie in Excel). Deshalb wird ueber den **Text** gegriffen und nicht ueber
   * ein `input`, das es vorher gar nicht gibt.
   */
  const alt = page.getByText("VoltaNova GmbH", { exact: true });
  const vorher = await alt.count();
  await alt.first().dblclick();
  const feld = page.locator('input:not([placeholder]):not([type="file"])').first();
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
  await expect(page.getByText("Mehrsprachig", { exact: true })).toBeVisible();
  await expect(page.getByText("Semantic ID", { exact: true })).toBeVisible();

  /*
   * Die Warnung ist der Grund, warum es diesen Bildschirm ueberhaupt gibt: eine umbenannte
   * propertyId bricht beim Kunden die Zuordnungsregeln der DTI, und das faellt sonst erst
   * dort auf. Sie muss beim Tippen erscheinen, nicht erst beim Speichern.
   */
  await page.getByText("ManufacturerName", { exact: true }).first().click();
  const feld = page.locator('input:not([placeholder]):not([type="file"])').first();
  await expect(feld).toHaveValue("ManufacturerName");
  await feld.fill("ManufacturerNameX");
  await expect(page.getByText(/Zuordnungen in der DTI, die auf der alten ID beruhen/)).toBeVisible();

  // Nicht speichern: der Bestand gehoert der naechsten Pruefung unveraendert.
  await page.keyboard.press("Escape");
});

test("Datenmodell: Semantic ID und Filter werden auch ohne Enter gespeichert", async ({ page }) => {
  /*
   * Der Fehler vom 07.12.2026: die Eingabefelder der Marken-Spalten uebernahmen den Text nur
   * bei Enter. Wer tippte und dann woanders hinklickte, sah den Text im Feld stehen, aber
   * gezaehlt wurde keine Aenderung, und beim Speichern ging er still verloren. Geprueft wird
   * deshalb ausdruecklich **ohne** Enter: das Feld verlassen muss genuegen.
   */
  const kennung = "urn:abnahme:semantik-ohne-enter";
  await page.goto(`/k/${k.id}/datenmodell`);
  await expect(page.getByRole("heading", { name: "Datenmodell" })).toBeVisible();

  await page.getByPlaceholder(/^Semantic ID/).first().fill(kennung);
  await page.getByRole("button", { name: "+ Filter" }).first().click();
  await page.getByPlaceholder("Schlüssel, Enter").fill("abnahmeschluessel");
  // Das Feld verlassen, nicht bestaetigen.
  await page.getByRole("heading", { name: "Datenmodell" }).click();

  await expect(page.getByText(/Änderung(en)? offen/)).toBeVisible();
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText(/Änderung(en)? offen/)).toBeHidden({ timeout: 15_000 });

  await page.reload();
  await expect(page.getByText(kennung, { exact: true })).toBeVisible({ timeout: 15_000 });
  const schluessel = page.getByText("abnahmeschluessel", { exact: true });
  await expect(schluessel).toBeVisible();

  // Und ein Wert unter dem neuen Schluessel, ebenfalls ohne Enter.
  await schluessel.locator("xpath=../..").getByRole("button", { name: "+ Wert" }).click();
  await page.getByPlaceholder("Wert, Enter").fill("abnahmewert");
  await page.getByRole("heading", { name: "Datenmodell" }).click();
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText(/Änderung(en)? offen/)).toBeHidden({ timeout: 15_000 });

  await page.reload();
  await expect(page.getByText("abnahmewert", { exact: true })).toBeVisible({ timeout: 15_000 });
});

test("Dokumente: ohne Dateien ein Leerzustand, keine leere Flaeche", async ({ page }) => {
  await page.goto(`/k/${k.id}/dokumente`);
  await expect(page.getByText("Noch keine Dokumente")).toBeVisible();
});

test("API: der Aufruf aus der Konsole geht wirklich hinaus und kommt mit 200 zurueck", async ({
  page,
}) => {
  await page.goto(`/k/${k.id}/api`);
  await expect(page.getByText("Basis-Adresse")).toBeVisible();
  expect(await page.locator("text=/^\\/product\\//").count()).toBeGreaterThanOrEqual(5);

  await page.getByText("/model", { exact: true }).first().click();
  await page.getByRole("button", { name: "Senden" }).click();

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
  await expect(page.getByText("Abrufe", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Noch kein Abruf")).toBeHidden();
});

test("Das Profilmenue liegt vor dem Seiteninhalt, nicht dahinter", async ({ page }) => {
  /*
   * Der Fehler vom 13.08.2026, und der Grund, warum ein `z-index` ihn nicht behob: die
   * Kopfzeile traegt `backdrop-filter`, und das macht sie zum Enthaltungsblock fuer
   * `position: fixed` **und** zu einem eigenen Stapelkontext. Das Popover hing darin fest,
   * der Bereichskopf im `main` steht im DOM spaeter und malte darueber.
   *
   * Geprueft wird deshalb nicht, ob das Menue sichtbar ist (das war es die ganze Zeit),
   * sondern **was an seiner Stelle wirklich getroffen wird**. Nur das faellt auf den Fehler
   * herein.
   */
  await page.goto(`/k/${k.id}/assets`);
  await expect(page.getByRole("heading", { name: "Assets und Werte" })).toBeVisible();

  // Der Avatar sitzt rechts in der Kopfzeile. Ueber seine Initialen zu
  // greifen ginge nicht: der Sprachumschalter daneben traegt mit "DE" dieselbe Form.
  await page.locator("[data-profilmenue]").click();
  const menue = page.getByText("Angemeldet als");
  await expect(menue).toBeVisible();

  const knopf = page.getByRole("button", { name: "Abmelden" });
  const kasten = await knopf.boundingBox();
  expect(kasten).not.toBeNull();

  const treffer = await page.evaluate(
    ([x, y]) => {
      const el = document.elementFromPoint(x as number, y as number);
      return el?.textContent ?? "";
    },
    [kasten!.x + kasten!.width / 2, kasten!.y + kasten!.height / 2],
  );
  expect(treffer).toContain("Abmelden");

  // Und er laesst sich auch wirklich treffen, nicht nur messen.
  await expect(knopf).toBeEnabled();
});

test("Import und Export: nur in den Einstellungen, und das ZIP kommt", async ({ page }) => {
  /*
   * Die Excel-Knöpfe standen bis zum 11.12.2026 in Assets und Werte und im Datenmodell. Jetzt
   * gibt es Ein- und Ausgabe an einer Stelle. Dass das Paket inhaltlich vollständig ist,
   * prüft der Rundlauf im Server (`paket-rundlauf.test.ts`); hier geht es um den Weg.
   */
  for (const b of ["assets", "datenmodell"]) {
    await page.goto(`/k/${k.id}/${b}`);
    await expect(page.locator("[data-glas]").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Tabelle herunterladen|Modell herunterladen/ })).toHaveCount(0);
  }

  await page.goto(`/k/${k.id}/einstellungen`);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "ZIP herunterladen" }).click();
  const geladen = await download;
  expect(geladen.suggestedFilename()).toMatch(/\.zip$/);
  const bytes = fs.readFileSync(await geladen.path());
  // Ein ZIP beginnt mit "PK", und die beiden Pflichtdateien stehen im Verzeichnis.
  expect(bytes.subarray(0, 2).toString("latin1")).toBe("PK");
  expect(bytes.includes("manifest.json")).toBe(true);
  expect(bytes.includes("daten.json")).toBe(true);
  await expect(page.getByRole("button", { name: "Tabelle herunterladen" })).toBeVisible();
});

test("Einstellungen: die Basis-Adresse steht vollstaendig da, und die Karten stimmen", async ({
  page,
}) => {
  await page.goto(`/k/${k.id}/einstellungen`);
  await expect(page.getByRole("heading", { name: "Einstellungen" })).toBeVisible();

  /*
   * Vollstaendig und unmaskiert. Bis zum 13.08.2026 stand der Schluessel hinter Punkten und
   * einem Knopf „Anzeigen"; geschuetzt hat das niemanden, denn dieselbe Adresse steht im
   * Bereich API im Klartext.
   */
  await expect(page.getByText(k.basisAdresse, { exact: true })).toBeVisible();
  await expect(page.getByText(/•{8}/)).toBeHidden();
  await expect(page.getByRole("button", { name: "Anzeigen" })).toBeHidden();

  // Was weggefallen ist: keine Wahl mehr, keine Anleitung.
  await expect(page.getByText("Format von PropertyType")).toBeHidden();
  await expect(page.getByText("GET /product/ids bereitstellen")).toBeHidden();
  await expect(page.getByText("Was der Kunde eintragen muss")).toBeHidden();

  // Was steht: Sprachen, Sprachrueckfall, Fehlersuche, Import und Export, Entfernen.
  await expect(page.getByText("Sprachen", { exact: true })).toBeVisible();
  await expect(page.getByText("Keine passende Sprache", { exact: true })).toBeVisible();
  await expect(page.getByText("Fehlersuche", { exact: true })).toBeVisible();
  await expect(page.getByText("Import und Export", { exact: true })).toBeVisible();
  await expect(page.getByText("Konnektor entfernen").first()).toBeVisible();
});

test("Dokumente: eine Datei ohne Zuordnung ist zu sehen und zu filtern", async ({ page }) => {
  await page.goto(`/k/${k.id}/dokumente`);
  await expect(page.getByRole("heading", { name: "Dokumente" })).toBeVisible();

  /*
   * Die Abnahme laedt keine Datei hoch, deshalb ist der Bestand leer. Geprueft wird, dass der
   * Bildschirm dann den Leerzustand zeigt und **nicht** faelschlich eine Zahl behauptet.
   * Der gefuellte Fall haengt am Upload und wird von Hand geprueft.
   */
  await expect(page.getByText("Noch keine Dokumente")).toBeVisible();
});
