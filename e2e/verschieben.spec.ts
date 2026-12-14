import { expect, test, type Locator, type Page } from "@playwright/test";
import { abnahmeName, legeKonnektorAn, loescheKonnektor, type Angelegt } from "./hilfen";

/**
 * Spalten und Zeilen verschieben, Assets löschen (Rückmeldung vom 11.12.2026).
 *
 * Jeder Fall geht über ein Neuladen: die Reihenfolge lebt im Dienst (`sortierung`), und ein
 * Raster, das nur lokal umsortiert, sähe vor dem Neuladen genauso richtig aus.
 */

let k: Angelegt;

/*
 * Breit genug, dass alle drei Spalten ganz in der Karte stehen. Bei 1280 ragt die dritte über
 * den rechten Rand, und ein Ziel dort liegt außerhalb jeder Ablagefläche: kein `drop`.
 */
test.use({ viewport: { width: 1600, height: 900 } });

test.beforeEach(async ({ playwright }, testInfo) => {
  const anfrage = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
  });
  k = await legeKonnektorAn(anfrage, abnahmeName("verschieben"));
  const gesetzt = await anfrage.post(`/api/konnektoren/${k.id}/aenderungen`, {
    data: {
      aenderungen: [
        { art: "item-neu", itemId: "A-1" },
        { art: "item-neu", itemId: "A-2" },
        { art: "item-neu", itemId: "A-3" },
        { art: "eigenschaft-neu", propertyId: "P1" },
        { art: "eigenschaft-neu", propertyId: "P2" },
        { art: "eigenschaft-neu", propertyId: "P3" },
      ],
    },
  });
  expect(gesetzt.ok()).toBe(true);
  await anfrage.dispose();
});

test.afterEach(async ({ playwright }, testInfo) => {
  const anfrage = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
  });
  await loescheKonnektor(anfrage, k.id);
  await anfrage.dispose();
});

async function assets(page: Page): Promise<(string | null)[]> {
  const zellen = page.locator(".kopfzelle[data-asset]");
  const n = await zellen.count();
  return await Promise.all(
    Array.from({ length: n }, (_, i) => zellen.nth(i).getAttribute("data-asset")),
  );
}

async function kennungen(page: Page): Promise<string[]> {
  return await page.locator("[data-kennung]").allTextContents();
}

/**
 * Zieht über die Maus statt `dragTo`: mehrere Zwischenschritte, damit `dragover` öfter als
 * einmal kommt, wie bei einer echten Hand.
 */
async function ziehe(page: Page, griff: Locator, ziel: { x: number; y: number }) {
  await griff.hover();
  await page.mouse.down();
  await page.mouse.move(ziel.x, ziel.y, { steps: 8 });
  await expect(page.locator("[data-einfuegelinie]")).toBeVisible();
  await page.mouse.up();
}

async function oeffneAssets(page: Page) {
  await page.goto(`/k/${k.id}/assets`);
  await expect(page.locator(".kopfzelle[data-asset]")).toHaveCount(3);
}

test("Asset über das Menü der Kopfzelle löschen", async ({ page }) => {
  await oeffneAssets(page);
  await page.getByRole("button", { name: "Aktionen für „A-2\"" }).click();
  await page.getByRole("menuitem", { name: "Asset entfernen" }).click();
  await page.getByRole("button", { name: "Entfernen", exact: true }).click();
  await expect(page.locator(".kopfzelle[data-asset]")).toHaveCount(2);
  await page.reload();
  await expect(page.locator(".kopfzelle[data-asset]")).toHaveCount(2);
  expect(await assets(page)).toEqual(["A-1", "A-3"]);
});

test("Spalte per Drag and Drop ans Ende ziehen", async ({ page }) => {
  await oeffneAssets(page);
  const ziel = await page.locator('.kopfzelle[data-asset="A-3"]').boundingBox();
  if (ziel === null) throw new Error("Kopfzelle A-3 fehlt");
  await ziehe(page, page.locator('.kopfzelle[data-asset="A-1"] .griff'), {
    x: ziel.x + ziel.width - 4,
    y: ziel.y + ziel.height / 2,
  });
  await expect.poll(() => assets(page)).toEqual(["A-2", "A-3", "A-1"]);
  await page.reload();
  await expect(page.locator(".kopfzelle[data-asset]")).toHaveCount(3);
  expect(await assets(page)).toEqual(["A-2", "A-3", "A-1"]);
});

