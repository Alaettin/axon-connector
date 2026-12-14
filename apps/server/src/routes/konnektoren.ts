import type { FastifyInstance, FastifyRequest } from "fastify";
import { wurzelVon } from "../basisUrl.js";
import { badRequest, notFound, unauthorized } from "../errors.js";
import type { Kontext } from "../kontext.js";
import {
  entferneDatei,
  lisDateiInhalt,
  nimmDatei,
  type DateiEintrag,
} from "../services/dateien.js";
import { wendeAn, type Aenderung } from "../services/aenderungen.js";
import { saeAus, type Aussaat } from "../services/aussaat.js";
import {
  holeBestand,
  holeDateien,
  holeMonitoring,
  holeWerte,
  holeZuordnungen,
} from "../services/bestand.js";
import {
  baueBlatt,
  verknuepfeDateien,
  zerlegeBlatt,
} from "../services/excel.js";
import { baueP, lisP } from "../services/paket.js";
import { legeBeispielAn } from "../services/beispiel.js";
import { leseVerlauf, vermerke, type Verlaufsart } from "../services/verlauf.js";
import { pruefeDaten } from "../services/hinweise.js";
import { ergaenzeSprachen, holeEinstellungen, setzeEinstellungen } from "../services/konnektorEinstellungen.js";
import {
  entferneKonnektor,
  erneuereSchluessel,
  ersterAbruf,
  leerePapierkorb,
  legeInPapierkorb,
  listePapierkorb,
  stelleWiederHer,
  holeKonnektor,
  legeKonnektorAn,
  benenneKonnektorUm,
  assetsJeKonnektor,
  listeKonnektoren,
  type Konnektor,
} from "../services/konnektoren.js";
import {
  arbeitsbereicheVon,
  darfNutzen,
  kontingentstand,
  mandantVon,
  mandantVonKonnektor,
  pruefeAktiv,
} from "../services/mandanten.js";

declare module "fastify" {
  interface FastifyRequest {
    /** Gesetzt vom preHandler unten, sonst `null`. */
    arbeitsbereich: string | null;
  }
}

/**
 * Der Arbeitsbereich zur Anfrage.
 *
 * Wirft, wenn der preHandler nicht gelaufen ist. **Fail closed**: ohne diese Pruefung
 * lieferte ein vergessener Haken nicht etwa einen Fehler, sondern die Daten eines
 * unbestimmten Arbeitsbereichs.
 */
function mandant(_ctx: Kontext, req: FastifyRequest): string {
  const gewaehlt = req.arbeitsbereich;
  if (gewaehlt === null) throw unauthorized();
  return gewaehlt;
}

/**
 * **Die eine Stelle, an der entschieden wird, in welchem Arbeitsbereich eine Anfrage
 * arbeitet.**
 *
 * Seit es Organisationen gibt, hat ein Nutzer mehrere: seinen eigenen und je einen fuer jede
 * Organisation, in der er ist. Die Entscheidung in fuenfundzwanzig Routen zu wiederholen
 * waere fuenfundzwanzig Gelegenheiten, sie einmal falsch zu treffen.
 *
 * * Steht eine Konnektorkennung im Pfad, gilt **dessen** Arbeitsbereich. Nicht der aus dem
 *   Rumpf: sonst koennte man mit einer eigenen Kennung im Rumpf auf einen fremden Konnektor
 *   zeigen.
 * * Sonst (Liste, Anlegen) gilt der angegebene, und ohne Angabe der persoenliche.
 *
 * Wer nicht Mitglied ist, bekommt **404 und nicht 403**: ein 403 verriete, dass es diesen
 * Konnektor gibt, und die Liste der Kennungen waere damit abfragbar.
 */
