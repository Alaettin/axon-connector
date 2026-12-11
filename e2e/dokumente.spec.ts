import { expect, test, type JSHandle, type Page } from "@playwright/test";
import { abnahmeName, legeKonnektorAn, loescheKonnektor, type Angelegt } from "./hilfen";

/**
 * Dokumente als Kacheln, hochgeladen per Ziehen (11.12.2026).
 *
 * Das Ziehen aus dem Dateimanager laesst sich in Playwright nicht ausloesen; nachgestellt
 * werden die Ereignisse, die der Browser dabei schickt, mit einem echten `DataTransfer`.
 */

let k: Angelegt;

test.beforeAll(async ({ playwright }, testInfo) => {
  const anfrage = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
  });
  k = await legeKonnektorAn(anfrage, abnahmeName("dokumente"));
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

/** Ein Bild (echtes PNG aus einer Leinwand) und ein PDF, wie aus dem Dateimanager gezogen. */
async function gezogeneDateien(page: Page): Promise<JSHandle<DataTransfer>> {
  return page.evaluateHandle(async () => {
    const leinwand = document.createElement("canvas");
    leinwand.width = 40;
    leinwand.height = 30;
    const g = leinwand.getContext("2d");
    if (g === null) throw new Error("keine Leinwand");
    g.fillStyle = "#00a587";
    g.fillRect(0, 0, 40, 30);
    const png = await new Promise<Blob>((fertig) => {
      leinwand.toBlob((b) => {
        if (b !== null) fertig(b);
      }, "image/png");
    });
    const dt = new DataTransfer();
    dt.items.add(new File([png], "vorschau.png", { type: "image/png" }));
    dt.items.add(new File(["%PDF-1.4\n%%EOF\n"], "datenblatt.pdf", { type: "application/pdf" }));
    return dt;
  });
}

test("Dateien per Ziehen ablegen: Kacheln mit Vorschau, Dateiblatt, Entfernen", async ({ page }) => {
  await page.goto(`/k/${k.id}/dokumente`);
  await expect(page.getByText("Noch keine Dokumente")).toBeVisible();

  const dt = await gezogeneDateien(page);
  await page.dispatchEvent(".dokumente", "dragenter", { dataTransfer: dt });
  await expect(page.getByText("Dateien hier ablegen")).toBeVisible();
  await page.dispatchEvent(".dokumente", "dragover", { dataTransfer: dt });
  await page.dispatchEvent(".dokumente", "drop", { dataTransfer: dt });
  await expect(page.getByText("Dateien hier ablegen")).toBeHidden();

  // Beide Dateien stehen als Kachel da, beide noch ohne Zuordnung.
  const bild = page.locator(".kachel", { hasText: "vorschau.png" });
  const pdf = page.locator(".kachel", { hasText: "datenblatt.pdf" });
  await expect(bild).toBeVisible({ timeout: 15_000 });
  await expect(pdf).toBeVisible();
  await expect(page.locator(".kachel .kachel-offen")).toHaveCount(2);

  // Das Bild zeigt sich selbst, das PDF sein Dateisymbol.
  await expect
    .poll(() => bild.locator("img").evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBe(40);
  await expect(pdf.locator(".dateisymbol-marke")).toHaveText("PDF");

  // Die zuletzt hochgeladene Datei ist gewaehlt, ihr Dateiblatt steht rechts.
  const blatt = page.getByRole("complementary", { name: "Dateiblatt" });
  await expect(blatt.getByText("datenblatt.pdf")).toBeVisible();
  await expect(blatt.getByText("Noch keinem Datenpunkt zugeordnet", { exact: false })).toBeVisible();

  // Ein Klick auf die andere Kachel wechselt das Blatt, ein zweiter schliesst es.
  await bild.click();
  await expect(blatt.getByText("vorschau.png")).toBeVisible();
  await bild.click();
  await expect(blatt).toBeHidden();

  // Entfernen ueber das Menue der Kachel; der Menueklick waehlt die Kachel nicht mit.
  await pdf.getByRole("button", { name: "Aktionen für datenblatt.pdf" }).click();
  await page.getByRole("menuitem", { name: "Entfernen" }).click();
  await expect(blatt).toBeHidden();
  await page.getByRole("button", { name: "Entfernen", exact: true }).last().click();
  await expect(pdf).toBeHidden({ timeout: 15_000 });
  await expect(bild).toBeVisible();
});
