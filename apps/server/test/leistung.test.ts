import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mandanten } from "../src/db/schema.steuer.js";
import { vergissAlles } from "../src/konnektorapi/aufloesung.js";
import { saeAus, type AussaatWert } from "../src/services/aussaat.js";
import { legeKonnektorAn } from "../src/services/konnektoren.js";
import { baueEinen, type Pruefstand } from "./helpers/app.js";

/**
 * Der heisse Pfad, gemessen.
 *
 * `Datenhaltung.md` nennt als Zielwert **p95 unter 20 ms** fuer ein Item mit 50
 * Eigenschaften, warm gemessen. Bisher stand die Zahl nur da; hier wird sie geprueft.
 *
 * Der Vergleichspunkt: der Excel Connector laedt an derselben Stelle eine `.xlsx` ueber
 * eine Signed URL und parst sie neu, bei **jedem** Aufruf. Deshalb braucht er einen
 * Cache-Proxy davor.
 */

let stand: Pruefstand;
let wurzel: string;
const ITEM = "leistungsprobe";

beforeEach(async () => {
  stand = await baueEinen();
  await stand.anmelden();
  vergissAlles();

  const mandantId = stand.ctx.steuer.select({ id: mandanten.id }).from(mandanten).all()[0]
    ?.id as string;
  const k = legeKonnektorAn(stand.ctx, mandantId, "leistung");
  wurzel = `/c/${k.schluessel}/leistung`;

  // Fuenfzig Eigenschaften, jede in drei Sprachen, dazu neunundneunzig weitere Items:
  // die Abfrage soll nicht auf einer Tabelle mit einer einzigen Zeile gemessen werden.
  const eigenschaften = Array.from({ length: 50 }, (_, i) => ({
    propertyId: `Merkmal${String(i).padStart(2, "0")}`,
    typ: "property" as const,
    mlp: true,
  }));
  const items = [ITEM, ...Array.from({ length: 99 }, (_, i) => `fuellitem-${String(i)}`)].map(
    (itemId) => ({ itemId }),
  );
  const werte: AussaatWert[] = [];
  for (const item of items) {
    for (const p of eigenschaften) {
      for (const sprache of ["de", "en", "fr"]) {
        werte.push({
          itemId: item.itemId,
          propertyId: p.propertyId,
          sprache,
          wert: `${p.propertyId} auf ${sprache}`,
        });
      }
    }
  }
  saeAus(stand.ctx, mandantId, k.id, k.schluessel, { eigenschaften, items, werte });
});

afterEach(async () => {
  await stand.close();
});

describe("Heisser Pfad", () => {
  it("beantwortet 50 Eigenschaften mit Sprachrueckfall unter 20 ms im p95", async () => {
    const rumpf = {
      propertiesWithLanguage: {
        languages: ["de", "en"],
        propertyIds: Array.from({ length: 50 }, (_, i) => `Merkmal${String(i).padStart(2, "0")}`),
      },
    };
    const aufrufen = async () =>
      await stand.app.inject({
        method: "POST",
        url: `${wurzel}/product/${ITEM}/values`,
        payload: rumpf,
      });

    // Warmlaufen: die erste Anfrage oeffnet die Mandantendatei und bereitet die Anweisung
    // vor. Sie zu messen hiesse, den Start zu messen und nicht den Betrieb.
    for (let i = 0; i < 20; i += 1) await aufrufen();

    const dauern: number[] = [];
    for (let i = 0; i < 200; i += 1) {
      const vorher = performance.now();
      const antwort = await aufrufen();
      dauern.push(performance.now() - vorher);
      expect(antwort.statusCode).toBe(200);
      expect(antwort.json()).toHaveLength(50);
    }

    dauern.sort((a, b) => a - b);
    const p95 = dauern[Math.floor(dauern.length * 0.95)] as number;
    const median = dauern[Math.floor(dauern.length * 0.5)] as number;
    // Die Zahlen gehoeren ins Protokoll, nicht nur in eine Zusicherung: eine Messung, die
    // niemand liest, ist keine Messung.
    console.log(
      `heisser Pfad: Median ${median.toFixed(2)} ms, p95 ${p95.toFixed(2)} ms, ` +
        `langsamster ${(dauern[dauern.length - 1] as number).toFixed(2)} ms`,
    );
    expect(p95).toBeLessThan(20);
  });
});
