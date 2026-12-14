import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { loescheKonnektor } from "./hilfen";

/**
 * Barrierefreiheit nach WCAG 2.1 AA, gemessen mit axe: die Liste und alle sechs Bereiche
 * eines Beispielkonnektors. Gemeldet wird je Seite Regel und Fundstelle, damit ein Fehlschlag
 * ohne zweiten Lauf zu lesen ist.
 */

let id = "";

test.beforeAll(async ({ playwright }, testInfo) => {
  const anfrage = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: testInfo.project.use.storageState,
  });
  const antwort = await anfrage.post("/api/konnektoren/beispiel", {
    data: { name: `Abnahme Zugang ${String(Date.now())}` },
  });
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

async function pruefe(page: Page) {
  const ergebnis = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const befunde = ergebnis.violations.map(
    (v) =>
      `${v.id} (${String(v.nodes.length)}): ${v.nodes[0]?.target.join(" ") ?? ""} ${v.nodes[0]?.failureSummary?.replace(/\s+/g, " ").slice(0, 220) ?? ""}`,
  );
  expect(befunde).toEqual([]);
}

test("Zugang: Konnektorliste", async ({ page }) => {
  await page.goto("/konnektoren");
  await expect(page.getByRole("heading", { name: "Konnektoren" })).toBeVisible();
  await pruefe(page);
});

for (const [pfad, titel] of [
  ["assets", "Assets und Werte"],
  ["datenmodell", "Datenmodell"],
  ["dokumente", "Dokumente"],
  ["api", "API"],
  ["monitoring", "Monitoring"],
  ["einstellungen", "Einstellungen"],
] as const) {
  test(`Zugang: ${titel}`, async ({ page }) => {
    await page.goto(`/k/${id}/${pfad}`);
    await expect(page.getByRole("heading", { name: titel, exact: true }).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    await pruefe(page);
  });
}
