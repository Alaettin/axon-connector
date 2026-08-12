import { expect, test } from "@playwright/test";
import { ENV } from "./umgebung";

/**
 * Die Anmeldung selbst, ohne abgelegte Sitzung.
 *
 * Sparsam mit Versuchen: der Dienst laesst zehn je Viertelstunde zu. Deshalb genau **ein**
 * Fehlversuch und **eine** erfolgreiche Anmeldung in dieser Datei, und beides in einer
 * einzigen Pruefung, nicht in dreien.
 */

test.skip(
  (ENV["AUTH_MODE"] ?? "passwort") !== "passwort",
  "Diese Datei prueft das Passwortformular. Im OIDC-Betrieb liegt die Anmeldung beim Hub.",
);

test("die Maske erscheint auch beim direkten Aufruf", async ({ page }) => {
  /*
   * Der Fehler vom 12.08.2026: `/anmeldung` als Lesezeichen aufgerufen zeigte eine leere
   * Karte und in der Fussleiste "Schnittstelle antwortet nicht", obwohl alles lief. Die
   * Maske hing daran, dass eine **andere** Route vorher den Anmeldemodus geladen hatte.
   * Genau dieser Weg wird hier gegangen: direkt hin, ohne Umweg ueber die Wurzel.
   */
  await page.goto("/anmeldung");

  await expect(page.getByLabel("Benutzername")).toBeVisible();
  await expect(page.getByRole("button", { name: "Anmelden" })).toBeVisible();
  await expect(page.getByText("Schnittstelle erreichbar")).toBeVisible();

  // Die AXON-Erscheinung: dunkler Grund und eine Glasflaeche, keine Standardformularseite.
  await expect(page.locator("[data-glas]").first()).toBeVisible();
  const grund = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(grund).not.toBe("rgba(0, 0, 0, 0)");
});

test("ein falsches Passwort nennt den Grund, das richtige fuehrt hinein", async ({ page }) => {
  await page.goto("/anmeldung");

  await page.getByLabel("Benutzername").fill(ENV["AUTH_USERNAME"] ?? "");
  await page.getByLabel("Passwort").fill("garantiert-falsch");
  await page.getByRole("button", { name: "Anmelden" }).click();

  // Eine Meldung, die etwas sagt, und kein stiller Verbleib auf der Seite.
  const meldung = page.getByRole("alert");
  await expect(meldung).toBeVisible();
  await expect(meldung).not.toHaveText("");
  expect(new URL(page.url()).pathname).toBe("/anmeldung");

  await page.getByLabel("Passwort").fill(ENV["AUTH_PASSWORD"] ?? "");
  await page.getByRole("button", { name: "Anmelden" }).click();
  await page.waitForURL("**/konnektoren", { timeout: 15_000 });

  // Neuladen haelt die Sitzung. Ein Cookie, das den Neustart der Seite nicht ueberlebt,
  // waere aus Sicht des Nutzers gar keine Anmeldung.
  await page.reload();
  await expect(page).toHaveURL(/\/konnektoren/);

  /*
   * Abmelden raeumt sie weg: der naechste Aufruf landet wieder auf der Maske.
   *
   * Es liegt seit dem 12.08.2026 im Profilmenue am Avatar, in **beiden** Kopfzeilen gleich.
   * Vorher trug die Konnektorliste einen sichtbaren Knopf und der Avatar daneben tat nichts.
   */
  await page.locator("header button").last().click();
  await expect(page.getByText("Angemeldet als")).toBeVisible();
  await page.getByRole("button", { name: "Abmelden" }).click();
  await page.waitForURL("**/anmeldung", { timeout: 15_000 });
  await page.goto("/konnektoren");
  await expect(page).toHaveURL(/\/anmeldung/);
});
