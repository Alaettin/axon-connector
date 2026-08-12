import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";

import pkg from "./package.json" with { type: "json" };
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  // Die Fassung steht in genau einer Datei und wird von dort durchgereicht. Ein Import der
  // package.json im Komponentencode wuerde die ganze Abhaengigkeitsliste mitbuendeln.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  plugins: [react(), tailwindcss()],
  build: {
    target: "es2022",
  },
  server: {
    // 5283 und 3210 stehen bewusst neben dem AXON Editor (5273 und 3200), damit beide
    // gleichzeitig laufen koennen.
    port: 5283,
    proxy: {
      "/api": {
        target: "http://localhost:3210",
        changeOrigin: true,
      },
      /*
       * Die oeffentliche Konnektor-API muss hier ebenso durch.
       *
       * Ohne diese Zeile fing der SPA-Rueckfall `/c/...` ab und lieferte die eigene
       * HTML-Seite. Die Aufrufkonsole im Bereich API ruft ueber die **eigene** Herkunft auf,
       * also im Entwicklungsbetrieb ueber 5283: sie bekam ein `<!doctype html>` als
       * vermeintliche Antwort der Schnittstelle. Gefunden am 12.08.2026, indem der Befehl aus
       * der Kundenanleitung wirklich ausgefuehrt wurde.
       */
      "/c": {
        target: "http://localhost:3210",
        changeOrigin: true,
      },
    },
  },
});
