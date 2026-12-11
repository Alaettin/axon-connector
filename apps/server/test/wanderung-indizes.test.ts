import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildServer, type GebauterServer } from "../src/app.js";
import { readEnv } from "../src/env.js";
import { mandanten } from "../src/db/schema.steuer.js";
import { vergissAlles } from "../src/konnektorapi/aufloesung.js";
import { vergissAufraeumstand } from "../src/services/protokoll.js";
import { BENUTZER, MIGRATIONEN, PASSWORT, type Pruefstand } from "./helpers/app.js";
import { ITEM, legeProbeAn } from "./helpers/konnektor.js";

/**
 * Die Wanderung `0002_ohne_doppelte_indizes` an einer Datei im **alten** Schemastand.
 *
 * Das ist der Fall der Live-Instanz: dort liegen Mandantendateien, die mit 0000 und 0001
 * angelegt wurden, und sie werden beim ersten Oeffnen nach dem Rollout gewandert. Der Test
 * baut genau so eine Datei, oeffnet sie danach mit dem neuen Stand und verlangt, dass jede
 * Antwort der oeffentlichen API und der Bestand der Oberflaeche **gleich** bleiben, nicht nur
 * der Status.
 */

let verzeichnisse: string[] = [];
let offen: GebauterServer[] = [];

afterEach(async () => {
  for (const s of offen) await s.close();
  for (const v of verzeichnisse) rmSync(v, { recursive: true, force: true });
  offen = [];
  verzeichnisse = [];
});

/** Ein Migrationsordner, der nach `bis` aufhoert: der Stand vor dieser Runde. */
function alterMigrationsordner(bis: number): string {
  const ziel = mkdtempSync(join(tmpdir(), "axon-alte-migrationen-"));
  verzeichnisse.push(ziel);
  cpSync(MIGRATIONEN.mandant, ziel, { recursive: true });
  const journalPfad = join(ziel, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPfad, "utf8")) as { entries: { idx: number }[] };
  journal.entries = journal.entries.filter((e) => e.idx <= bis);
  writeFileSync(journalPfad, JSON.stringify(journal));
  return ziel;
}

async function starte(dataDir: string, mandantOrdner: string): Promise<Pruefstand> {
  const env = readEnv({
    DATA_DIR: dataDir,
    AUTH_MODE: "passwort",
    AUTH_USERNAME: BENUTZER,
    AUTH_PASSWORD: PASSWORT,
    SESSION_SECRET: "test-geheimnis-mit-mehr-als-32-zeichen-laenge",
    LOG_LEVEL: "silent",
  });
  const server = await buildServer(env, { steuer: MIGRATIONEN.steuer, mandant: mandantOrdner });
  await server.app.ready();
  offen.push(server);
  const anmelden = async () => {
    const antwort = await server.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { benutzer: BENUTZER, passwort: PASSWORT },
    });
    return antwort.cookies.map((k) => `${k.name}=${k.value}`).join("; ");
  };
  return {
    app: server.app,
    ctx: server.ctx,
    env,
    dataDir,
    anmelden,
    close: () => server.close(),
  };
}

/** Alles, was nach aussen geht, als vergleichbarer Text. */
async function aufnahme(stand: Pruefstand, wurzel: string, konnektorId: string) {
  const kekse = await stand.anmelden();
  const holen = async (method: "GET" | "POST", url: string, payload?: unknown) => {
    const a = await stand.app.inject({
      method,
      url,
      ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
      headers: { cookie: kekse },
    });
    return `${String(a.statusCode)} ${a.body}`;
  };
  return {
    health: await holen("GET", `${wurzel}/health`),
    versions: await holen("GET", `${wurzel}/versions`),
    model: await holen("GET", `${wurzel}/model`),
    ids: await holen("GET", `${wurzel}/product/ids`),
    baum: await holen("GET", `${wurzel}/product/hierarchies`),
    ebenen: await holen("GET", `${wurzel}/product/hierarchy/levels`),
    pfad: await holen("GET", `${wurzel}/product/${ITEM}/hierarchy`),
    werte: await holen("POST", `${wurzel}/product/${ITEM}/values`, {}),
    werteDe: await holen("POST", `${wurzel}/product/${ITEM}/values`, {
      propertiesWithLanguage: { languages: ["de"], propertyIds: [] },
    }),
    dokumente: await holen("POST", `${wurzel}/product/${ITEM}/documents`, {
      propertyIds: ["Doc1DigitalFile", "Step"],
      languages: [],
    }),
    bestand: await holen("GET", `/api/konnektoren/${konnektorId}/bestand`),
  };
}

describe("Wanderung 0002 an einer Datei im alten Stand", () => {
  it("liefert danach jede Antwort genau wie vorher und hat die Indizes nicht mehr", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "axon-wanderung-"));
    verzeichnisse.push(dataDir);

    // 1. Der alte Stand: nur 0000 und 0001, und Daten darin.
    const alt = await starte(dataDir, alterMigrationsordner(1));
    await alt.anmelden();
    const probe = await legeProbeAn(alt);
    const indizesVorher = alt.ctx.mandanten
      .hole(probe.mandantId)
      .all<{ name: string }>("select name from sqlite_master where type = 'index'")
      .map((z) => z.name);
    expect(indizesVorher).toContain("wert_heiss");
    expect(indizesVorher).toContain("eigenschaft_property");
    const vorher = await aufnahme(alt, probe.wurzel, probe.konnektorId);
    await alt.close();
    offen = offen.filter((s) => s.app !== alt.app);

    // 2. Derselbe Ordner mit dem neuen Stand.
    vergissAlles();
    vergissAufraeumstand();
    const neu = await starte(dataDir, MIGRATIONEN.mandant);
    const mandantId = neu.ctx.steuer.select({ id: mandanten.id }).from(mandanten).all()[0]?.id as string;
    expect(mandantId).toBe(probe.mandantId);
    const nachher = await aufnahme(neu, probe.wurzel, probe.konnektorId);

    const indizesNachher = neu.ctx.mandanten
      .hole(mandantId)
      .all<{ name: string }>("select name from sqlite_master where type = 'index'")
      .map((z) => z.name);
    expect(indizesNachher).not.toContain("wert_heiss");
    expect(indizesNachher).not.toContain("eigenschaft_property");
    expect(indizesNachher).toContain("wert_je_sprache");

    // Jede Antwort gleich, Zeichen fuer Zeichen. Der Status steht mit im Text.
    for (const schluessel of Object.keys(vorher) as (keyof typeof vorher)[]) {
      expect(nachher[schluessel], schluessel).toBe(vorher[schluessel]);
    }
    expect(vorher.werte.startsWith("200 ")).toBe(true);
    expect(vorher.dokumente.startsWith("200 ")).toBe(true);
  });
});
