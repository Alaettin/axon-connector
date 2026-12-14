import { expect, test } from "@playwright/test";
import { loescheKonnektor } from "./hilfen";

/**
 * Die Konnektorliste als Einstieg: anlegen per Dialog, umbenennen, Beispiel, entfernen.
 *
 * Angelegt wird hier bewusst über die Oberfläche, denn das Anlegen ist der Gegenstand.
 * Aufgeräumt wird über die Schnittstelle, auch wenn ein Schritt scheitert.
 */

const angelegt: string[] = [];

test.afterAll(async ({ playwright }, testInfo) => {
  const anfrage = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
  });
  for (const id of angelegt) await loescheKonnektor(anfrage, id);
  await anfrage.dispose();
});

test("Liste: ein Name mit Leerzeichen wird angelegt, umbenannt und entfernt", async ({ page }) => {
  const stempel = String(Date.now());
  const name = `Abnahme Pumpen Süd ${stempel}`;

  await page.goto("/konnektoren");
  await page.getByRole("button", { name: "Neuer Konnektor" }).click();
  const dialog = page.getByRole("dialog", { name: "Neuer Konnektor" });
  await dialog.getByRole("textbox", { name: "Name" }).fill(name);
  // Die Vorschau zeigt das Kürzel, das der Server ableitet.
  await expect(dialog.getByText(`…/abnahme-pumpen-sued-${stempel}/`)).toBeVisible();
  await dialog.getByRole("button", { name: "Anlegen", exact: true }).click();

  await page.waitForURL("**/k/*/assets", { timeout: 15_000 });
  const id = /\/k\/([^/]+)\/assets/.exec(page.url())?.[1] ?? "";
  angelegt.push(id);
  await expect(page.getByText(name).first()).toBeVisible();

  // Umbenennen ändert den Namen, nicht die Adresse.
  await page.goto(`/k/${id}/einstellungen`);
  const adresse = await page.getByText(`/abnahme-pumpen-sued-${stempel}`).first().textContent();
  const feld = page.getByRole("textbox", { name: "Name" });
  await feld.fill(`${name} neu`);
  await page.getByRole("button", { name: "Speichern" }).first().click();
  await expect(page).toHaveTitle(new RegExp(`${name} neu`));
  // Der Verlauf hält fest, wer umbenannt hat.
  await expect(page.getByText(`Umbenannt von „${name}“ in „${name} neu“`)).toBeVisible();
  await expect(page.getByText(`/abnahme-pumpen-sued-${stempel}`).first()).toHaveText(adresse ?? "");

  // Entfernen aus der Liste.
  await page.goto("/konnektoren");
  await page.getByRole("button", { name: `Aktionen für „${name} neu"` }).click();
  await page.getByRole("menuitem", { name: "Entfernen" }).click();
  await page.getByRole("button", { name: "Entfernen", exact: true }).last().click();
  await expect(page.getByText(`${name} neu`, { exact: true })).toHaveCount(0);

  // Aus dem Papierkorb zurück, mit derselben Adresse.
  await page.getByRole("button", { name: /^Papierkorb \(\d+\)$/ }).click();
  const korb = page.getByRole("dialog", { name: "Papierkorb" });
  const eintrag = korb.locator("div", { hasText: `${name} neu` }).last();
  await eintrag.getByRole("button", { name: "Wiederherstellen" }).click();
  await expect(page.getByText(`${name} neu`, { exact: true })).toBeVisible();
  await expect(page.getByText(adresse ?? "").first()).toBeVisible();

  // Und endgültig: zweimal klicken, der erste Klick fragt nach.
  await page.getByRole("button", { name: `Aktionen für „${name} neu"` }).click();
  await page.getByRole("menuitem", { name: "Entfernen" }).click();
  await page.getByRole("button", { name: "Entfernen", exact: true }).last().click();
  await page.getByRole("button", { name: /^Papierkorb \(\d+\)$/ }).click();
  const zeile = korb.locator("div", { hasText: `${name} neu` }).last();
  await zeile.getByRole("button", { name: "Endgültig löschen" }).click();
  await zeile.getByRole("button", { name: "Wirklich löschen?" }).click();
  await expect(korb.getByText(`${name} neu`)).toHaveCount(0);
});

test("Liste: das Beispiel führt in einen fertigen Konnektor", async ({ page }) => {
  await page.goto("/konnektoren");
  await page.getByRole("button", { name: "Neuer Konnektor" }).click();
  await page
    .getByRole("dialog", { name: "Neuer Konnektor" })
    .getByRole("button", { name: "Beispiel anlegen" })
    .click();

  await page.waitForURL("**/k/*/assets", { timeout: 15_000 });
  angelegt.push(/\/k\/([^/]+)\/assets/.exec(page.url())?.[1] ?? "");
  await expect(page.getByText("SM-1000-001", { exact: true }).first()).toBeVisible();
  // Datenmodell und Assets stehen, der erste Abruf fehlt noch.
  const start = page.getByRole("navigation", { name: "Erste Schritte" });
  await expect(start.getByText("2 von 3")).toBeVisible();
  await start.getByRole("button", { name: "Erste Schritte ausblenden" }).click();
  await expect(start).toHaveCount(0);
});

test("Raster: ein Hinweis springt zur betroffenen Spalte", async ({ page, playwright }, testInfo) => {
  const anfrage = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
  });
  const antwort = await anfrage.post("/api/konnektoren/beispiel", {
    data: { name: `Abnahme Hinweise ${String(Date.now())}` },
  });
  const k = (await antwort.json()) as { id: string };
  angelegt.push(k.id);
  await anfrage.post(`/api/konnektoren/${k.id}/aenderungen`, {
    data: { aenderungen: [{ art: "item-neu", itemId: "LEER-001" }] },
  });
  await anfrage.dispose();

  await page.goto(`/k/${k.id}/assets`);
  await page.getByRole("button", { name: "1 Hinweis" }).click();
  await expect(page.getByText("1 Asset ohne Werte")).toBeVisible();
  await page.locator(".hinweis-zeile", { hasText: "LEER-001" }).click();
  await expect(page.getByText("1 Asset ohne Werte")).toHaveCount(0);
  await expect(page.getByText("LEER-001", { exact: true }).first()).toBeInViewport();
});

test("ZIP: herunterladen und als neuen Konnektor wieder einlesen", async ({
  page,
  playwright,
}, testInfo) => {
  const anfrage = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
  });
  const name = `Abnahme ZIP ${String(Date.now())}`;
  const k = (await (await anfrage.post("/api/konnektoren/beispiel", { data: { name } })).json()) as {
    id: string;
  };
  angelegt.push(k.id);
  await anfrage.dispose();

  await page.goto(`/k/${k.id}/einstellungen`);
  const laden = page.waitForEvent("download");
  await page.getByRole("button", { name: "ZIP herunterladen" }).click();
  const datei = testInfo.outputPath("paket.zip");
  await (await laden).saveAs(datei);

  await page.goto("/konnektoren");
  await page.locator('input[type="file"][accept=".zip"]').setInputFiles(datei);
  await page.waitForURL((url) => url.pathname.endsWith("/assets") && !url.pathname.includes(k.id), {
    timeout: 15_000,
  });
  angelegt.push(/\/k\/([^/]+)\/assets/.exec(page.url())?.[1] ?? "");
  // Derselbe Name ist vergeben, also kommt die Kopie mit Nummer, und mit allen Daten.
  await expect(page.getByRole("button", { name: `${name} (2)` })).toBeVisible();
  await expect(page.getByText("SM-1000-001", { exact: true }).first()).toBeVisible();
});
