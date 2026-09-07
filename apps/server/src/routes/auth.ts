import type { FastifyInstance, FastifyReply } from "fastify";
import { gleich, OidcFehler } from "../auth/oidc.js";
import { clearSession, issueSession } from "../auth/session.js";
import type { ServerEnv } from "../env.js";
import { anmeldungFalsch, badRequest, unauthorized } from "../errors.js";
import type { Kontext } from "../kontext.js";
import {
  arbeitsbereicheVon,
  sicherstellenArbeitsbereiche,
  sicherstellenMandant,
} from "../services/mandanten.js";
import { holeOrganisationen } from "../services/organisationen.js";

interface LoginBody {
  benutzer?: unknown;
  passwort?: unknown;
}

/**
 * Der Anlauf einer OIDC-Anmeldung, fuer die Dauer der Umleitung.
 *
 * Er liegt in einem eigenen, **signierten** httpOnly-Cookie und nicht in einem Speicher
 * auf dem Server: dieser Dienst haelt sonst keinen Sitzungszustand, und einen nur fuer die
 * Anmeldung einzufuehren hiesse, dass ein Neustart Anmeldungen mitten im Weg abbricht.
 */
const ANLAUF_COOKIE = "axon_connector_anlauf";
/** Kurz. Wer laenger als zehn Minuten fuer eine Anmeldung braucht, faengt neu an. */
const ANLAUF_TTL_MS = 10 * 60 * 1000;

interface Anlauf {
  readonly state: string;
  readonly verifizierer: string;
  readonly nonce: string;
}

function setzeAnlauf(reply: FastifyReply, anlauf: Anlauf, env: ServerEnv): void {
  void reply.setCookie(
    ANLAUF_COOKIE,
    Buffer.from(JSON.stringify(anlauf), "utf8").toString("base64url"),
    {
      path: "/api/auth",
      httpOnly: true,
      // `lax` reicht und ist noetig: der Rueckweg kommt als Navigation vom Hub, also von
      // einer fremden Herkunft. Mit `strict` schickte der Browser das Cookie dabei nicht
      // mit, und jede Anmeldung scheiterte am fehlenden `state`.
      sameSite: "lax",
      secure: env.production,
      signed: true,
      maxAge: Math.floor(ANLAUF_TTL_MS / 1000),
    },
  );
}

