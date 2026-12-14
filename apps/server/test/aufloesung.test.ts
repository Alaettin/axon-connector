import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  loeseAuf,
  vergissAlles,
  VORRAT_HOECHSTENS,
  vorratsgroesse,
} from "../src/konnektorapi/aufloesung.js";
import { baueEinen, type Pruefstand } from "./helpers/app.js";

let stand: Pruefstand;

beforeEach(async () => {
  stand = await baueEinen();
  vergissAlles();
});
afterEach(async () => {
  vergissAlles();
  await stand.close();
});

describe("Vorrat der Schluesselaufloesung", () => {
  it("waechst bei Zufallsschluesseln nicht ueber seine Obergrenze", () => {
    for (let i = 0; i < VORRAT_HOECHSTENS + 500; i += 1) {
      expect(() => loeseAuf(stand.ctx, `unbekannt-${String(i)}`, "x")).toThrow();
    }
    expect(vorratsgroesse()).toBeLessThanOrEqual(VORRAT_HOECHSTENS);
  });
});