async function loeseArbeitsbereichAuf(ctx: Kontext, req: FastifyRequest): Promise<void> {
  const benutzer = req.benutzer;
  if (benutzer === null) throw unauthorized();

  const params = (req.params ?? {}) as { id?: string };
  const rumpf = (req.body ?? {}) as { arbeitsbereich?: unknown };
  const abfrage = (req.query ?? {}) as { arbeitsbereich?: unknown };

  if (typeof params.id === "string" && params.id !== "") {
    const gefunden = mandantVonKonnektor(ctx, params.id);
    if (gefunden === null || !darfNutzen(ctx, benutzer.id, gefunden)) {
      throw notFound("konnektor-unbekannt", "No such connector.");
    }
    pruefeAktiv(ctx, gefunden);
    req.arbeitsbereich = gefunden;
    return;
  }

  const gewuenscht =
    typeof rumpf.arbeitsbereich === "string"
      ? rumpf.arbeitsbereich
      : typeof abfrage.arbeitsbereich === "string"
        ? abfrage.arbeitsbereich
        : null;

  if (gewuenscht === null || gewuenscht === "") {
    req.arbeitsbereich = mandantVon(ctx, benutzer.id, benutzer.name).id;
    return;
  }

  if (!darfNutzen(ctx, benutzer.id, gewuenscht)) {
    throw notFound("arbeitsbereich-unbekannt", "No such workspace.");
  }
  pruefeAktiv(ctx, gewuenscht);
  req.arbeitsbereich = gewuenscht;
}

/**
 * Die Basis-Adresse eines Konnektors, so wie sie in die DTI eingetragen wird.
 *
 * Sie traegt den Schluessel, und der ist zugleich der Zugang (Entscheidung vom
 * 12.08.2026). Sie ist damit das eine Datum, das der Nutzer weitergibt, und zugleich ein
 * Geheimnis. Deshalb steht sie hier zusammengesetzt an genau einer Stelle und nicht in der
 * Oberflaeche.
 */
function basisAdresse(req: FastifyRequest, ctx: Kontext, k: Konnektor): string {
  return `${wurzelVon(req, ctx.env)}/c/${k.schluessel}/${k.name}`;
}

function nachAussen(req: FastifyRequest, ctx: Kontext, k: Konnektor) {
  return { ...k, basisAdresse: basisAdresse(req, ctx, k) };
}

/**
 * Dateiname auf Dateikennung.
 *
 * Das Blatt nennt Dokumente ueber ihren Namen. Kommt derselbe Name zweimal vor, gewinnt der
 * zuletzt hochgeladene: das ist der Fall, in dem jemand eine Datei ersetzt hat.
 */
function dateienNachName(ctx: Kontext, mandantId: string, konnektorId: string): Map<string, string> {
  const karte = new Map<string, string>();
  for (const d of holeDateien(ctx, mandantId, konnektorId)) karte.set(d.name, d.id);
  return karte;
}