export function authRoutes(app: FastifyInstance, ctx: Kontext): void {
  const env = ctx.env;
  // Die Ratenbegrenzung ist in `app.ts` angemeldet; die Routen hier nehmen sie nur ueber
  // `config.rateLimit` in Anspruch.

  /**
   * Womit sich dieser Dienst anmeldet. Ohne Anmeldung abrufbar, denn die Anmeldemaske muss
   * es wissen, bevor sie etwas anzeigen kann. Preisgegeben wird nichts, was nicht ohnehin
   * am ersten Klick sichtbar waere.
   */
  app.get("/api/auth/modus", () => ({ modus: app.auth.art }));

  app.post(
    "/api/auth/login",
    { config: { rateLimit: { max: 10, timeWindow: "15 minutes" } } },
    async (req, reply) => {
      if (app.auth.art !== "passwort") {
        throw badRequest(
          "anmeldung-ueber-hub",
          "This service signs in through AXON Studio. Use /api/auth/anmelden.",
        );
      }

      const body = (req.body ?? {}) as LoginBody;
      if (typeof body.benutzer !== "string" || typeof body.passwort !== "string") {
        throw badRequest("benutzerdaten-fehlen", "Username and password are required.");
      }

      const user = await app.auth.verifyCredentials(body.benutzer, body.passwort);
      if (user === null) {
        req.log.info({ benutzer: body.benutzer }, "Anmeldung fehlgeschlagen");
        throw anmeldungFalsch();
      }

      issueSession(
        reply,
        { sub: user.id, name: user.name, exp: Date.now() + env.sessionTtlMs },
        env,
      );
      // Bei der ersten Anmeldung entsteht genau ein Arbeitsbereich je Nutzer.
      sicherstellenMandant(ctx, user.id, user.name);
      return { benutzer: user };
    },
  );

  /**
   * Der Weg zum Hub. Eine Umleitung, kein Formular, deshalb GET: der Browser folgt ihr
   * unmittelbar, und die Anmeldemaske muss nichts weiter tun als hierher zu zeigen.
   */
  app.get(
    "/api/auth/anmelden",
    { config: { rateLimit: { max: 20, timeWindow: "15 minutes" } } },
    async (_req, reply) => {
      if (app.auth.art !== "oidc") {
        throw badRequest("kein-hub", "This service signs in with a password.");
      }
      const anlauf = await app.auth.beginneAnmeldung();
      setzeAnlauf(reply, anlauf, env);
      return await reply.redirect(anlauf.adresse, 302);
    },
  );

  /**
   * Der Rueckweg vom Hub.
   *
   * Alles, was hier schiefgehen kann, endet auf der Anmeldemaske mit einem Grund in der
   * Adresse, nicht in einer JSON-Fehlerseite: hierher kommt ein **Browser** nach einer
   * Navigation, kein Programm nach einem fetch.
   */
  app.get(
    "/api/auth/callback",
    { config: { rateLimit: { max: 20, timeWindow: "15 minutes" } } },
    async (req, reply) => {
      const zurueck = (grund: string) => reply.redirect(`/anmeldung?fehler=${grund}`, 302);

      if (app.auth.art !== "oidc") return await zurueck("kein-hub");

      const abfrage = req.query as { code?: string; state?: string; error?: string };
      // Der Nutzer hat abgelehnt, oder der Hub hat abgebrochen. Kein Fehler unsererseits.
      if (abfrage.error) {
        return await zurueck(abfrage.error === "access_denied" ? "abgelehnt" : "hub");
      }
      if (!abfrage.code || !abfrage.state) return await zurueck("unvollstaendig");

      const roh = req.cookies[ANLAUF_COOKIE];
      void reply.clearCookie(ANLAUF_COOKIE, { path: "/api/auth" });
      if (roh === undefined) return await zurueck("abgelaufen");

      const entsiegelt = req.unsignCookie(roh);
      if (!entsiegelt.valid || entsiegelt.value === null) return await zurueck("abgelaufen");

      let anlauf: Anlauf;
      try {
        anlauf = JSON.parse(Buffer.from(entsiegelt.value, "base64url").toString("utf8")) as Anlauf;
      } catch {
        return await zurueck("abgelaufen");
      }

      // `state` bindet den Rueckweg an genau den Anlauf, der ihn ausgeloest hat. Ohne
      // diese Pruefung koennte ein Fremder eine Anmeldung unterschieben.
      if (!gleich(anlauf.state, abfrage.state)) return await zurueck("state");

      try {
        const { benutzer, zugriffstoken } = await app.auth.schliesseAnmeldung(
          abfrage.code,
          anlauf.verifizierer,
          anlauf.nonce,
        );
        issueSession(
          reply,
          { sub: benutzer.id, name: benutzer.name, exp: Date.now() + env.sessionTtlMs },
          env,
        );

        /*
         * Die Zugehoerigkeit kommt **hier** herein, einmal je Anmeldung, und nicht bei jeder
         * Anfrage: der Hub entscheidet, wer hereinkommt, nicht im Minutentakt, wer drinnen
         * bleibt. Antwortet er nicht, bleibt es bei den Bereichen, die der Nutzer schon hat;
         * eine Stoerung dort darf niemanden aus seinem eigenen Arbeitsbereich aussperren.
         */
        const organisationen =
          zugriffstoken === null || env.oidc === null
            ? null
            : await holeOrganisationen(env.oidc.aussteller, zugriffstoken, (text) =>
                req.log.warn({ hub: text }, "Organisationen nicht uebernommen"),
              );
        sicherstellenArbeitsbereiche(ctx, benutzer.id, benutzer.name, organisationen);
        return await reply.redirect("/konnektoren", 302);
      } catch (ursache) {
        // Der Grund gehoert ins Protokoll, nicht in die Adresszeile: er nennt mitunter
        // Einzelheiten des Ausstellers, die niemanden etwas angehen.
        req.log.warn(
          { fehler: ursache instanceof Error ? ursache.message : String(ursache) },
          "Anmeldung ueber den Hub gescheitert",
        );
        return await zurueck(ursache instanceof OidcFehler ? "token" : "unbekannt");
      }
    },
  );

  app.post("/api/auth/logout", (_req, reply) => {
    clearSession(reply, env);
    return { abgemeldet: true };
  });

  app.get("/api/auth/me", async (req) => {
    const user = await app.auth.getUserFromRequest(req);
    if (user === null) throw unauthorized();
    /*
     * Die Arbeitsbereiche stehen hier, damit die Oberflaeche sie ohne zweiten Aufruf hat: der
     * eigene und die der Organisationen, der eigene zuerst. Das Wort "Mandant" taucht dort
     * nicht auf, und wer nur seinen eigenen hat, sieht von der Wahl gar nichts.
     */
    const bereiche = arbeitsbereicheVon(ctx, user.id, user.name);
    return {
      benutzer: user,
      arbeitsbereiche: bereiche.map((m) => ({
        id: m.id,
        name: m.name,
        status: m.status,
        organisation: m.organisationId !== null && m.organisationId !== undefined,
      })),
    };
  });
}
