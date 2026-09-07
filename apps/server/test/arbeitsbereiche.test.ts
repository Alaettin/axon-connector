import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { mandanten, mitgliedschaften } from "../src/db/schema.steuer.js";
import {
  arbeitsbereicheVon,
  darfNutzen,
  sicherstellenArbeitsbereiche,
} from "../src/services/mandanten.js";
import { baueEinen, BENUTZER, type Pruefstand } from "./helpers/app.js";

/**
 * Arbeitsbereiche: der eigene und die der Organisationen.
 *
 * Ein Arbeitsbereich ist hier **eine Datei**, und darin liegt die Isolation. Was hier gemessen
 * wird, ist deshalb beides: dass die Zeilen stimmen und dass die Datei entsteht.
 *
 * Die Organisationen kommen sonst vom Hub; hier werden sie unmittelbar uebergeben, damit die
 * Pruefung nicht am Netz haengt. Der Weg dorthin (`services/organisationen.ts`) ist eine
 * Abfrage und wird im Rundlauf gegen den laufenden Dienst belegt.
 */

const ICH = "nutzer-1";
const ANDERER = "nutzer-2";

let stand: Pruefstand;

beforeEach(async () => {
  stand = await baueEinen();
});
afterEach(async () => {
  await stand.close();
});

function bereiche(nutzerId: string) {
  return arbeitsbereicheVon(stand.ctx, nutzerId, nutzerId);
}

describe("Der Arbeitsbereich einer Organisation", () => {
  it("entsteht samt Datei, und die Zugehoerigkeit steht daran", () => {
    sicherstellenArbeitsbereiche(stand.ctx, ICH, "Ich", [{ id: "org-1", name: "Neoception" }]);

    const alle = bereiche(ICH);
    expect(alle).toHaveLength(2);
    // Der persoenliche steht vorn: er ist die Vorgabe beim Anlegen.
    expect(alle[0]?.organisationId ?? null).toBeNull();
    expect(alle[1]?.name).toBe("Neoception");

    const datei = join(stand.env.mandantenDir, `${alle[1]?.id ?? ""}.db`);
    expect(existsSync(datei)).toBe(true);
  });

  it("wird geteilt: zwei Nutzer, ein Bereich", () => {
    sicherstellenArbeitsbereiche(stand.ctx, ICH, "Ich", [{ id: "org-1", name: "Neoception" }]);
    sicherstellenArbeitsbereiche(stand.ctx, ANDERER, "Du", [{ id: "org-1", name: "Neoception" }]);

    const meiner = bereiche(ICH)[1];
    const seiner = bereiche(ANDERER)[1];
    expect(meiner?.id).toBe(seiner?.id);

    // Und die persoenlichen sind trotzdem zwei verschiedene.
    expect(bereiche(ICH)[0]?.id).not.toBe(bereiche(ANDERER)[0]?.id);
  });

  it("uebernimmt eine Umbenennung aus dem Hub", () => {
    sicherstellenArbeitsbereiche(stand.ctx, ICH, "Ich", [{ id: "org-1", name: "Neoception" }]);
    const vorher = bereiche(ICH)[1]?.id;
    sicherstellenArbeitsbereiche(stand.ctx, ICH, "Ich", [{ id: "org-1", name: "Neoception GmbH" }]);

    const nachher = bereiche(ICH)[1];
    expect(nachher?.id).toBe(vorher);
    expect(nachher?.name).toBe("Neoception GmbH");
  });
});

describe("Wer nicht mehr dazugehoert", () => {
  it("verliert den Zugang, und der Bereich bleibt stehen", () => {
    sicherstellenArbeitsbereiche(stand.ctx, ICH, "Ich", [{ id: "org-1", name: "Neoception" }]);
    const bereichId = bereiche(ICH)[1]?.id ?? "";
    expect(darfNutzen(stand.ctx, ICH, bereichId)).toBe(true);

    // Der Hub nennt die Organisation nicht mehr.
    sicherstellenArbeitsbereiche(stand.ctx, ICH, "Ich", []);

    expect(darfNutzen(stand.ctx, ICH, bereichId)).toBe(false);
    expect(bereiche(ICH)).toHaveLength(1);
    // Der Mandant selbst bleibt: hier endet ein Zugang, geloescht wird nichts.
    const zeile = stand.ctx.steuer
      .select({ id: mandanten.id })
      .from(mandanten)
      .where(eq(mandanten.id, bereichId))
      .get();
    expect(zeile?.id).toBe(bereichId);
  });

  it("behaelt in jedem Fall seinen persoenlichen Bereich", () => {
    sicherstellenArbeitsbereiche(stand.ctx, ICH, "Ich", []);
    const eigener = bereiche(ICH)[0]?.id ?? "";

    // Der Fall, an dem eine SQL-Bedingung mit `not in ()` scheitert: eine leere Liste.
    sicherstellenArbeitsbereiche(stand.ctx, ICH, "Ich", []);

    expect(darfNutzen(stand.ctx, ICH, eigener)).toBe(true);
    expect(
      stand.ctx.steuer
        .select({ nutzerId: mitgliedschaften.nutzerId })
        .from(mitgliedschaften)
        .where(eq(mitgliedschaften.nutzerId, ICH))
        .all(),
    ).toHaveLength(1);
  });

  it("laesst bei einer Stoerung des Hubs alles, wie es ist", () => {
    sicherstellenArbeitsbereiche(stand.ctx, ICH, "Ich", [{ id: "org-1", name: "Neoception" }]);
    // `null` heisst: der Hub hat nicht geantwortet.
    sicherstellenArbeitsbereiche(stand.ctx, ICH, "Ich", null);
    expect(bereiche(ICH)).toHaveLength(2);
  });
});

