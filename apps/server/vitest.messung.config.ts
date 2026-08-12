import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

/**
 * Nur die Messungen.
 *
 * Eine eigene Datei statt `--include` auf der Kommandozeile: Vitest 4 kennt den Schalter
 * nicht mehr, und ein Skript, das an einer neuen Hauptfassung still zerbricht, waere genau
 * die Art von Falle, die man erst Monate spaeter bemerkt.
 */

const { version } = JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8")) as {
  version: string;
};

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  test: {
    environment: "node",
    include: ["test/**/*.messung.ts"],
    fileParallelism: false,
    /*
     * Die Zahlen sind der ganze Zweck dieses Laufs.
     *
     * Vitest faengt `console.log` aus den Testdateien ab und haelt es zurueck, wenn die
     * Ausgabe kein Terminal ist. Der erste Lauf dauerte vier Minuten und meldete danach
     * nichts als "1 passed": eine Messung, deren Ergebnis niemand sieht, ist keine.
     */
    disableConsoleIntercept: true,
  },
});