test("Spalte über das Menü nach links und rechts", async ({ page }) => {
  await oeffneAssets(page);
  // Ganz links gibt es kein Links.
  await page.getByRole("button", { name: "Aktionen für „A-1\"" }).click();
  await expect(page.getByRole("menuitem", { name: "Nach links" })).toBeDisabled();
  await page.getByRole("menuitem", { name: "Nach rechts" }).click();
  await expect.poll(() => assets(page)).toEqual(["A-2", "A-1", "A-3"]);
  await page.getByRole("button", { name: "Aktionen für „A-3\"" }).click();
  await page.getByRole("menuitem", { name: "Nach links" }).click();
  await expect.poll(() => assets(page)).toEqual(["A-2", "A-3", "A-1"]);
  await page.reload();
  await expect(page.locator(".kopfzelle[data-asset]")).toHaveCount(3);
  expect(await assets(page)).toEqual(["A-2", "A-3", "A-1"]);
});

test("Zeile im Datenmodell per Drag and Drop und per Menü verschieben", async ({ page }) => {
  await page.goto(`/k/${k.id}/datenmodell`);
  await expect(page.locator("[data-kennung]")).toHaveCount(3);

  /*
   * P1 hinter P3 ziehen: in die untere Hälfte der letzten Zeile. Nicht an den Anfang: eine
   * Fuge, die aus einer Nullkoordinate entsteht, landete genau dort und machte den Fall grün.
   */
  const letzte = await page.locator("[data-zeile]").nth(2).boundingBox();
  if (letzte === null) throw new Error("Zeile fehlt");
  await ziehe(page, page.locator("[data-zeile]").first().locator(".griff"), {
    x: letzte.x + 300,
    y: letzte.y + letzte.height - 4,
  });
  await expect.poll(() => kennungen(page)).toEqual(["P2", "P3", "P1"]);

  await page.getByRole("button", { name: "Aktionen für „P2\"" }).click();
  await page.getByRole("menuitem", { name: "Nach unten" }).click();
  await expect.poll(() => kennungen(page)).toEqual(["P3", "P2", "P1"]);

  await page.reload();
  await expect(page.locator("[data-kennung]")).toHaveCount(3);
  expect(await kennungen(page)).toEqual(["P3", "P2", "P1"]);
});

test("Mit einer ungespeicherten neuen Zeile ist Verschieben gesperrt", async ({ page }) => {
  await page.goto(`/k/${k.id}/datenmodell`);
  await expect(page.locator("[data-kennung]")).toHaveCount(3);
  await expect(page.locator(".griff[data-gesperrt]")).toHaveCount(0);

  await page.getByTitle("Eigenschaft hier einfügen").first().click();
  await expect(page.locator(".griff[data-gesperrt]")).toHaveCount(4);
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Aktionen für „P2\"" }).click();
  await expect(page.getByRole("menuitem", { name: "Nach oben" })).toBeDisabled();
  await expect(page.getByRole("menuitem", { name: "Nach unten" })).toBeDisabled();
});

test("Zeile im Datenmodell über das Menü entfernen, wirksam mit Speichern", async ({ page }) => {
  await page.goto(`/k/${k.id}/datenmodell`);
  await expect(page.locator("[data-kennung]")).toHaveCount(3);
  await page.getByRole("button", { name: "Aktionen für „P2\"" }).click();
  await page.getByRole("menuitem", { name: "Eigenschaft entfernen" }).click();
  await page.getByRole("button", { name: "Entfernen", exact: true }).click();
  await expect.poll(() => kennungen(page)).toEqual(["P1", "P3"]);
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByText("Gespeichert")).toBeVisible();
  await page.reload();
  await expect(page.locator("[data-kennung]")).toHaveCount(2);
  expect(await kennungen(page)).toEqual(["P1", "P3"]);
});
