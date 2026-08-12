import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

/**
 * Browserabnahme der Oberflaeche.
 *
 * Bewusst wenige Pruefungen, dafuer solche, die sich im Vitest nicht nachbilden lassen: das
 * virtualisierte Raster mit seinen mitwandernden Koepfen, der echte Aufruf aus der
 * Aufrufkonsole gegen die oeffentliche API, die Umbenennungswarnung, und der Excel-Weg von
 * der hochgeladenen Datei bis zum uebernommenen Bestand.
 *
 * **Sie laeuft gegen den gebauten Dienst auf 3210, nicht gegen den Vite-Betrieb auf 5283.**
 * Das weicht bewusst vom AXON Editor ab. Der CSP-Fehler in der Aufrufkonsole war nur im
 * gebauten Stand zu sehen, weil erst dort die Sicherheitskopfzeilen greifen; eine Abnahme
 * gegen den Entwicklungsbetrieb haette ihn nie gefunden. Preis: vor jedem Lauf einmal
 * `pnpm build`, dann `node apps/server/dist/index.js` (oder `start.bat`).
 *
 * Drei Projekte statt einem: `einrichtung` meldet sich **einmal** an und legt die Sitzung
 * ab, `oberflaeche` erbt sie. Ohne das sperrte die Abnahme sich nach zwei Durchlaeufen
 * selbst aus, denn der Dienst erlaubt zehn Anmeldungen je Viertelstunde. `anmeldung` laeuft
 * ohne Sitzung, dort ist die Anmeldung selbst der Gegenstand.
 *
 * Beim ersten Lauf einmal `pnpm exec playwright install chromium`.
 *
 * **Was diese Abnahme nicht kann**, und was deshalb weiterhin von Hand geprueft wird:
 * ob die Zuordnung fachlich richtig ist, also ob die Eigenschaften des Kunden auf die
 * richtigen Merkmale seiner DTI zeigen, und ob eine echte DTI-Instanz die Basis-Adresse
 * annimmt. Beides braucht eine Gegenstelle, die hier niemand stellt.
 */

const SITZUNG = fileURLToPath(new URL("./e2e/.auth/sitzung.json", import.meta.url));

export default defineConfig({
  testDir: "./e2e",
  // Ein Dienst, eine SQLite-Datei, ein Bestand je Konnektor: parallele Laeufe wuerden sich
  // gegenseitig den Bestand unter den Fuessen wegziehen.
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3210",
    viewport: { width: 1600, height: 1000 },
    trace: "off",
    /*
     * **Die Sprache wird festgenagelt.** Seit dem 12.08.2026 richtet sich die Oberflaeche
     * nach `navigator.language`, und Chromium meldet ohne diese Zeile `en-US`: die ganze
     * Abnahme liefe auf Englisch und jeder Selektor auf deutschen Text ginge ins Leere, ohne
     * dass am Programm etwas falsch waere. Die englische Fassung prueft `sprache.spec.ts`
     * eigens, dort wird umgeschaltet statt vorausgesetzt.
     */
    locale: "de-DE",
  },
  projects: [
    {
      name: "einrichtung",
      testMatch: /anmeldung\.setup\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "anmeldung",
      testMatch: /anmeldung\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "oberflaeche",
      testIgnore: /anmeldung\.(spec|setup)\.ts/,
      use: { ...devices["Desktop Chrome"], storageState: SITZUNG },
      dependencies: ["einrichtung"],
    },
  ],
});
