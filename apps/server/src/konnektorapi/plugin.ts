import { sql } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Kontext } from "../kontext.js";
import { nachAussen } from "../services/dokumente.js";
import {
  alleItemIds,
  baueBaum,
  baueEbenen,
  bauePfad,
  itemVorhanden,
} from "../services/hierarchie.js";
import { baueModell } from "../services/modell.js";
import { holeWerte, leseAnfrage, mitRueckfall } from "../services/werte.js";
import { loeseAuf, type Aufloesung } from "./aufloesung.js";
import {
  ApiFehler,
  endpunktAus,
  itemUnbekannt,
  neueKorrelation,
  sendeResult,
  zuVieleFelder,
} from "./ergebnis.js";

/**
 * Die oeffentliche Konnektor-API unter `/c/{schluessel}/{name}/...`.
 *
 * Sie ist der Grund, warum es diese Anwendung gibt: eine DTI-Instanz traegt die
 * Basis-Adresse ein und ruft danach auf, ohne Handbuch und ohne Rueckfrage. Alles hier
 * folgt `Connector Guide/connector-1.0.0.json`, und die Vertragstests messen dagegen.
 *
 * **Die Handler stehen bewusst in einer Datei.** Jeder ist ein Dutzend Zeilen, die Arbeit
 * liegt in `services/`. Neun Dateien mit je einer Funktion waeren eine Ordnerstruktur, die
 * mehr verspricht als sie traegt.
 */

/** Hoechstens so viele `propertyIds` je Aufruf. */
const HOECHSTZAHL_FELDER = 500;

/** So lange darf ein Aufruf laufen, danach bricht der Dienst ihn ab. */
const ZEITGRENZE_MS = 30_000;

/** Ratenbegrenzung je Schluessel. */
const GRENZE = { max: 600, timeWindow: "1 minute" } as const;

interface Pfadteile {
  schluessel: string;
  name: string;
  itemId?: string;
}

declare module "fastify" {
  interface FastifyRequest {
    /** Gesetzt vom preHandler der oeffentlichen API. */
    konnektor: Aufloesung | null;
    korrelation: string;
  }
}

