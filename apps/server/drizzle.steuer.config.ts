import { defineConfig } from "drizzle-kit";

/**
 * Migrationen der Steuer-DB (`pnpm --filter @axon-connector/server migrationen`).
 *
 * Zwei Konfigurationen, weil es zwei voneinander unabhaengige Schemata gibt: die eine
 * Steuer-DB und die vielen Mandanten-DBs. Sie haben getrennte Migrationsordner und
 * getrennte Journale, sonst wuerde eine Aenderung am Mandantenschema die Steuer-DB
 * mitzaehlen und umgekehrt.
 *
 * Angewendet werden beide programmatisch, drizzle-kit liegt im Container nicht vor.
 */
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/schema.steuer.ts",
  out: "./drizzle/steuer",
});
