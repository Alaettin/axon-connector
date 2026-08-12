import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { buildServer, type Migrationsordner } from "../../src/app.js";
import { readEnv, type ServerEnv } from "../../src/env.js";
import type { Kontext } from "../../src/kontext.js";

/**
 * Ein Server je Test, auf einem eigenen Wegwerfverzeichnis.
 *
 * Ueber `app.inject()` statt eines Ports: kein Netzwerk, keine Belegung, und zwei Tests
 * koennen sich nicht ins Gehege kommen.
 */

export const MIGRATIONEN: Migrationsordner = {
  steuer: fileURLToPath(new URL("../../drizzle/steuer", import.meta.url)),
  mandant: fileURLToPath(new URL("../../drizzle/mandant", import.meta.url)),
};

export const BENUTZER = "pruefer";
export const PASSWORT = "geheim-genug-fuer-den-test";

export interface Pruefstand {
  readonly app: FastifyInstance;
  readonly ctx: Kontext;
  readonly env: ServerEnv;
  readonly dataDir: string;
  /** Meldet an und gibt den Cookie-Kopf fuer weitere Aufrufe zurueck. */
  anmelden: () => Promise<string>;
  close: () => Promise<void>;
}

export async function baueEinen(zusatz: Record<string, string> = {}): Promise<Pruefstand> {
  const dataDir = mkdtempSync(join(tmpdir(), "axon-connector-test-"));
  const env = readEnv({
    DATA_DIR: dataDir,
    AUTH_MODE: "passwort",
    AUTH_USERNAME: BENUTZER,
    AUTH_PASSWORD: PASSWORT,
    SESSION_SECRET: "test-geheimnis-mit-mehr-als-32-zeichen-laenge",
    LOG_LEVEL: "silent",
    ...zusatz,
  });

  const { app, ctx, close } = await buildServer(env, MIGRATIONEN);
  await app.ready();

  return {
    app,
    ctx,
    env,
    dataDir,
    anmelden: async () => {
      const antwort = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { benutzer: BENUTZER, passwort: PASSWORT },
      });
      const kekse = antwort.cookies.map((k) => `${k.name}=${k.value}`).join("; ");
      if (kekse === "") throw new Error(`Anmeldung lieferte kein Cookie: ${antwort.body}`);
      return kekse;
    },
    close: async () => {
      await close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}
