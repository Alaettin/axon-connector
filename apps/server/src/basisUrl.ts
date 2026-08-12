import type { FastifyRequest } from "fastify";
import type { ServerEnv } from "./env.js";

/**
 * Die oeffentliche Wurzel des Servers, ohne abschliessenden Schraegstrich.
 *
 * Aus der Anfrage abgeleitet, weil der Server mal unter `localhost:5283` steht und mal
 * hinter einem Rand unter einer echten Domain; ein fest eingetragener Wert waere genau
 * einmal richtig. `trustProxy` steht in `app.ts`, deshalb traegt `req.protocol` bereits
 * `x-forwarded-proto`.
 *
 * `PUBLIC_BASE_URL` schlaegt den Host-Kopf: der ist Nutzerdaten. Das ist hier wichtiger
 * als anderswo, denn aus dieser Wurzel entsteht die Basis-Adresse, die der Nutzer kopiert
 * und in seiner DTI-Instanz eintraegt. Steht dort eine untergeschobene Domain, traegt er
 * sie samt Schluessel weiter.
 */
export function wurzelVon(req: FastifyRequest, env: ServerEnv): string {
  if (env.publicBaseUrl !== null) return env.publicBaseUrl;
  return `${req.protocol}://${req.headers.host ?? "localhost"}`;
}
