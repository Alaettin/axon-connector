import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { baueEinen, type Pruefstand } from "./helpers/app.js";
import { legeProbeAn, type Probe } from "./helpers/konnektor.js";

let stand: Pruefstand;
let probe: Probe;
let kekse: string;

beforeEach(async () => {
  stand = await baueEinen();
  kekse = await stand.anmelden();
  probe = await legeProbeAn(stand);
});
afterEach(async () => {
  await stand.close();
});

describe("Monitoring: Endpunkt eines Abrufs", () => {
  it("nennt bei einem unbekannten Pfad den gerufenen Pfad, ohne den Schluessel", async () => {
    const falsch = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/prodcut/ids` });
    expect(falsch.statusCode).toBe(404);
    await stand.app.inject({ method: "GET", url: `${probe.wurzel}/model` });

    const antwort = await stand.app.inject({
      method: "GET",
      url: `/api/konnektoren/${probe.konnektorId}/monitoring`,
      headers: { cookie: kekse },
    });
    const endpunkte = (antwort.json() as { letzte: { endpunkt: string }[] }).letzte.map(
      (z) => z.endpunkt,
    );
    expect(endpunkte).toContain("/c/:schluessel/:name/prodcut/ids");
    expect(endpunkte).toContain("/c/:schluessel/:name/model");
    expect(endpunkte.join(" ")).not.toContain(probe.schluessel);
  });

  it("nennt am Konnektor den ersten Abruf, vorher null", async () => {
    const holen = async () =>
      (
        (
          await stand.app.inject({
            method: "GET",
            url: `/api/konnektoren/${probe.konnektorId}`,
            headers: { cookie: kekse },
          })
        ).json() as { ersterAbrufAm: number | null }
      ).ersterAbrufAm;
    expect(await holen()).toBeNull();
    const vorher = Date.now();
    await stand.app.inject({ method: "GET", url: `${probe.wurzel}/health` });
    expect(await holen()).toBeGreaterThanOrEqual(vorher);
  });
});
