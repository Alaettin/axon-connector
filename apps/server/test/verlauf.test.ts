import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mandanten } from "../src/db/schema.steuer.js";
import { legeKonnektorAn } from "../src/services/konnektoren.js";
import { leseVerlauf, vermerke, VERLAUF_HOECHSTENS } from "../src/services/verlauf.js";
import { BENUTZER, baueEinen, type Pruefstand } from "./helpers/app.js";

let stand: Pruefstand;
let kekse: string;
let m: string;

beforeEach(async () => {
  stand = await baueEinen();
  kekse = await stand.anmelden();
  m = stand.ctx.steuer.select({ id: mandanten.id }).from(mandanten).all()[0]?.id as string;
});
afterEach(async () => {
  await stand.close();
});

function rufe(method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) {
  return stand.app.inject({
    method,
    url,
    headers: { cookie: kekse },
    ...(payload ? { payload } : {}),
  });
}

describe("Verlauf", () => {
  it("haelt fest, wer wann was am Konnektor geaendert hat", async () => {
    const angelegt = await rufe("POST", "/api/konnektoren", { name: "Pumpen" });
    const id = (angelegt.json() as { id: string }).id;
    await rufe("PUT", `/api/konnektoren/${id}`, { name: "Pumpen Süd" });
    await rufe("PUT", `/api/konnektoren/${id}/einstellungen`, { sprachen: ["de"] });
    await rufe("POST", `/api/konnektoren/${id}/schluessel`);

    const antwort = await rufe("GET", `/api/konnektoren/${id}/verlauf`);
    const eintraege = (
      antwort.json() as {
        eintraege: { art: string; wer: string; angaben: Record<string, unknown> }[];
      }
    ).eintraege;
    expect(eintraege.map((e) => e.art)).toEqual([
      "schluessel",
      "einstellungen",
      "umbenannt",
      "angelegt",
    ]);
    expect(eintraege.every((e) => e.wer === BENUTZER)).toBe(true);
    expect(eintraege[2]?.angaben).toEqual({ von: "Pumpen", nach: "Pumpen Süd" });
  });

  it("vermerkt einen abgelehnten Aufruf nicht", async () => {
    const k = legeKonnektorAn(stand.ctx, m, "Pumpen");
    const abgelehnt = await rufe("PUT", `/api/konnektoren/${k.id}`, { name: "" });
    expect(abgelehnt.statusCode).toBe(400);
    expect(leseVerlauf(stand.ctx, m, k.id)).toHaveLength(0);
  });

  it(`behaelt hoechstens ${String(VERLAUF_HOECHSTENS)} Eintraege je Konnektor`, () => {
    const k = legeKonnektorAn(stand.ctx, m, "Viel");
    for (let i = 0; i < VERLAUF_HOECHSTENS + 5; i += 1) {
      vermerke(stand.ctx, m, k.id, "x", "aenderungen", { anzahl: i }, 1_000 + i);
    }
    const alle = leseVerlauf(stand.ctx, m, k.id, VERLAUF_HOECHSTENS * 2);
    expect(alle).toHaveLength(VERLAUF_HOECHSTENS);
    // Die juengsten bleiben.
    expect(alle[0]?.angaben).toEqual({ anzahl: VERLAUF_HOECHSTENS + 4 });
  });
});