export function konnektorApiRoutes(app: FastifyInstance, ctx: Kontext): void {
  app.register((scope, _opts, fertig) => {
    scope.decorateRequest("konnektor", null);
    scope.decorateRequest("korrelation", "");

    /*
     * Die Ratenbegrenzung haengt am **Schluessel**, nicht an der Adresse. Eine DTI-Instanz
     * ruft aus einem Rechenzentrum, viele Kunden koennen sich also eine Adresse teilen;
     * eine Begrenzung je IP traefe dann alle zusammen. Der Schluessel ist das, was hier
     * einen Aufrufer ausmacht.
     */
    const grenzen = {
      rateLimit: {
        ...GRENZE,
        keyGenerator: (req: FastifyRequest) => (req.params as Pfadteile).schluessel,
      },
    };

    scope.addHook("preHandler", (req, _reply, weiter) => {
      req.korrelation = neueKorrelation();
      const { schluessel, name } = req.params as Pfadteile;
      req.konnektor = loeseAuf(ctx, schluessel, name);
      weiter();
    });

    /*
     * Der Fehlerhandler dieses Geltungsbereichs. Die oeffentliche API antwortet mit
     * `Result`, die Verwaltung mit `{code, message}`: zwei Vertraege, zwei Formen, und sie
     * duerfen nicht ineinanderlaufen.
     */
    scope.setErrorHandler((fehler, req, reply) => {
      const korrelation = req.korrelation === "" ? neueKorrelation() : req.korrelation;
      if (fehler instanceof ApiFehler) {
        req.log.info({ code: fehler.code, korrelation }, fehler.message);
        return sendeResult(reply, fehler, korrelation);
      }
      /*
       * Fastify und seine Plugins melden manches selbst: zu grosse Rumpfe, kaputtes JSON,
       * die Ratenbegrenzung. Auch diese Antworten brauchen einen brauchbaren `code`, denn
       * er ist das Maschinenlesbare. Ein Sammelcode `bad-request` fuer eine
       * Ratenbegrenzung liesse die Gegenseite raten, ob sie ihre Anfrage reparieren oder
       * nur langsamer fragen muss.
       */
      const mitStatus = fehler as { statusCode?: number; message?: string };
      const status = mitStatus.statusCode ?? 500;
      const text = mitStatus.message ?? "Bad request.";
      if (status < 500) {
        req.log.info({ korrelation, status }, text);
        const code =
          status === 429
            ? "rate-limit"
            : status === 413
              ? "payload-too-large"
              : status === 415
                ? "unsupported-media-type"
                : "bad-request";
        const schwere = status === 429 ? "Warning" : "Error";
        return sendeResult(reply, new ApiFehler(status, code, text, schwere), korrelation);
      }
      req.log.error({ err: fehler, korrelation }, "Fehler in der Konnektor-API");
      return sendeResult(
        reply,
        new ApiFehler(500, "internal-error", "Unexpected error.", "Exception"),
        korrelation,
      );
    });

    // Das Abrufprotokoll. Es liegt in der Mandanten-DB, nicht in der Steuer-DB: es ist die
    // einzige Tabelle, in die bei jedem Zugriff von aussen geschrieben wird.
    scope.addHook("onResponse", (req, reply, weiter) => {
      protokolliere(ctx, req, reply);
      weiter();
    });

    const wurzel = "/c/:schluessel/:name";

    /*
     * `GET /health`: 200 ohne Rumpf, 5XX bei Stoerung. Der Inhalt wird nicht gelesen, nur
     * der Status. Ein echter Zugriff auf die Mandantendatei, nicht nur "der Prozess
     * laeuft": sonst meldet der Endpunkt Gesundheit, waehrend das Volume fehlt.
     */
    scope.get(`${wurzel}/health`, { config: grenzen }, (req, reply) => {
      const k = req.konnektor as Aufloesung;
      ctx.mandanten.hole(k.mandantId).get(sql`select 1`);
      return reply.code(200).send();
    });

    scope.get(`${wurzel}/versions`, { config: grenzen }, (req) => {
      const k = req.konnektor as Aufloesung;
      return { spec: { version: k.specVersion }, application: { version: k.appVersion } };
    });

    scope.get(`${wurzel}/model`, { config: grenzen }, (req, reply) => {
      const k = req.konnektor as Aufloesung;
      if (unveraendert(req, reply, k)) return reply.code(304).send();
      return baueModell(ctx, k.mandantId, k.konnektorId, k.einstellungen);
    });

    scope.get(`${wurzel}/product/ids`, { config: grenzen }, (req) => {
      const k = req.konnektor as Aufloesung;
      // Die Spec nennt den Endpunkt optional. Ist er abgeschaltet, ist er nicht da, und
      // das sagt der Fehlerkoerper auch so.
      if (!k.einstellungen.idsBereitstellen) throw endpunktAus("/product/ids");
      return alleItemIds(ctx, k.mandantId, k.konnektorId);
    });

    scope.get(`${wurzel}/product/hierarchies`, { config: grenzen }, (req, reply) => {
      const k = req.konnektor as Aufloesung;
      if (unveraendert(req, reply, k)) return reply.code(304).send();
      return baueBaum(ctx, k.mandantId, k.konnektorId);
    });

    scope.get(`${wurzel}/product/hierarchy/levels`, { config: grenzen }, (req, reply) => {
      const k = req.konnektor as Aufloesung;
      if (unveraendert(req, reply, k)) return reply.code(304).send();
      return baueEbenen(ctx, k.mandantId, k.konnektorId);
    });

    scope.get(`${wurzel}/product/:itemId/hierarchy`, { config: grenzen }, (req) => {
      const k = req.konnektor as Aufloesung;
      const { itemId } = req.params as Pfadteile;
      return bauePfad(ctx, k.mandantId, k.konnektorId, decodeURIComponent(itemId as string));
    });

    scope.post(`${wurzel}/product/:itemId/values`, { config: grenzen }, async (req) => {
      const k = req.konnektor as Aufloesung;
      const itemId = decodeURIComponent((req.params as Pfadteile).itemId as string);
      if (!itemVorhanden(ctx, k.mandantId, k.konnektorId, itemId)) throw itemUnbekannt(itemId);

      const anfrage = leseAnfrage(req.body);
      const gefragt = [...anfrage.mitSprache, ...anfrage.ohneSprache];
      if (gefragt.length > HOECHSTZAHL_FELDER) throw zuVieleFelder(HOECHSTZAHL_FELDER);

      /*
       * Zwei Abfragen, nicht eine je Feld: einmal die sprachabhaengigen mit Rangbildung,
       * einmal die sprachunabhaengigen. Bei leerem Rumpf faellt beides zu einer zusammen.
       */
      const sprachen = mitRueckfall(anfrage.sprachen, k.einstellungen);
      const zeilen = anfrage.allesLiefern
        ? holeWerte(ctx, k.mandantId, k.konnektorId, itemId, [], [])
        : [
            ...(anfrage.mitSprache.length > 0 || anfrage.sprachen.length > 0
              ? holeWerte(ctx, k.mandantId, k.konnektorId, itemId, anfrage.mitSprache, sprachen)
              : []),
            ...(anfrage.ohneSprache.length > 0
              ? holeWerte(ctx, k.mandantId, k.konnektorId, itemId, anfrage.ohneSprache, [])
              : []),
          ];

      return await nachAussen(
        ctx,
        k.mandantId,
        k.konnektorId,
        itemId,
        zeilen,
        k.einstellungen,
        false,
      );
    });

    scope.post(`${wurzel}/product/:itemId/documents`, { config: grenzen }, async (req) => {
      const k = req.konnektor as Aufloesung;
      const itemId = decodeURIComponent((req.params as Pfadteile).itemId as string);
      if (!itemVorhanden(ctx, k.mandantId, k.konnektorId, itemId)) throw itemUnbekannt(itemId);

      /*
       * Der Rumpf ist `PropertiesWithLanguage`, und `propertyIds` traegt hier laut Spec die
       * **Ticketwerte**. Weil unser Ticket die `propertyId` ist, ist das dasselbe Feld mit
       * derselben Bedeutung, und die Zuordnungsluecke der Spec entfaellt.
       */
      const koerper = (typeof req.body === "object" && req.body !== null ? req.body : {}) as Record<
        string,
        unknown
      >;
      const tickets = Array.isArray(koerper["propertyIds"])
        ? (koerper["propertyIds"] as unknown[]).filter((t): t is string => typeof t === "string")
        : [];
      if (tickets.length > HOECHSTZAHL_FELDER) throw zuVieleFelder(HOECHSTZAHL_FELDER);
      const sprachen = Array.isArray(koerper["languages"])
        ? (koerper["languages"] as unknown[]).filter((s): s is string => typeof s === "string")
        : [];

      const zeilen = holeWerte(
        ctx,
        k.mandantId,
        k.konnektorId,
        itemId,
        tickets,
        mitRueckfall(sprachen, k.einstellungen),
      ).filter((z) => z.typ === "document");

      return await nachAussen(
        ctx,
        k.mandantId,
        k.konnektorId,
        itemId,
        zeilen,
        k.einstellungen,
        true,
      );
    });

    /*
     * Ein unbekannter Pfad unter einem gueltigen Schluessel.
     *
     * Nicht nur ein nackter 404: der haeufigste Fall ist die Gross- und Kleinschreibung.
     * Der Guide schreibt an mehreren Stellen `/Product/{itemId}/values` mit grossem P, die
     * Pfade der Spec sind klein. Wer das trifft, soll es aus der Antwort erfahren und nicht
     * aus einer Fehlersuche ueber zwei Haeuser.
     */
    scope.all(`${wurzel}/*`, { config: grenzen }, (req) => {
      const rest = (req.params as Record<string, string>)["*"] ?? "";
      const klein = rest.toLowerCase();
      const hinweis =
        klein !== rest ? ` Paths are lower-case, did you mean "/${klein}"?` : "";
      throw new ApiFehler(404, "unknown-path", `No endpoint "/${rest}".${hinweis}`);
    });

    fertig();
  });

  // Die Zeitgrenze gilt fuer den ganzen Dienst; Fastify kennt sie nur je Instanz.
  app.server.requestTimeout = ZEITGRENZE_MS;
}

