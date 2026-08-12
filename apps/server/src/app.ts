import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance } from "fastify";
import type { Database as SqliteDatabase } from "better-sqlite3";
import { DateisystemAblage } from "./ablage/dateisystem.js";
import { installAuth } from "./auth/plugin.js";
import { oeffneSteuerDb } from "./db/client.js";
import { Mandantenspeicher } from "./db/mandanten.js";
import { migriereSteuer } from "./db/migrate.js";
import type { ServerEnv } from "./env.js";
import { registerErrorHandler } from "./errors.js";
import type { Kontext } from "./kontext.js";
import { konnektorApiRoutes } from "./konnektorapi/plugin.js";
import { authRoutes } from "./routes/auth.js";
import { healthRoutes } from "./routes/health.js";
import { konnektorRoutes } from "./routes/konnektoren.js";
import { frontendVorhanden, statischeDateien } from "./routes/statisch.js";
import { installiereSicherheitskopfzeilen } from "./sicherheitskopfzeilen.js";

export interface GebauterServer {
  readonly app: FastifyInstance;
  readonly ctx: Kontext;
  readonly close: () => Promise<void>;
}

export interface Migrationsordner {
  readonly steuer: string;
  readonly mandant: string;
}

/**
 * Baut die Instanz, **ohne zu lauschen**. Das Lauschen liegt allein in `index.ts`, damit
 * Tests ueber `app.inject()` ohne Port und ohne Netzwerk laufen koennen.
 */
export async function buildServer(
  env: ServerEnv,
  migrationen: Migrationsordner,
  frontendOrdner?: string,
): Promise<GebauterServer> {
  const { db: steuer, sqlite } = oeffneSteuerDb(env.steuerDbPfad);
  migriereSteuer(steuer, migrationen.steuer);

  const app = Fastify({
    logger: {
      level: env.logLevel,
      redact: ["req.headers.cookie", "req.headers.authorization"],
    },
    /*
     * Genau **ein** vertrauter Sprung, nicht `true`.
     *
     * Ohne trustProxy saehe die Ratenbegrenzung hinter einem Rand nur dessen IP und
     * sperrte beim ersten Fehlversuch alle aus. Mit `true` aber vertraut Fastify jedem
     * Eintrag in `X-Forwarded-For`, und weil `req.ip` der Schluessel jeder Grenze ist,
     * liesse sich mit einer gefaelschten Kopfzeile jede Ratenbegrenzung frei drehen.
     */
    trustProxy: 1,
    bodyLimit: 64 * 1024 * 1024,
  });

  const ctx: Kontext = {
    env,
    steuer,
    // Der Migrationslauf einer Mandantendatei steckt in `hole`, nicht hier: es gibt
    // beliebig viele Dateien, und beim Start ist unbekannt, welche gebraucht werden.
    // Dort haengt auch der Aufraeumlauf fuer das Abrufprotokoll; er meldet ins Log des
    // Dienstes, deshalb wird der Speicher erst nach `app` gebaut.
    mandanten: new Mandantenspeicher(env.mandantenDir, migrationen.mandant, (text) => {
      app.log.info(text);
    }),
    ablage: new DateisystemAblage(env.ablageDir),
  };

  // Der SPA-Rueckfall haengt am 404-Handler, und den gibt es nur einmal je Instanz.
  const hatFrontend = frontendOrdner !== undefined && frontendVorhanden(frontendOrdner);
  registerErrorHandler(app, hatFrontend);
  installiereSicherheitskopfzeilen(app, env.production);
  await installAuth(app, env);
  await app.register(multipart, { limits: { fileSize: env.maxUploadBytes, files: 1 } });
  /*
   * Einmal hier, nicht in den Routendateien. `@fastify/rate-limit` traegt sich immer in
   * die Wurzel ein, auch aus einem gekapselten Geltungsbereich heraus, und ein zweites Mal
   * scheitert an "already present". Ausserdem sieht sein onRoute-Haken nur Routen, die
   * **danach** angemeldet werden, es muss also vor allen stehen, die `config.rateLimit`
   * setzen. `global: false` heisst: es gilt nur, wo es dransteht.
   */
  await app.register(rateLimit, { global: false });

  healthRoutes(app, ctx);
  authRoutes(app, ctx);
  konnektorRoutes(app, ctx);
  // Die oeffentliche API. Eigener Geltungsbereich mit eigenem Fehlerhandler: sie antwortet
  // mit `Result`, die Verwaltung mit `{code, message}`.
  konnektorApiRoutes(app, ctx);

  // Zuletzt, damit keine API-Route verdeckt wird.
  if (hatFrontend) await statischeDateien(app, frontendOrdner as string);
  else app.log.info("kein gebautes Frontend gefunden, Server laeuft als reine API");

  return {
    app,
    ctx,
    close: async () => {
      await app.close();
      ctx.mandanten.schliesseAlle();
      (sqlite as SqliteDatabase).close();
    },
  };
}
