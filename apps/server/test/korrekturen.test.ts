import { eq } from "drizzle-orm";
import { unzipSync, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { kontingente, zaehler } from "../src/db/schema.steuer.js";
import { wendeAn } from "../src/services/aenderungen.js";
import { holeBestand, holeDateien } from "../src/services/bestand.js";
import { setzeEinstellungen } from "../src/services/konnektorEinstellungen.js";
import { entferneKonnektor, erneuereSchluessel } from "../src/services/konnektoren.js";
import { baueP, lisP } from "../src/services/paket.js";
import { baueEinen, type Pruefstand } from "./helpers/app.js";
import { ITEM, legeProbeAn, type Probe } from "./helpers/konnektor.js";

/**
 * Sieben Fehler aus der Durchsicht vom 11.12.2026. Keiner davon hat vorher einen Test rot
 * gemacht, jeder lieferte still eine falsche Zahl oder einen falschen Zustand.
 */

let stand: Pruefstand;
let probe: Probe;

beforeEach(async () => {
  stand = await baueEinen();
  await stand.anmelden();
  probe = await legeProbeAn(stand);
});
afterEach(async () => {
  await stand.close();
});

const zaehlerstand = () =>
  stand.ctx.steuer.select().from(zaehler).where(eq(zaehler.mandantId, probe.mandantId)).get();

describe("„belegt\" im Bestand", () => {
  it("zaehlt nur die Werte dieses Konnektors, nicht die eines Nachbarn", async () => {
    await legeProbeAn(stand, "nachbar");
    // Im ersten Konnektor das Bild entfernen. Der Nachbar hat seins noch.
    wendeAn(stand.ctx, probe.mandantId, probe.konnektorId, probe.schluessel, [
      { art: "wert", itemId: ITEM, propertyId: "Image", wert: "", dateiId: null },
    ]);
    const bestand = holeBestand(stand.ctx, probe.mandantId, probe.konnektorId);
    expect(bestand.eigenschaften.find((e) => e.propertyId === "Image")?.belegt).toBe(0);
  });
});

describe("Asset-Kontingent", () => {
  const setzeGrenze = (n: number) =>
    stand.ctx.steuer
      .update(kontingente)
      .set({ maxAssets: n })
      .where(eq(kontingente.mandantId, probe.mandantId))
      .run();

  it("zaehlt die Assets nach der Aussaat und nach dem Loeschen", async () => {
    expect(zaehlerstand()?.assets).toBe(2);
    const zweiter = await legeProbeAn(stand, "zweiter");
    expect(zaehlerstand()?.assets).toBe(4);
    await entferneKonnektor(stand.ctx, probe.mandantId, zweiter.konnektorId);
    expect(zaehlerstand()?.assets).toBe(2);
  });

  it("zaehlt neue Assets aus der Aenderungsliste", () => {
    wendeAn(stand.ctx, probe.mandantId, probe.konnektorId, probe.schluessel, [
      { art: "item-neu", itemId: "NEU-1" },
    ]);
    expect(zaehlerstand()?.assets).toBe(3);
  });

  it("lehnt Wachstum ueber die Grenze ab und laesst den Bestand unberuehrt", () => {
    setzeGrenze(3);
    expect(() =>
      wendeAn(stand.ctx, probe.mandantId, probe.konnektorId, probe.schluessel, [
        { art: "item-neu", itemId: "NEU-1" },
        { art: "item-neu", itemId: "NEU-2" },
      ]),
    ).toThrow(/quota/);
    const items = holeBestand(stand.ctx, probe.mandantId, probe.konnektorId).items;
    expect(items.map((i) => i.itemId)).not.toContain("NEU-1");
  });

  it("lehnt eine Aussaat ueber die Grenze ab", async () => {
    setzeGrenze(3);
    await expect(legeProbeAn(stand, "zweiter")).rejects.toThrow(/quota/);
  });

  it("laesst einen Bestand ueber der Grenze bearbeiten, solange er nicht waechst", () => {
    setzeGrenze(1);
    wendeAn(stand.ctx, probe.mandantId, probe.konnektorId, probe.schluessel, [
      { art: "wert", itemId: ITEM, propertyId: "SerialNumber", wert: "SN-neu" },
      { art: "item-weg", itemId: "VNDP77EV202504292" },
      { art: "item-neu", itemId: "ERSATZ" },
    ]);
    expect(zaehlerstand()?.assets).toBe(2);
  });
});

describe("Konnektor entfernen", () => {
  it("gibt auch die kleinen Dateien aus der Mandanten-DB im Kontingent frei", async () => {
    // Die Probe traegt ein kleines Bild in der DB und zwei grosse Dateien in der Ablage.
    expect(zaehlerstand()?.ablageBytes).toBeGreaterThan(200_000);
    await entferneKonnektor(stand.ctx, probe.mandantId, probe.konnektorId);
    expect(zaehlerstand()?.ablageBytes).toBe(0);
  });

  it("macht die Adresse sofort ungueltig, nicht erst nach der Frist des Vorrats", async () => {
    const vorher = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/versions` });
    expect(vorher.statusCode).toBe(200);
    await entferneKonnektor(stand.ctx, probe.mandantId, probe.konnektorId);
    const nachher = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/versions` });
    expect(nachher.statusCode).toBe(401);
  });
});

