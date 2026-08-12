import { defineConfig } from "drizzle-kit";

/**
 * Migrationen der Mandanten-DB. Siehe `drizzle.steuer.config.ts` fuer den Grund der
 * Trennung.
 *
 * Diese Migrationen laufen **beim Oeffnen einer Mandantendatei**, nicht beim Start des
 * Dienstes: es gibt beliebig viele Dateien, und beim Start ist unbekannt, welche davon
 * gebraucht werden.
 */
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/schema.mandant.ts",
  out: "./drizzle/mandant",
});
