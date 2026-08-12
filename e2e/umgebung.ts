import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Die `.env` des Dienstes, so gelesen wie sie ist.
 *
 * Die Abnahme meldet sich mit **denselben** Zugangsdaten an, mit denen der laufende Dienst
 * arbeitet. Zwei Quellen fuer dasselbe Passwort waeren eine Zeitbombe: eine Aenderung an der
 * einen Stelle macht die Abnahme rot, ohne dass am Programm etwas falsch ist.
 */
export const ENV: Readonly<Record<string, string>> = Object.fromEntries(
  readFileSync(fileURLToPath(new URL("../.env", import.meta.url)), "utf8")
    .split(/\r?\n/)
    .filter((zeile) => zeile.includes("=") && !zeile.trimStart().startsWith("#"))
    .map((zeile) => [
      zeile.slice(0, zeile.indexOf("=")).trim(),
      zeile.slice(zeile.indexOf("=") + 1).trim(),
    ]),
);

export const SITZUNG = fileURLToPath(new URL("./.auth/sitzung.json", import.meta.url));

/** Die anonymisierte Kundendatei, dieselbe, gegen die auch die Vitest-Laeufe messen. */
export const BLATT = fileURLToPath(
  new URL("../apps/server/test/fixtures/blatt.xlsx", import.meta.url),
);
