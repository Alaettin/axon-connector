import { expect, test as setup } from "@playwright/test";
import { ENV, SITZUNG } from "./umgebung";

/**
 * Meldet sich einmal an und legt die Sitzung ab.
 *
 * Grund: der Dienst begrenzt die Anmeldung auf zehn Versuche je Viertelstunde, und das ist
 * richtig so. Meldete sich jede Pruefung selbst an, sperrte die Abnahme sich nach zwei
 * Durchlaeufen selbst aus, und der naechste rote Lauf haette nichts mit dem Code zu tun.
 *
 * `anmeldung.spec.ts` laeuft bewusst **ohne** diese Sitzung: dort ist die Anmeldung der
 * Gegenstand der Pruefung, kein Vorspiel.
 *
 * Beide Wege herein stehen hier schon, entschieden wird nach `AUTH_MODE` in der `.env` und
 * nicht nach einer Annahme an dieser Stelle. Der OIDC-Zweig ist ungeprueft, solange bei
 * AXON Studio kein Client fuer diesen Dienst eingetragen ist; das ist Phase 5. Er steht
 * trotzdem hier, damit Phase 5 ihn benutzt statt ihn zu schreiben.
 */
setup("anmelden", async ({ page }) => {
  await page.goto("/anmeldung");

  if ((ENV["AUTH_MODE"] ?? "passwort") === "oidc") {
    const mail = ENV["HUB_TEST_EMAIL"];
    const passwort = ENV["HUB_TEST_PASSWORT"];
    if (!mail || !passwort) {
      throw new Error(
        "AUTH_MODE=oidc, aber HUB_TEST_EMAIL oder HUB_TEST_PASSWORT fehlt in der .env. " +
          "Ohne ein Konto beim Hub kann sich die Abnahme nicht anmelden.",
      );
    }
    await page.getByRole("link", { name: /AXON Studio/ }).click();
    // Ab hier steht der Browser beim Hub. Dessen Anmeldung, nicht unsere.
    await page.getByLabel("E-Mail").fill(mail);
    await page.getByLabel("Passwort").fill(passwort);
    await page.getByRole("button", { name: "Anmelden" }).click();

    /*
     * Zwei moegliche Bilder, beide richtig: beim ersten Mal fragt der Hub nach Zustimmung,
     * danach reicht er durch. Eine Abnahme, die den Knopf voraussetzt, ist ab dem zweiten
     * Lauf rot, ohne dass etwas kaputt waere.
     */
    const erlauben = page.getByRole("button", { name: "Erlauben" });
    await Promise.race([
      erlauben.waitFor({ state: "visible", timeout: 20_000 }).catch(() => undefined),
      page.waitForURL(/\/konnektoren/, { timeout: 20_000 }).catch(() => undefined),
    ]);
    if (await erlauben.count()) await erlauben.click();
  } else {
    await page.getByLabel("Benutzername").fill(ENV["AUTH_USERNAME"] ?? "");
    await page.getByLabel("Passwort").fill(ENV["AUTH_PASSWORD"] ?? "");
    await page.getByRole("button", { name: "Anmelden" }).click();
  }

  await page.waitForURL("**/konnektoren", { timeout: 30_000 });
  await page.context().storageState({ path: SITZUNG });
  expect(new URL(page.url()).pathname).toBe("/konnektoren");
});
