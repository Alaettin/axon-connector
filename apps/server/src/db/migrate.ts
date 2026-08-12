import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import type { MandantDb, SteuerDb } from "./client.js";

/**
 * Migriert programmatisch.
 *
 * drizzle-kit ist eine devDependency und liegt im Container nicht vor, dort wird nur der
 * erzeugte Ordner mitgeliefert. Die Pfade kommen von aussen, weil sie sich nur vom
 * Einstiegspunkt aus zuverlaessig ausrechnen lassen: `src/index.ts` und das gebuendelte
 * `dist/index.js` liegen beide genau eine Ebene unter `apps/server`, jede andere Datei
 * nicht.
 */
export function migriereSteuer(db: SteuerDb, ordner: string): void {
  migrate(db, { migrationsFolder: ordner });
}

/**
 * **Der Migrationslauf einer Mandantendatei gehoert ins Oeffnen, nicht in den Start des
 * Dienstes.** Es gibt beliebig viele Dateien, und beim Start ist unbekannt, welche davon
 * gebraucht werden. Eine Datei, die heute niemand anfasst, wird beim naechsten Zugriff
 * migriert und nicht bei jedem Neustart mitgeschleppt.
 */
export function migriereMandant(db: MandantDb, ordner: string): void {
  migrate(db, { migrationsFolder: ordner });
}