/**
 * Der Fassungszaehler als ETag, und die Antwort darauf.
 *
 * `/model`, `/product/hierarchy/levels` und `/product/hierarchies` aendern sich fast nie.
 * Ein ETag spart der Gegenseite die Antwort, nicht die Anfrage, und das ist bei einem
 * Modell mit tausend Eigenschaften bereits der groessere Teil.
 *
 * **Bis zum 11.12.2026 wurde der Kopf gesetzt, aber `If-None-Match` nie gelesen**: der
 * Vertrag war halb erfuellt, eine 304 kam nie. Gilt jetzt, und damit muss jede Aenderung,
 * die eine dieser drei Antworten aendert, die Fassung hochzaehlen, auch das Umlegen eines
 * Schalters (`setzeEinstellungen`).
 *
 * Gibt `true` zurueck, wenn die Gegenseite den Stand schon hat.
 */
function unveraendert(req: FastifyRequest, reply: FastifyReply, k: Aufloesung): boolean {
  const etag = `W/"${k.konnektorId}-${String(k.fassung)}"`;
  void reply.header("etag", etag);
  const gefragt = req.headers["if-none-match"];
  if (gefragt === undefined) return false;
  // Eine Liste ist erlaubt, und der Vergleich ist schwach: `W/` auf beiden Seiten zaehlt nicht.
  const ohneW = (t: string) => t.trim().replace(/^W\//, "");
  return gefragt
    .split(",")
    .some((t) => t.trim() === "*" || ohneW(t) === ohneW(etag));
}

/**
 * Der Endpunkt, wie ihn das Monitoring zeigt: die Routenvorlage, damit sich Aufrufe mit
 * verschiedenen Item IDs zusammenzählen lassen. Für unbekannte Pfade fängt die Vorlage mit
 * `*` alles; dort steht der tatsächlich gerufene Rest, denn genau den will wissen, wer einen
 * Tippfehler in der DTI sucht. Der Schlüssel bleibt draußen, er ist Teil der Vorlage.
 */
function endpunktVon(req: FastifyRequest): string {
  const vorlage = req.routeOptions.url ?? req.url;
  if (!vorlage.endsWith("/*")) return vorlage;
  const rest = (req.params as { "*"?: string })["*"] ?? "";
  return `${vorlage.slice(0, -1)}${rest}`.slice(0, 300);
}

/** Schreibt eine Zeile ins Abrufprotokoll. Fehler hier duerfen die Antwort nie stoeren. */
function protokolliere(ctx: Kontext, req: FastifyRequest, reply: FastifyReply): void {
  const k = req.konnektor;
  if (k === null) return;
  try {
    const db = ctx.mandanten.hole(k.mandantId);
    db.run(sql`
      insert into abrufe (id, konnektor_id, zeitpunkt, endpunkt, item_id, status, dauer_ms, grund)
      values (${crypto.randomUUID()}, ${k.konnektorId}, ${Date.now()},
              ${endpunktVon(req)}, ${(req.params as Pfadteile).itemId ?? null},
              ${reply.statusCode}, ${Math.round(reply.elapsedTime)}, ${null})
    `);
  } catch (ursache) {
    // Ein volles Volume oder eine gesperrte Datei darf nicht dazu fuehren, dass eine
    // erfolgreiche Antwort nachtraeglich als Fehler erscheint.
    req.log.warn({ err: ursache }, "Abrufprotokoll nicht geschrieben");
  }
}