export function konnektorRoutes(app: FastifyInstance, ctx: Kontext): void {
  /**
   * Schreibt in den Verlauf, **nachdem** die Änderung gespeichert ist. Scheitert das
   * Schreiben, wird es protokolliert und die Antwort bleibt ein Erfolg: die Änderung ist ja
   * da, und ein Fehler verleitete zum Wiederholen.
   */
  function halteFest(
    req: FastifyRequest,
    m: string,
    konnektorId: string,
    art: Verlaufsart,
    angaben: Record<string, unknown> = {},
  ): void {
    try {
      vermerke(ctx, m, konnektorId, req.benutzer?.name ?? "", art, angaben);
    } catch (ursache) {
      req.log.warn({ err: ursache, konnektorId, art }, "Verlauf nicht geschrieben");
    }
  }

  app.register((scope, _opts, fertig) => {
    scope.addHook("preHandler", app.requireAuth);
    scope.addHook("preHandler", async (req) => {
      await loeseArbeitsbereichAuf(ctx, req);
    });

    /**
     * Die Liste geht ueber **alle** Arbeitsbereiche des Nutzers, nicht nur ueber den
     * angefragten: wer in einer Organisation ist, soll seine und ihre Konnektoren an einer
     * Stelle sehen und nicht zwischen zwei Ansichten umschalten muessen.
     *
     * Die Kontingente kommen je Bereich, denn jeder Mandant hat eigene. Eine einzelne Zahl
     * waere eine Summe ueber Grenzen, die nichts miteinander zu tun haben.
     */
    scope.get("/api/konnektoren", async (req) => {
      const benutzer = req.benutzer;
      if (benutzer === null) throw unauthorized();
      const bereiche = arbeitsbereicheVon(ctx, benutzer.id, benutzer.name);
      // Hier und nicht an einem Zeitgeber: wer die Liste öffnet, sieht danach den wahren Stand.
      for (const bereich of bereiche) await leerePapierkorb(ctx, bereich.id);

      return {
        konnektoren: bereiche.flatMap((bereich) => {
          const assets = assetsJeKonnektor(ctx, bereich.id);
          return listeKonnektoren(ctx, bereich.id).map((k) => ({
            ...nachAussen(req, ctx, k),
            assets: assets.get(k.id) ?? 0,
            arbeitsbereich: {
              id: bereich.id,
              name: bereich.name,
              organisation: bereich.organisationId !== null && bereich.organisationId !== undefined,
            },
          }));
        }),
        papierkorb: bereiche.flatMap((bereich) =>
          listePapierkorb(ctx, bereich.id).map((e) => ({
            ...e,
            arbeitsbereich: { id: bereich.id, name: bereich.name },
          })),
        ),
        kontingente: Object.fromEntries(
          bereiche.map((bereich) => [bereich.id, kontingentstand(ctx, bereich.id)]),
        ),
      };
    });

    /**
     * Angelegt wird in dem Bereich, der im Rumpf steht; ohne Angabe im persoenlichen. Die
     * Vorgabe ist Absicht: ein Konnektor, der aus Versehen der ganzen Organisation gehoert,
     * ist der unangenehmere Fehler von beiden.
     */
    scope.post("/api/konnektoren", (req, reply) => {
      const m = mandant(ctx, req);
      const body = (req.body ?? {}) as { name?: unknown; kuerzel?: unknown };
      if (typeof body.name !== "string") {
        throw badRequest("name-fehlt", "A connector name is required.");
      }
      const kuerzel =
        typeof body.kuerzel === "string" && body.kuerzel.trim() !== "" ? body.kuerzel.trim() : undefined;
      const k = legeKonnektorAn(ctx, m, body.name, kuerzel);
      halteFest(req, m, k.id, "angelegt", { name: k.anzeigename });
      void reply.code(201);
      return nachAussen(req, ctx, k);
    });

    /** Ein Beispielkonnektor mit erfundenen Daten, zum Ausprobieren ohne eigene Tabelle. */
    scope.post("/api/konnektoren/beispiel", (req, reply) => {
      const m = mandant(ctx, req);
      const body = (req.body ?? {}) as { name?: unknown };
      const name = typeof body.name === "string" && body.name.trim() !== "" ? body.name.trim() : "Beispiel";
      const k = legeBeispielAn(ctx, m, name);
      halteFest(req, m, k.id, "beispiel", { name: k.anzeigename });
      void reply.code(201);
      return nachAussen(req, ctx, k);
    });

    scope.get("/api/konnektoren/:id", (req) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      return {
        ...nachAussen(req, ctx, holeKonnektor(ctx, m, id)),
        // Für die Startleiste: ist die Adresse schon einmal gerufen worden?
        ersterAbrufAm: ersterAbruf(ctx, m, id),
      };
    });

    /** Umbenennen. Nur der Anzeigename; die Adresse bleibt, damit die DTI nichts merkt. */
    scope.put("/api/konnektoren/:id", (req) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      const body = (req.body ?? {}) as { name?: unknown };
      if (typeof body.name !== "string") {
        throw badRequest("name-fehlt", "A connector name is required.");
      }
      const vorher = holeKonnektor(ctx, m, id).anzeigename;
      const k = benenneKonnektorUm(ctx, m, id, body.name);
      if (k.anzeigename !== vorher) {
        halteFest(req, m, id, "umbenannt", { von: vorher, nach: k.anzeigename });
      }
      return nachAussen(req, ctx, k);
    });

    scope.post("/api/konnektoren/:id/schluessel", (req) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      const k = erneuereSchluessel(ctx, m, id);
      halteFest(req, m, id, "schluessel");
      return nachAussen(req, ctx, k);
    });

    /** In den Papierkorb; mit `?endgueltig=1` sofort und ohne Rückweg. */
    scope.delete("/api/konnektoren/:id", async (req) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      if ((req.query as { endgueltig?: string }).endgueltig === "1") {
        return await entferneKonnektor(ctx, m, id);
      }
      const eintrag = legeInPapierkorb(ctx, m, id);
      halteFest(req, m, id, "papierkorb");
      return eintrag;
    });

    scope.post("/api/konnektoren/:id/wiederherstellen", (req) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      const k = stelleWiederHer(ctx, m, id);
      halteFest(req, m, id, "wiederhergestellt");
      return nachAussen(req, ctx, k);
    });

    scope.get("/api/konnektoren/:id/dateien", (req) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      holeKonnektor(ctx, m, id);
      /*
       * `holeDateien` und nicht `listeDateien`: nur die erste zählt die Zuordnungen mit.
       * Die Oberfläche zeigt sie an zwei Stellen, in der Kennzahl „zugeordnet" und in der
       * Dokumentwahl im Raster, und beide standen bis zum 12.08.2026 auf 0 beziehungsweise
       * „undefined", weil hier die ärmere der beiden Listen antwortete. Ein Feld, das der Typ
       * verspricht und der Dienst nicht liefert, fällt nirgends auf: `undefined > 0` ist
       * einfach `false`.
       */
      return { dateien: holeDateien(ctx, m, id) };
    });

    scope.post("/api/konnektoren/:id/dateien", async (req, reply) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      holeKonnektor(ctx, m, id);

      const teil = await req.file();
      if (teil === undefined) throw badRequest("datei-fehlt", "A file is required.");
      const daten = await teil.toBuffer();
      const eintrag: DateiEintrag = await nimmDatei(ctx, m, id, teil.filename, daten);
      halteFest(req, m, id, "datei-hochgeladen", { name: eintrag.name });
      void reply.code(201);
      return eintrag;
    });

    scope.get("/api/konnektoren/:id/dateien/:dateiId", async (req, reply) => {
      const m = mandant(ctx, req);
      const { id, dateiId } = req.params as { id: string; dateiId: string };
      holeKonnektor(ctx, m, id);
      const { eintrag, daten } = await lisDateiInhalt(ctx, m, id, dateiId);
      void reply.header("content-type", eintrag.mimeType);
      // `attachment` und nicht `inline`: eine hochgeladene Datei ist fremder Inhalt, und
      // ein SVG oder HTML darin liefe sonst im Ursprung dieser Anwendung.
      void reply.header(
        "content-disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent(eintrag.name)}`,
      );
      return daten;
    });

    scope.get("/api/konnektoren/:id/dateien/:dateiId/zuordnungen", (req) => {
      const m = mandant(ctx, req);
      const { id, dateiId } = req.params as { id: string; dateiId: string };
      holeKonnektor(ctx, m, id);
      return { zuordnungen: holeZuordnungen(ctx, m, id, dateiId) };
    });

    scope.delete("/api/konnektoren/:id/dateien/:dateiId", async (req) => {
      const m = mandant(ctx, req);
      const { id, dateiId } = req.params as { id: string; dateiId: string };
      holeKonnektor(ctx, m, id);
      const name = holeDateien(ctx, m, id).find((d) => d.id === dateiId)?.name ?? "";
      await entferneDatei(ctx, m, id, dateiId);
      halteFest(req, m, id, "datei-entfernt", { name });
      return { entfernt: true };
    });

    /**
     * Daten in den Konnektor schreiben.
     *
     * Angemeldet und nicht oeffentlich. Bis der Excel-Import in M6 kommt, ist das der
     * einzige Weg hinein; die Form ist dieselbe, die der ZIP-Import spaeter braucht.
     */
    scope.post("/api/konnektoren/:id/aussaat", (req) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      const k = holeKonnektor(ctx, m, id);
      const bericht = saeAus(ctx, m, id, k.schluessel, (req.body ?? {}) as Aussaat);
      halteFest(req, m, id, "aussaat", { items: bericht.items, eigenschaften: bericht.eigenschaften });
      return bericht;
    });

    /**
     * Der Bestand, wie die Oberflaeche ihn zeichnet.
     *
     * `?assets=a,b,c` beschraenkt die Werte auf eine Auswahl. Das Raster zeigt nie den
     * ganzen Bestand, und bei 5000 Assets waeren es ueber eine Million Werte, die niemand
     * ansieht.
     */
    scope.get("/api/konnektoren/:id/bestand", (req) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      holeKonnektor(ctx, m, id);
      const abfrage = req.query as { assets?: string; werte?: string };
      const roh = abfrage.assets;
      const auswahl =
        roh === undefined || roh.trim() === "" ? undefined : roh.split(",").filter(Boolean);
      // `?werte=keine` laesst die Werte ganz weg. Ohne Angabe bleibt alles wie bisher.
      return holeBestand(ctx, m, id, auswahl, abfrage.werte === "keine" && auswahl === undefined);
    });

    /*
     * Nur die Werte, und nur fuer die genannten Assets. Das Raster fragt damit die Spalten
     * nach, die ins Bild kommen; die Struktur hat es schon aus `/bestand?werte=keine`.
     * Ohne Asset gibt es nichts: eine leere Liste hiesse sonst "alle", und genau das soll
     * dieser Weg nie liefern.
     */
    scope.get("/api/konnektoren/:id/werte", (req) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      holeKonnektor(ctx, m, id);
      const roh = (req.query as { assets?: string }).assets ?? "";
      const assets = [...new Set(roh.split(",").filter(Boolean))];
      if (assets.length === 0) throw badRequest("assets-fehlen", "Query parameter assets is required.");
      if (assets.length > 500) throw badRequest("assets-zuviele", "At most 500 assets per request.");
      return { werte: holeWerte(ctx, m, id, assets), assets };
    });

    scope.get("/api/konnektoren/:id/monitoring", (req) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      holeKonnektor(ctx, m, id);
      const roh = Number((req.query as { stunden?: string }).stunden ?? "24");
      // Nur die drei Zeitraeume aus dem Entwurf, alles andere faellt auf 24 zurueck.
      const stunden = roh === 168 || roh === 720 ? roh : 24;
      return holeMonitoring(ctx, m, id, stunden);
    });

    /**
     * Die gesammelten Aenderungen aus der Oberflaeche, in **einer** Transaktion.
     *
     * Entweder geht die ganze Liste durch oder keine Aenderung. Die Oberflaeche kann ihre
     * Entwuerfe danach bedenkenlos stehen lassen und den Fehler anzeigen, statt raten zu
     * muessen, was angekommen ist.
     */
    scope.post("/api/konnektoren/:id/aenderungen", (req) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      const k = holeKonnektor(ctx, m, id);
      const body = (req.body ?? {}) as { aenderungen?: unknown };
      const ergebnis = wendeAn(ctx, m, id, k.schluessel, (body.aenderungen ?? []) as Aenderung[]);
      if (ergebnis.angewendet > 0) {
        halteFest(req, m, id, "aenderungen", { anzahl: ergebnis.angewendet });
      }
      return ergebnis;
    });

    /**
     * Excel einlesen, **ohne** zu schreiben.
     *
     * Der Nutzer soll sehen, was verstanden wurde, bevor etwas übernommen wird. Genau
     * dieser Schritt fehlt dem Vorgänger, und deshalb fällt dort eine verrutschte
     * Hierarchie erst beim Kunden auf.
     */
    scope.post("/api/konnektoren/:id/excel/vorschau", async (req) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      holeKonnektor(ctx, m, id);
      const teil = await req.file();
      if (teil === undefined) throw badRequest("datei-fehlt", "A file is required.");
      const zerlegung = await zerlegeBlatt(await teil.toBuffer());
      verknuepfeDateien(zerlegung, dateienNachName(ctx, m, id));
      return zerlegung;
    });

    /** Excel übernehmen. Blockierende Beanstandungen halten den Lauf an. */
    scope.post("/api/konnektoren/:id/excel", async (req) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      const k = holeKonnektor(ctx, m, id);
      const teil = await req.file();
      if (teil === undefined) throw badRequest("datei-fehlt", "A file is required.");

      const zerlegung = await zerlegeBlatt(await teil.toBuffer());
      verknuepfeDateien(zerlegung, dateienNachName(ctx, m, id));
      const fehler = zerlegung.beanstandungen.filter((b) => b.art === "fehler");
      if (fehler.length > 0) {
        throw badRequest("blatt-fehlerhaft", "The sheet has blocking issues.", {
          beanstandungen: fehler,
        });
      }
      const bericht = saeAus(ctx, m, id, k.schluessel, zerlegung.aussaat);
      ergaenzeSprachen(ctx, m, id, zerlegung.ueberblick.sprachen);
      halteFest(req, m, id, "excel", {
        datei: teil.filename,
        items: bericht.items,
        eigenschaften: bericht.eigenschaften,
      });
      return { ...bericht, beanstandungen: zerlegung.beanstandungen };
    });

    scope.get("/api/konnektoren/:id/excel", async (req, reply) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      const k = holeKonnektor(ctx, m, id);
      const daten = await baueBlatt(holeBestand(ctx, m, id));
      void reply.header(
        "content-type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      void reply.header("content-disposition", `attachment; filename="${k.name}.xlsx"`);
      return daten;
    });

    /** Der ganze Konnektor als ZIP: Daten, Dokumente, Einstellungen. */
    scope.get("/api/konnektoren/:id/paket", async (req, reply) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      holeKonnektor(ctx, m, id);
      const { dateiname, daten } = await baueP(ctx, m, id);
      void reply.header("content-type", "application/zip");
      void reply.header("content-disposition", `attachment; filename="${dateiname}"`);
      return daten;
    });

    /**
     * Ein Paket einlesen.
     *
     * `?ueber=<konnektorId>` überschreibt einen bestehenden Konnektor, sonst entsteht ein
     * neuer. Die Oberfläche warnt vorher, was dabei verloren geht.
     */
    scope.post("/api/konnektoren/paket", async (req) => {
      const m = mandant(ctx, req);
      const teil = await req.file();
      if (teil === undefined) throw badRequest("datei-fehlt", "A file is required.");
      const ueber = (req.query as { ueber?: string }).ueber;
      const neu = ueber === undefined || ueber === "";
      const bericht = await lisP(
        ctx,
        m,
        await teil.toBuffer(),
        neu ? { art: "neu" } : { art: "ueber", konnektorId: ueber },
      );
      halteFest(req, m, bericht.konnektorId, "paket", { datei: teil.filename, neu });
      return bericht;
    });

    scope.get("/api/konnektoren/:id/einstellungen", (req) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      return holeEinstellungen(ctx, m, id);
    });

    scope.put("/api/konnektoren/:id/einstellungen", (req) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      const aenderung = (req.body ?? {}) as Record<string, unknown>;
      const ergebnis = setzeEinstellungen(ctx, m, id, aenderung);
      halteFest(req, m, id, "einstellungen", { felder: Object.keys(aenderung) });
      return ergebnis;
    });

    scope.get("/api/konnektoren/:id/hinweise", (req) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      holeKonnektor(ctx, m, id);
      return pruefeDaten(ctx, m, id);
    });

    scope.get("/api/konnektoren/:id/verlauf", (req) => {
      const m = mandant(ctx, req);
      const { id } = req.params as { id: string };
      holeKonnektor(ctx, m, id);
      return { eintraege: leseVerlauf(ctx, m, id) };
    });

    fertig();
  });
}
