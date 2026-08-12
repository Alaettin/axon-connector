import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Database, { type Database as SqliteDatabase } from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as steuerSchema from "./schema.steuer.js";
import * as mandantSchema from "./schema.mandant.js";

export type SteuerDb = BetterSQLite3Database<typeof steuerSchema>;
export type MandantDb = BetterSQLite3Database<typeof mandantSchema>;

/**
 * Oeffnet eine SQLite-Datei und setzt die PRAGMAs, auf die sich der Rest verlaesst.
 *
 * `foreign_keys` ist in SQLite **je Verbindung** aus. Ohne dieses PRAGMA greift kein
 * ON DELETE CASCADE, und ein geloeschter Mandant liesse seine Konnektoren als Waisen
 * zurueck.
 *
 * `journal_mode = WAL` ist der Grund, warum ein Import von 5000 Assets die Leser nicht
 * aufhaelt: ein Schreiber, beliebig viele Leser. Der Schreiblock ist damit mandantenlokal,
 * weil jeder Mandant seine eigene Datei hat.
 */
function oeffne(pfad: string): SqliteDatabase {
  mkdirSync(dirname(pfad), { recursive: true });
  const sqlite = new Database(pfad);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("synchronous = NORMAL");
  return sqlite;
}

export function oeffneSteuerDb(pfad: string): { db: SteuerDb; sqlite: SqliteDatabase } {
  const sqlite = oeffne(pfad);
  return { db: drizzle(sqlite, { schema: steuerSchema }), sqlite };
}

export function oeffneMandantDb(pfad: string): { db: MandantDb; sqlite: SqliteDatabase } {
  const sqlite = oeffne(pfad);
  return { db: drizzle(sqlite, { schema: mandantSchema }), sqlite };
}
