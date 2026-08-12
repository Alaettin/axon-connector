import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { afterAll, describe, it } from "vitest";
import { zerlegeBlatt } from "../src/services/excel.js";
import { saeAus } from "../src/services/aussaat.js";
import { Mandantenspeicher } from "../src/db/mandanten.js";
import { oeffneSteuerDb } from "../src/db/client.js";
import { migriereSteuer } from "../src/db/migrate.js";
import { legeKonnektorAn } from "../src/services/konnektoren.js";
import { sicherstellenMandant } from "../src/services/mandanten.js";
import { MIGRATIONEN } from "./helpers/app.js";
import type { Kontext } from "../src/kontext.js";

/**
 * Wo die Grenze liegt, ab der das Zerlegen einer Excel-Datei einen Worker-Thread braucht.
 *
 * **Kein gewoehnlicher Test.** `vitest.config.ts` nimmt nur `test/**\/*.test.ts` auf, diese
 * Endung faellt also von allein heraus. Ein Lauf, der eine halbe Minute dauert und nichts
 * zusichert, gehoert nicht in eine Kette, die bei jeder Aenderung laeuft.
 *
 *   pnpm --filter @axon-connector/server messung
 *
 * Gemessen wird bei 500, 2000 und 5000 Assets, damit die **Form der Kurve** sichtbar wird
 * und nicht nur eine Zahl: linear ist harmlos, quadratisch ist eine Zeitbombe, die bei der
 * echten Kundendatei mit sieben Assets niemand bemerkt.
 *
 * Die Zahlen gehen ins Protokoll, nicht in eine Zusicherung. Eine Messung, die niemand
 * liest, ist keine Messung, und eine Grenze, die auf einem anderen Rechner reisst, macht
 * die Kette rot ohne einen Befund.
 */

const GROESSEN = [500, 2000, 5000];
const EIGENSCHAFTEN = 250;

let dataDir: string;
let schliesse: (() => void) | undefined;

afterAll(() => {
  schliesse?.();
  try {
    if (dataDir) rmSync(dataDir, { recursive: true, force: true });
  } catch {
    // Unter Windows haelt SQLite die Datei manchmal noch einen Wimpernschlag laenger. Ein
    // liegen gebliebenes Wegwerfverzeichnis darf die Messung nicht rot machen: sie hat ihre
    // Zahlen dann laengst geliefert, und genau die sind der Zweck des Laufs.
  }
});

/** Baut ein Blatt im Kundenformat: Kopfzeile, Hierarchieblock, leere Zeile, Datenpunkte. */
async function baueTestblatt(assets: number, eigenschaften: number): Promise<Buffer> {
  const mappe = new ExcelJS.Workbook();
  const blatt = mappe.addWorksheet("Asset data");

  const ids = Array.from({ length: assets }, (_, i) => `ASSET${String(i).padStart(6, "0")}`);
  blatt.addRow(["Element", "Type", ...ids]);
  blatt.addRow(["Hierarchy levels"]);
  blatt.addRow(["Segment", "", ...ids.map(() => "27 Electric")]);
  blatt.addRow(["Main Group", "", ...ids.map((_, i) => `27-0${String(i % 9)} Gruppe`)]);
  blatt.addRow([]);

  for (let e = 0; e < eigenschaften; e += 1) {
    // Jede dritte mehrsprachig, wie in der echten Datei.
    const name = e % 3 === 0 ? `EN:Merkmal${String(e)}` : `Merkmal${String(e)}`;
    blatt.addRow([name, "Property", ...ids.map((_, i) => `Wert ${String(e)}-${String(i)}`)]);
  }

  return Buffer.from(await mappe.xlsx.writeBuffer());
}

function ms(von: bigint): number {
  return Number(process.hrtime.bigint() - von) / 1_000_000;
}

describe("Excel: wo die Grenze liegt", () => {
  it(
    "zerlegt und saet aus, bei 500, 2000 und 5000 Assets",
    { timeout: 15 * 60 * 1000 },
    async () => {
      dataDir = mkdtempSync(join(tmpdir(), "axon-messung-"));
      const { db: steuer, sqlite } = oeffneSteuerDb(join(dataDir, "steuer.db"));
      migriereSteuer(steuer, MIGRATIONEN.steuer);
      const ctx = {
        steuer,
        mandanten: new Mandantenspeicher(join(dataDir, "mandanten"), MIGRATIONEN.mandant),
        env: { ablageSchwelleBytes: 65_536 },
      } as unknown as Kontext;
      const m = sicherstellenMandant(ctx, "messung", "Messung").id;

      console.log("");
      console.log("  Assets |  Zellen  |  Bauen  | Zerlegen |  Aussaat |  gesamt");
      console.log("  -------|----------|---------|----------|----------|--------");

      for (const assets of GROESSEN) {
        const t0 = process.hrtime.bigint();
        const puffer = await baueTestblatt(assets, EIGENSCHAFTEN);
        const bauen = ms(t0);

        const t1 = process.hrtime.bigint();
        const zerlegung = await zerlegeBlatt(puffer);
        const zerlegen = ms(t1);

        const k = legeKonnektorAn(ctx, m, `messung-${String(assets)}`);
        const t2 = process.hrtime.bigint();
        saeAus(ctx, m, k.id, k.schluessel, zerlegung.aussaat);
        const aussaat = ms(t2);

        const zellen = assets * EIGENSCHAFTEN;
        console.log(
          `  ${String(assets).padStart(6)} | ${String(zellen).padStart(8)} |` +
            ` ${bauen.toFixed(0).padStart(6)}ms |` +
            ` ${zerlegen.toFixed(0).padStart(7)}ms |` +
            ` ${aussaat.toFixed(0).padStart(7)}ms |` +
            ` ${(zerlegen + aussaat).toFixed(0).padStart(6)}ms`,
        );
      }

      console.log("");
      console.log("  Bauen zaehlt nicht mit: das ist der Messaufbau, nicht der Dienst.");
      console.log("  Massgeblich ist Zerlegen, denn nur das laeuft im Hauptfaden, bevor die");
      console.log("  Antwort steht. Die Aussaat laeuft in einer Transaktion.");
      console.log("");

      schliesse = () => {
        ctx.mandanten.schliesseAlle();
        sqlite.close();
      };
    },
  );
});
