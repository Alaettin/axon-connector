import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { baueEinen, type Pruefstand } from "./helpers/app.js";

let stand: Pruefstand;
let kekse: string;

beforeEach(async () => {
  stand = await baueEinen();
  kekse = await stand.anmelden();
});
afterEach(async () => {
  await stand.close();
});

async function anlegen(name: string): Promise<{ id: string; schluessel: string; name: string }> {
  const a = await stand.app.inject({
    method: "POST",
    url: "/api/konnektoren",
    headers: { cookie: kekse },
    payload: { name },
  });
  return a.json();
}

async function sprachen(id: string): Promise<string[]> {
  const a = await stand.app.inject({
    method: "GET",
    url: `/api/konnektoren/${id}/einstellungen`,
    headers: { cookie: kekse },
  });
  return (a.json() as { sprachen: string[] }).sprachen;
}

describe("Beispielkonnektor", () => {
  it("legt einen gefuellten Konnektor an, der ueber die oeffentliche API antwortet", async () => {
    const antwort = await stand.app.inject({
      method: "POST",
      url: "/api/konnektoren/beispiel",
      headers: { cookie: kekse },
      payload: {},
    });
    expect(antwort.statusCode).toBe(201);
    const k = antwort.json() as { id: string; schluessel: string; name: string; anzeigename: string };
    expect(k.anzeigename).toBe("Beispiel");

    const ids = await stand.app.inject({ method: "GET", url: `/c/${k.schluessel}/${k.name}/product/ids` });
    expect(ids.statusCode).toBe(200);
    expect(ids.json()).toEqual(expect.arrayContaining(["SM-1000-001", "SM-2000-014", "FI-7500-203"]));
    expect(await sprachen(k.id)).toEqual(["de", "en"]);
  });

  it("zaehlt den Namen hoch, statt am zweiten Beispiel zu scheitern", async () => {
    const zweimal = async () =>
      (
        await stand.app.inject({
          method: "POST",
          url: "/api/konnektoren/beispiel",
          headers: { cookie: kekse },
          payload: {},
        })
      ).json() as { anzeigename: string };
    expect((await zweimal()).anzeigename).toBe("Beispiel");
    expect((await zweimal()).anzeigename).toBe("Beispiel (2)");
  });
});

describe("Excel-Import", () => {
  it("uebernimmt die Sprachen aus dem Blatt in die gepflegte Liste", async () => {
    const k = await anlegen("excel-sprachen");
    expect(await sprachen(k.id)).toEqual([]);

    const grenze = "----axonpruefung";
    const rumpf = Buffer.concat([
      Buffer.from(
        `--${grenze}\r\nContent-Disposition: form-data; name="datei"; filename="blatt.xlsx"\r\n` +
          `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n`,
      ),
      readFileSync(new URL("./fixtures/blatt.xlsx", import.meta.url)),
      Buffer.from(`\r\n--${grenze}--\r\n`),
    ]);
    const antwort = await stand.app.inject({
      method: "POST",
      url: `/api/konnektoren/${k.id}/excel`,
      headers: { cookie: kekse, "content-type": `multipart/form-data; boundary=${grenze}` },
      payload: rumpf,
    });
    expect(antwort.statusCode).toBe(200);
    expect(await sprachen(k.id)).toEqual(["de", "en"]);
  });
});