describe("Ein Konnektor der Organisation", () => {
  it("ist fuer beide Mitglieder da und fuer einen Fremden nicht", async () => {
    const kekse = await stand.anmelden();
    // Der angemeldete Nutzer im Passwortbetrieb heisst `einzelbenutzer`; die Organisation
    // bekommt er hier von Hand, so wie sonst der Hub sie meldet.
    const ich = stand.ctx.steuer
      .select({ nutzerId: mitgliedschaften.nutzerId })
      .from(mitgliedschaften)
      .get();
    const nutzerId = ich?.nutzerId ?? BENUTZER;
    sicherstellenArbeitsbereiche(stand.ctx, nutzerId, "Ich", [{ id: "org-1", name: "Team" }]);
    const org = bereiche(nutzerId)[1]?.id ?? "";

    const angelegt = await stand.app.inject({
      method: "POST",
      url: "/api/konnektoren",
      headers: { cookie: kekse },
      payload: { name: "geteilt", arbeitsbereich: org },
    });
    expect(angelegt.statusCode).toBe(201);
    const k = angelegt.json() as { id: string };

    // In der Liste steht er, mit seinem Arbeitsbereich.
    const liste = await stand.app.inject({
      method: "GET",
      url: "/api/konnektoren",
      headers: { cookie: kekse },
    });
    const rumpf = liste.json() as {
      konnektoren: { id: string; arbeitsbereich: { id: string; organisation: boolean } }[];
    };
    const zeile = rumpf.konnektoren.find((eintrag) => eintrag.id === k.id);
    expect(zeile?.arbeitsbereich.id).toBe(org);
    expect(zeile?.arbeitsbereich.organisation).toBe(true);

    // Und jetzt wird die Zugehoerigkeit zurueckgenommen: derselbe Konnektor, dieselbe
    // Kennung, und die Antwort ist 404 und nicht 403.
    sicherstellenArbeitsbereiche(stand.ctx, nutzerId, "Ich", []);
    const danach = await stand.app.inject({
      method: "GET",
      url: `/api/konnektoren/${k.id}`,
      headers: { cookie: kekse },
    });
    expect(danach.statusCode).toBe(404);
  });

  it("wird ohne Angabe im persoenlichen Bereich angelegt", async () => {
    const kekse = await stand.anmelden();
    const angelegt = await stand.app.inject({
      method: "POST",
      url: "/api/konnektoren",
      headers: { cookie: kekse },
      payload: { name: "privat" },
    });
    expect(angelegt.statusCode).toBe(201);

    const liste = await stand.app.inject({
      method: "GET",
      url: "/api/konnektoren",
      headers: { cookie: kekse },
    });
    const rumpf = liste.json() as {
      konnektoren: { name: string; arbeitsbereich: { organisation: boolean } }[];
    };
    expect(rumpf.konnektoren.find((k) => k.name === "privat")?.arbeitsbereich.organisation).toBe(
      false,
    );
  });

  it("laesst sich nicht in einem fremden Arbeitsbereich anlegen", async () => {
    const kekse = await stand.anmelden();
    sicherstellenArbeitsbereiche(stand.ctx, ANDERER, "Du", [{ id: "org-2", name: "Fremd" }]);
    const fremder = bereiche(ANDERER)[1]?.id ?? "";

    const versuch = await stand.app.inject({
      method: "POST",
      url: "/api/konnektoren",
      headers: { cookie: kekse },
      payload: { name: "einbruch", arbeitsbereich: fremder },
    });
    expect(versuch.statusCode).toBe(404);
  });
});