describe("Schluessel erneuern", () => {
  it("macht den alten Schluessel sofort ungueltig", async () => {
    const vorher = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/versions` });
    expect(vorher.statusCode).toBe(200);
    erneuereSchluessel(stand.ctx, probe.mandantId, probe.konnektorId);
    const nachher = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/versions` });
    expect(nachher.statusCode).toBe(401);
  });
});

describe("ETag", () => {
  for (const pfad of ["/model", "/product/hierarchies", "/product/hierarchy/levels"]) {
    it(`antwortet auf ${pfad} mit 304, wenn die Gegenseite den Stand hat`, async () => {
      const erst = await stand.app.inject({ method: "GET", url: `${probe.wurzel}${pfad}` });
      const etag = erst.headers.etag as string;
      expect(etag).toMatch(/^W\//);
      const zweit = await stand.app.inject({
        method: "GET",
        url: `${probe.wurzel}${pfad}`,
        headers: { "if-none-match": etag },
      });
      expect(zweit.statusCode).toBe(304);
      expect(zweit.body).toBe("");
    });
  }

  it("liefert nach dem Umschalten des Typformats wieder 200 mit neuem ETag", async () => {
    const erst = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/model` });
    const etag = erst.headers.etag as string;
    setzeEinstellungen(stand.ctx, probe.mandantId, probe.konnektorId, {
      propertyTypeFormat: "zeichenkette",
    });
    const zweit = await stand.app.inject({
      method: "GET",
      url: `${probe.wurzel}/model`,
      headers: { "if-none-match": etag },
    });
    expect(zweit.statusCode).toBe(200);
    expect(zweit.headers.etag).not.toBe(etag);
    expect((zweit.json() as { type: unknown }[])[0]?.type).toBe("Property");
  });

  it("liefert 200, wenn der ETag nicht passt", async () => {
    const antwort = await stand.app.inject({
      method: "GET",
      url: `${probe.wurzel}/model`,
      headers: { "if-none-match": 'W/"anderer-1"' },
    });
    expect(antwort.statusCode).toBe(200);
  });
});

describe("Paket ueber einen bestehenden Konnektor", () => {
  it("verdoppelt die Dateien nicht, auch beim zweiten Mal", async () => {
    const paket = await baueP(stand.ctx, probe.mandantId, probe.konnektorId);
    const bytesVorher = zaehlerstand()?.ablageBytes;
    for (let n = 0; n < 2; n += 1) {
      await lisP(stand.ctx, probe.mandantId, paket.daten, {
        art: "ueber",
        konnektorId: probe.konnektorId,
      });
    }
    const dateien = holeDateien(stand.ctx, probe.mandantId, probe.konnektorId);
    expect(dateien).toHaveLength(3);
    expect(dateien.every((d) => d.zuordnungen > 0)).toBe(true);
    expect(zaehlerstand()?.ablageBytes).toBe(bytesVorher);
  });

  it("laesst einen Wert aus, dessen Datei im Paket fehlt, statt ganz zu scheitern", async () => {
    const paket = await baueP(stand.ctx, probe.mandantId, probe.konnektorId);
    const eintraege = unzipSync(new Uint8Array(paket.daten));
    delete eintraege[`dateien/${probe.dateien.bild}`];
    const beschnitten = Buffer.from(zipSync(eintraege));

    const bericht = await lisP(stand.ctx, probe.mandantId, beschnitten, { art: "neu" });
    expect(bericht.warnungen.some((w) => w.includes("Image") && w.includes("missing"))).toBe(true);
    const nachher = holeBestand(stand.ctx, probe.mandantId, bericht.konnektorId);
    expect(nachher.werte.some((w) => w.propertyId === "Image")).toBe(false);
    expect(nachher.werte.some((w) => w.propertyId === "Step")).toBe(true);
  });
});

describe("Bestand fuer die Oberflaeche", () => {
  it("laesst mit ?werte=keine alle Werte weg und sagt das in werteFuer", async () => {
    const kekse = await stand.anmelden();
    const antwort = await stand.app.inject({
      method: "GET",
      url: `/api/konnektoren/${probe.konnektorId}/bestand?werte=keine`,
      headers: { cookie: kekse },
    });
    const b = antwort.json() as { werte: unknown[]; werteFuer: unknown; items: unknown[] };
    expect(b.werte).toHaveLength(0);
    expect(b.werteFuer).toEqual([]);
    // Alles andere kommt wie vorher, das brauchen die uebrigen Bereiche.
    expect(b.items).toHaveLength(2);
  });

  it("liefert mit ?assets= die Werte genau dieser Assets", async () => {
    const kekse = await stand.anmelden();
    const antwort = await stand.app.inject({
      method: "GET",
      url: `/api/konnektoren/${probe.konnektorId}/bestand?assets=${ITEM}`,
      headers: { cookie: kekse },
    });
    const b = antwort.json() as { werte: { itemId: string }[]; werteFuer: unknown };
    expect(b.werteFuer).toEqual([ITEM]);
    expect(b.werte.length).toBeGreaterThan(0);
    expect(b.werte.every((w) => w.itemId === ITEM)).toBe(true);
  });

  it("liefert unter /werte nur die Werte der genannten Assets, ohne Struktur", async () => {
    const kekse = await stand.anmelden();
    /*
     * Das zweite Asset der Probe hat ab Werk keinen Wert. Ohne diesen hier liefe eine Abfrage,
     * die den Filter vergisst, trotzdem gruen: so stand es in der ersten Fassung des Tests.
     */
    const gesetzt = await stand.app.inject({
      method: "POST",
      url: `/api/konnektoren/${probe.konnektorId}/aenderungen`,
      headers: { cookie: kekse },
      payload: {
        aenderungen: [
          { art: "wert", itemId: "VNDP77EV202504292", propertyId: "SerialNumber", wert: "SN-2" },
        ],
      },
    });
    expect(gesetzt.statusCode).toBe(200);
    const alle = (
      await stand.app.inject({
        method: "GET",
        url: `/api/konnektoren/${probe.konnektorId}/bestand`,
        headers: { cookie: kekse },
      })
    ).json() as { werte: { itemId: string }[] };
    const antwort = await stand.app.inject({
      method: "GET",
      url: `/api/konnektoren/${probe.konnektorId}/werte?assets=${ITEM}`,
      headers: { cookie: kekse },
    });
    expect(antwort.statusCode).toBe(200);
    const w = antwort.json() as { werte: { itemId: string }[]; assets: string[]; items?: unknown };
    expect(w.assets).toEqual([ITEM]);
    expect(w.items).toBeUndefined();
    // Genau die Werte dieses Assets, nicht mehr und nicht weniger.
    expect(w.werte).toEqual(alle.werte.filter((x) => x.itemId === ITEM));
    expect(w.werte.length).toBeGreaterThan(0);
  });

  it("verweigert /werte ohne Asset, statt still alles zu liefern", async () => {
    const kekse = await stand.anmelden();
    const antwort = await stand.app.inject({
      method: "GET",
      url: `/api/konnektoren/${probe.konnektorId}/werte`,
      headers: { cookie: kekse },
    });
    expect(antwort.statusCode).toBe(400);
  });

  it("liefert ohne Parameter wie bisher alle Werte", async () => {
    const kekse = await stand.anmelden();
    const antwort = await stand.app.inject({
      method: "GET",
      url: `/api/konnektoren/${probe.konnektorId}/bestand`,
      headers: { cookie: kekse },
    });
    const b = antwort.json() as { werte: unknown[]; werteFuer: unknown };
    expect(b.werteFuer).toBeNull();
    expect(b.werte.length).toBeGreaterThan(0);
  });

  it("nennt die Zuordnungen einer Datei", async () => {
    const kekse = await stand.anmelden();
    const antwort = await stand.app.inject({
      method: "GET",
      url: `/api/konnektoren/${probe.konnektorId}/dateien/${probe.dateien.datenblatt}/zuordnungen`,
      headers: { cookie: kekse },
    });
    expect(antwort.statusCode).toBe(200);
    // Das Datenblatt haengt an zwei Datenpunkten desselben Assets.
    expect((antwort.json() as { zuordnungen: unknown[] }).zuordnungen).toEqual([
      { itemId: ITEM, propertyId: "Doc1DigitalFile", sprache: "de" },
      { itemId: ITEM, propertyId: "Doc2Handbuch", sprache: "" },
    ]);
  });
});

describe("Verschieben", () => {
  const assets = () =>
    holeBestand(stand.ctx, probe.mandantId, probe.konnektorId).items.map((i) => i.itemId);
  const punkte = () =>
    holeBestand(stand.ctx, probe.mandantId, probe.konnektorId).eigenschaften.map(
      (e) => e.propertyId,
    );
  const an = (liste: Parameters<typeof wendeAn>[4]) =>
    wendeAn(stand.ctx, probe.mandantId, probe.konnektorId, probe.schluessel, liste);

  it("setzt ein Asset an den Anfang und zurueck ans Ende", () => {
    const [erstes, zweites] = assets();
    an([{ art: "item-verschieben", itemId: zweites as string, stelle: 0 }]);
    expect(assets()).toEqual([zweites, erstes]);
    // Ueber die Grenze hinaus wird geklemmt, nicht abgelehnt.
    an([{ art: "item-verschieben", itemId: zweites as string, stelle: 99 }]);
    expect(assets()).toEqual([erstes, zweites]);
  });

  it("setzt einen Datenpunkt an genau die genannte Stelle", () => {
    const vorher = punkte();
    const letzter = vorher.at(-1) as string;
    an([{ art: "eigenschaft-verschieben", propertyId: letzter, stelle: 1 }]);
    const erwartet = vorher.slice(0, -1);
    erwartet.splice(1, 0, letzter);
    expect(punkte()).toEqual(erwartet);
  });

  it("lehnt unbekannte Kennungen ab, ohne etwas zu aendern", () => {
    const vorher = punkte();
    expect(() =>
      an([
        { art: "eigenschaft-verschieben", propertyId: vorher[0] as string, stelle: 3 },
        { art: "eigenschaft-verschieben", propertyId: "GibtEsNicht", stelle: 0 },
      ]),
    ).toThrow(/Unknown propertyId/);
    expect(punkte()).toEqual(vorher);
    expect(() => an([{ art: "item-verschieben", itemId: "GibtEsNicht", stelle: 0 }])).toThrow(
      /Unknown itemId/,
    );
  });
});

describe("Konnektorliste", () => {
  it("nennt je Konnektor die Zahl seiner Assets, nicht die des Arbeitsbereichs", async () => {
    const nachbar = await legeProbeAn(stand, "nachbar");
    wendeAn(stand.ctx, nachbar.mandantId, nachbar.konnektorId, nachbar.schluessel, [
      { art: "item-neu", itemId: "NACHBAR-3" },
    ]);
    const kekse = await stand.anmelden();
    const antwort = await stand.app.inject({
      method: "GET",
      url: "/api/konnektoren",
      headers: { cookie: kekse },
    });
    const liste = (antwort.json() as { konnektoren: { id: string; assets: number }[] }).konnektoren;
    expect(liste.find((k) => k.id === probe.konnektorId)?.assets).toBe(2);
    expect(liste.find((k) => k.id === nachbar.konnektorId)?.assets).toBe(3);
  });
});
