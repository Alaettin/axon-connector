import { expect, test, type Page } from "@playwright/test";
import { abnahmeName, legeKonnektorAn, leseBlattEin, loescheKonnektor, type Angelegt } from "./hilfen";

/**
 * Das Raster wie Excel (11.12.2026): Auswahl mit Pfeiltasten, Tippen ersetzt, Kopieren und
 * Einfuegen ueber die echte Zwischenablage, Ausfuellen, Rueckgaengig im Entwurf.
 *
 * Kopieren und Einfuegen laufen ueber die Ereignisse des Browsers, ausgeloest von Strg+C und
 * Strg+V, nicht ueber einen nachgestellten Aufruf: gerade ob ein fokussiertes Raster ohne
 * Eingabefeld diese Ereignisse ueberhaupt bekommt, ist die Frage.
 */

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

let k: Angelegt;

test.beforeAll(async ({ playwright }, testInfo) => {
  const anfrage = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
  });
  k = await legeKonnektorAn(anfrage, abnahmeName("raster"));
  await leseBlattEin(anfrage, k.id);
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

const aktiv = (page: Page) => page.locator("[data-zelle][data-aktiv]").first().getAttribute("data-zelle");
const offen = (page: Page, n: number) =>
  expect(page.getByText(n === 1 ? "1 Änderung offen" : `${String(n)} Änderungen offen`)).toBeVisible();

test("Raster wie Excel: waehlen, tippen, einfuegen, kopieren, ausfuellen, zuruecknehmen", async ({
  page,
}) => {
  await page.goto(`/k/${k.id}/assets`);
  await expect(page.getByRole("heading", { name: "Assets und Werte" })).toBeVisible();
  // Eine Sprache, keine Hierarchie, nur Properties: jede Zeile hat je Asset genau ein Feld.
  await page.getByRole("button", { name: "DE", exact: true }).click();
  await page.getByText("Hierarchie", { exact: true }).click();
  await page.getByRole("button", { name: "PROP", exact: true }).click();

  // Der Klick waehlt nur: kein Feld, aber eine aktive Zelle.
  const erste = page.locator("[data-zelle]").first();
  const start = await erste.getAttribute("data-zelle");
  const [p1 = "", a1 = ""] = (start ?? "").split("|");
  await erste.click();
  await expect(page.locator(".zellfeld")).toHaveCount(0);
  expect(await aktiv(page)).toBe(start);

  // Pfeiltasten bewegen die Auswahl, Tippen ersetzt den Inhalt, Enter rueckt nach unten.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  const ziel = (await aktiv(page)) ?? "";
  const [p2 = "", a2 = ""] = ziel.split("|");
  expect(p2).not.toBe(p1);
  expect(a2).not.toBe(a1);
  await page.keyboard.type("Pfeil");
  await page.keyboard.press("Enter");
  await expect(page.locator(`[data-zelle="${ziel}"]`)).toHaveText("Pfeil");
  await offen(page, 1);
  const p3 = ((await aktiv(page)) ?? "").split("|")[0] ?? "";
  expect(p3).not.toBe(p2);

  // Einfuegen eines 2x3-Blocks ab der ersten Zelle, ueber die echte Zwischenablage.
  await page.evaluate(() => navigator.clipboard.writeText("a1\tb1\tc1\r\na2\tb2\tc2\r\n"));
  await erste.click();
  await page.keyboard.press("Control+V");
  await expect(page.locator(`[data-zelle="${start ?? ""}"]`)).toHaveText("a1");
  await expect(page.locator(`[data-zelle="${ziel}"]`)).toHaveText("b2");
  for (const w of ["a1", "b1", "c1", "a2", "b2", "c2"]) {
    await expect(page.locator("[data-zelle]", { hasText: new RegExp(`^${w}$`) })).toHaveCount(1);
  }
  // "Pfeil" lag im Block und ist ueberschrieben: sechs Zellen, sechs Aenderungen.
  await offen(page, 6);

  // Die eingefuegte Flaeche ist ausgewaehlt; Strg+C liefert sie genau so zurueck.
  await page.keyboard.press("Control+C");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "a1\tb1\tc1\r\na2\tb2\tc2",
  );

  // Strg+D: die erste Zeile der Auswahl nach unten, ueber drei Zeilen der ersten Spalte.
  await erste.click();
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Control+D");
  await expect(page.locator(`[data-zelle="${p2}|${a1}|"], [data-zelle="${p2}|${a1}|de"]`)).toHaveText("a1");
  await expect(page.locator(`[data-zelle="${p3}|${a1}|"], [data-zelle="${p3}|${a1}|de"]`)).toHaveText("a1");
  await offen(page, 7);

  // Strg+Z nimmt genau das Ausfuellen zurueck, Strg+Y bringt es wieder, Strg+Z noch einmal.
  await page.keyboard.press("Control+Z");
  await offen(page, 6);
  await expect(page.locator(`[data-zelle="${p2}|${a1}|"], [data-zelle="${p2}|${a1}|de"]`)).toHaveText("a2");
  await page.keyboard.press("Control+Y");
  await offen(page, 7);
  await page.keyboard.press("Control+Z");
  await offen(page, 6);

  // Speichern und neu laden: der Block steht wirklich im Bestand.
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText(/Änderung(en)? offen/)).toBeHidden({ timeout: 15_000 });
  await page.reload();
  await page.getByRole("button", { name: "DE", exact: true }).click();
  await page.getByText("Hierarchie", { exact: true }).click();
  await page.getByRole("button", { name: "PROP", exact: true }).click();
  for (const w of ["a1", "b1", "c1", "a2", "b2", "c2"]) {
    await expect(page.locator("[data-zelle]", { hasText: new RegExp(`^${w}$`) })).toHaveCount(1, {
      timeout: 15_000,
    });
  }

  // Nach dem Speichern gibt es nichts mehr zurueckzunehmen.
  await page.locator("[data-zelle]").first().click();
  await page.keyboard.press("Control+Z");
  await expect(page.getByText(/Änderung(en)? offen/)).toBeHidden();
});
