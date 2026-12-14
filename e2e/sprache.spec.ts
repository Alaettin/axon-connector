import { expect, test } from "@playwright/test";
import { loescheKonnektor } from "./hilfen";

/**
 * Die englische Oberfläche. Die übrige Abnahme läuft auf Deutsch; hier wird umgeschaltet,
 * nicht vorausgesetzt, und geprüft, dass Liste, Bereiche, Fehlermeldungen des Dienstes und
 * die Startleiste die Sprache wechseln.
 */

let id = "";
let name = "";

test.beforeAll(async ({ playwright }, testInfo) => {
  const anfrage = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
  });
  name = `Abnahme Sprache ${String(Date.now())}`;
  const antwort = await anfrage.post("/api/konnektoren/beispiel", { data: { name } });
  id = ((await antwort.json()) as { id: string }).id;
  await anfrage.dispose();
});

test.afterAll(async ({ playwright }, testInfo) => {
  const anfrage = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
  });
  await loescheKonnektor(anfrage, id);
  await anfrage.dispose();
});

test("Sprache: umschalten auf Englisch und zurück", async ({ page }) => {
  await page.goto("/konnektoren");
  await expect(page.getByRole("heading", { name: "Konnektoren" })).toBeVisible();

  await page.getByRole("button", { name: /^DE: / }).click();
  await expect(page.getByRole("heading", { name: "Connectors" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New connector" })).toBeVisible();
  await expect(page).toHaveTitle(/^Connectors · AXON Connector$/);

  // Eine Fehlermeldung des Dienstes kommt ebenfalls auf Englisch.
  await page.getByRole("button", { name: "New connector" }).click();
  const dialog = page.getByRole("dialog", { name: "New connector" });
  await dialog.getByRole("textbox", { name: "Name" }).fill(name);
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("This name already exists.");
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await page.goto(`/k/${id}/assets`);
  await expect(page.getByRole("heading", { name: "Assets and values" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Getting started" })).toBeVisible();
  for (const reiter of ["Data model", "Documents", "Monitoring", "Settings"]) {
    await expect(page.getByRole("link", { name: reiter, exact: true })).toBeVisible();
  }

  // Die Wahl bleibt über ein Neuladen erhalten, und zurück geht es genauso.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Assets and values" })).toBeVisible();
  await page.getByRole("button", { name: /^EN: / }).click();
  await expect(page.getByRole("heading", { name: "Assets und Werte" })).toBeVisible();
});
