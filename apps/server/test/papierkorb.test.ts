import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mandanten } from "../src/db/schema.steuer.js";
import { vergissAlles } from "../src/konnektorapi/aufloesung.js";
import {
  leerePapierkorb,
  legeInPapierkorb,
  legeKonnektorAn,
  listePapierkorb,
  PAPIERKORB_TAGE,
} from "../src/services/konnektoren.js";
import { baueEinen, type Pruefstand } from "./helpers/app.js";

let stand: Pruefstand;
let kekse: string;
let m: string;
const TAG = 24 * 60 * 60 * 1000;

beforeEach(async () => {
  stand = await baueEinen();
  kekse = await stand.anmelden();
  vergissAlles();
  m = stand.ctx.steuer.select({ id: mandanten.id }).from(mandanten).all()[0]?.id as string;
});
afterEach(async () => {
  await stand.close();
});

async function rufe(method: "GET" | "POST" | "DELETE", url: string, payload?: object) {
  return stand.app.inject({
    method,
    url,
    headers: { cookie: kekse },
    ...(payload ? { payload } : {}),
  });
}

async function liste() {
  const a = await rufe("GET", "/api/konnektoren");
  return a.json() as {
    konnektoren: { id: string; anzeigename: string; name: string; basisAdresse: string }[];
    papierkorb: { id: string; anzeigename: string; endgueltigAm: number }[];
    kontingente: Record<string, { konnektoren: { belegt: number } }>;
  };
}

describe("Papierkorb", () => {
  it("nimmt einen entfernten Konnektor vom Netz und gibt ihn mit derselben Adresse zurueck", async () => {
    const k = legeKonnektorAn(stand.ctx, m, "Pumpen");
    const vorher = (await liste()).konnektoren[0]?.basisAdresse ?? "";
    const pfad = new URL(vorher).pathname;
    expect((await stand.app.inject({ method: "GET", url: `${pfad}/health` })).statusCode).toBe(200);

    expect((await rufe("DELETE", `/api/konnektoren/${k.id}`)).statusCode).toBe(200);
    expect((await stand.app.inject({ method: "GET", url: `${pfad}/health` })).statusCode).toBe(401);
    const danach = await liste();
    expect(danach.konnektoren).toHaveLength(0);
    expect(danach.papierkorb.map((e) => e.anzeigename)).toEqual(["Pumpen"]);
    expect(danach.kontingente[m]?.konnektoren.belegt).toBe(0);

    const zurueck = await rufe("POST", `/api/konnektoren/${k.id}/wiederherstellen`);
    expect(zurueck.statusCode).toBe(200);
    expect((zurueck.json() as { basisAdresse: string }).basisAdresse).toBe(vorher);
    expect((await stand.app.inject({ method: "GET", url: `${pfad}/health` })).statusCode).toBe(200);
    const wieder = await liste();
    expect(wieder.papierkorb).toHaveLength(0);
    expect(wieder.kontingente[m]?.konnektoren.belegt).toBe(1);
  });

  it("haengt beim Wiederherstellen eine Nummer an, wenn der Name inzwischen vergeben ist", async () => {
    const alt = legeKonnektorAn(stand.ctx, m, "Pumpen");
    await rufe("DELETE", `/api/konnektoren/${alt.id}`);
    const neu = legeKonnektorAn(stand.ctx, m, "Pumpen");
    // Das Kuerzel bleibt fuer den im Papierkorb reserviert.
    expect(neu.name).toBe("pumpen-2");

    await rufe("POST", `/api/konnektoren/${alt.id}/wiederherstellen`);
    const namen = (await liste()).konnektoren.map((k) => k.anzeigename).sort();
    expect(namen).toEqual(["Pumpen", "Pumpen (2)"]);
  });

  it(`loescht erst nach ${String(PAPIERKORB_TAGE)} Tagen endgueltig`, async () => {
    const k = legeKonnektorAn(stand.ctx, m, "Alt");
    const jetzt = Date.now();
    legeInPapierkorb(stand.ctx, m, k.id, jetzt);

    expect(await leerePapierkorb(stand.ctx, m, jetzt + (PAPIERKORB_TAGE - 1) * TAG)).toBe(0);
    expect(listePapierkorb(stand.ctx, m)).toHaveLength(1);
    expect(await leerePapierkorb(stand.ctx, m, jetzt + (PAPIERKORB_TAGE + 1) * TAG)).toBe(1);
    expect(listePapierkorb(stand.ctx, m)).toHaveLength(0);
  });

  it("loescht mit endgueltig=1 sofort und ohne Papierkorb", async () => {
    const k = legeKonnektorAn(stand.ctx, m, "Weg");
    expect((await rufe("DELETE", `/api/konnektoren/${k.id}?endgueltig=1`)).statusCode).toBe(200);
    const stand2 = await liste();
    expect(stand2.konnektoren).toHaveLength(0);
    expect(stand2.papierkorb).toHaveLength(0);
  });

  it("loescht auch aus dem Papierkorb heraus endgueltig, ohne den Zaehler doppelt zu senken", async () => {
    const a = legeKonnektorAn(stand.ctx, m, "A");
    legeKonnektorAn(stand.ctx, m, "B");
    await rufe("DELETE", `/api/konnektoren/${a.id}`);
    await rufe("DELETE", `/api/konnektoren/${a.id}?endgueltig=1`);
    const s = await liste();
    expect(s.papierkorb).toHaveLength(0);
    expect(s.kontingente[m]?.konnektoren.belegt).toBe(1);
  });
});
