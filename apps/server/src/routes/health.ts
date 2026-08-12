import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { Kontext } from "../kontext.js";

export function healthRoutes(app: FastifyInstance, ctx: Kontext): void {
  app.get("/api/health", () => {
    // Ein echter Zugriff, nicht nur "der Prozess laeuft": der Healthcheck soll anschlagen,
    // wenn das Volume fehlt oder die Datei nicht lesbar ist. Ein Endpunkt, der nur "ok"
    // sagt, beweist nur, dass Node laeuft.
    ctx.steuer.get(sql`select 1`);
    return { status: "ok", version: __APP_VERSION__, spec: "1.0.0", db: "ok" };
  });
}
