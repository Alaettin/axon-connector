import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { baueEinen, type Pruefstand } from "./helpers/app.js";
import { ITEM, legeProbeAn, type Probe } from "./helpers/konnektor.js";

/**
 * Die Wanderung `0001_ticket_fuer_dokumente`, an echten Altzeilen gemessen.
 *
 * Sie aendert kein Schema, nur Daten, und genau deshalb braucht sie eine Messung: ein
 * `UPDATE` mit zwei korrelierten Unterabfragen laesst sich nicht ansehen. Bei einer
 * Unterabfrage, die die aeussere Tabelle nicht ausdruecklich nennt, vergleicht SQLite still
 * das Falsche und trifft dann zu viele oder zu wenige Zeilen.
 *
 * Gefahren wird die Datei selbst, nicht eine abgeschriebene Fassung des `UPDATE`: sonst
 * prueft der Test seine eigene Vorstellung von der Wanderung.
 */
const WANDERUNG = fileURLToPath(
  new URL("../drizzle/mandant/0001_ticket_fuer_dokumente.sql", import.meta.url),
);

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

describe("Wanderung: Dokumente vom Wertweg auf den Ticketweg", () => {
  /** Setzt alle Dokumentzeilen auf den Altzustand zurueck, wie der Excel-Import ihn anlegte. */
  const altbestandHerstellen = () => {
    const db = stand.ctx.mandanten.hole(probe.mandantId);
    db.run(`update werte set weg = 'wert' where datei_id is not null`);
  };

  const wegeLesen = () => {
    const db = stand.ctx.mandanten.hole(probe.mandantId);
    const zeilen = db.all<{ propertyId: string; weg: string }>(
      `select property_id as propertyId, weg from werte where konnektor_id = '${probe.konnektorId}'`,
    );
    return new Map(zeilen.map((z) => [z.propertyId, z.weg]));
  };

  const wandern = () => {
    const db = stand.ctx.mandanten.hole(probe.mandantId);
    for (const teil of readFileSync(WANDERUNG, "utf8").split("--> statement-breakpoint")) {
      if (teil.trim() !== "") db.run(teil);
    }
  };

  it("schiebt ein PDF auf den Ticketweg", () => {
    altbestandHerstellen();
    expect(wegeLesen().get("Doc1DigitalFile")).toBe("wert");

    wandern();
    expect(wegeLesen().get("Doc1DigitalFile")).toBe("ticket");
  });

  it("schiebt eine CAD-Zeichnung auf den Ticketweg, obwohl ihr Typ image/ traegt", () => {
    /*
     * `image/vnd.dwg` ist bei IANA unter `image/` registriert. Ein `like 'image/%'` allein
     * liesse die Zeichnung auf dem Wertweg, und dann ginge eine 40-MB-Datei weiter als
     * Base64 hinaus. Deshalb steht in der Wanderung zusaetzlich `not like 'image/vnd.%'`.
     */
    altbestandHerstellen();
    wandern();
    expect(wegeLesen().get("Step")).toBe("ticket");
  });

  it("laesst ein Bild auf dem Wertweg", () => {
    altbestandHerstellen();
    wandern();
    // Bilder duerfen `By Value`, und der Ticketweg ist fuer sie ausdruecklich verboten.
    expect(wegeLesen().get("Image")).toBe("wert");
  });

  it("laesst einen Verweis unberuehrt", () => {
    // Absichtlich **ohne** `altbestandHerstellen`: die Verweiszeile traegt keine Datei.
    wandern();
    expect(wegeLesen().get("Webaddress")).toBe("referenz");
  });

  it("laesst eine gewoehnliche Eigenschaft unberuehrt", () => {
    altbestandHerstellen();
    wandern();
    // Keine Dokumenteigenschaft, also nichts zu entscheiden.
    expect(wegeLesen().get("ManufacturerName")).toBe("wert");
    expect(wegeLesen().get("SerialNumber")).toBe("wert");
  });

  it("laesst eine gewoehnliche Eigenschaft mit Datei unberuehrt", () => {
    /*
     * Genau der Fall, den die Bedingung `e.property_id = werte.property_id` traegt. Ohne
     * sie fragt die Unterabfrage nur „hat dieser Konnektor irgendeine Dokumenteigenschaft",
     * und das ist bei jedem echten Bestand wahr: dann wandert **jede** Zeile mit Datei,
     * auch eine gewoehnliche Eigenschaft.
     *
     * Der Zustand wird von Hand hergestellt, weil ihn kein Schreibweg erzeugt. Ungeprueft
     * waere die Bedingung aber nur eine Behauptung, und ein Fehler darin faellt in einem
     * Bestand, der ausschliesslich Dokumente mit Dateien kennt, nirgends auf.
     */
    const db = stand.ctx.mandanten.hole(probe.mandantId);
    db.run(
      `insert into werte (id, konnektor_id, item_id, property_id, sprache, wert, weg, datei_id)
       values ('sonderfall', '${probe.konnektorId}', '${ITEM}', 'SerialNumber', 'xx', '',
               'wert', '${probe.dateien.datenblatt}')`,
    );

    wandern();
    const nachher = db.all<{ weg: string }>(`select weg from werte where id = 'sonderfall'`);
    expect(nachher[0]?.weg).toBe("wert");
  });

  it("laeuft ein zweites Mal ohne weitere Wirkung", () => {
    altbestandHerstellen();
    wandern();
    const nachEinmal = wegeLesen();
    wandern();
    expect(wegeLesen()).toEqual(nachEinmal);
  });

  it("liefert nach der Wanderung ein Ticket aus, nicht Base64", async () => {
    /*
     * Der eigentliche Zweck. Die Auslieferung leitet den Weg ohnehin ab, deshalb ist das
     * hier kein Beweis fuer die Wanderung allein, sondern dafuer, dass beide zusammen
     * dasselbe Ergebnis tragen und sich nicht widersprechen.
     */
    altbestandHerstellen();
    wandern();

    const a = await stand.app.inject({
      method: "POST",
      url: `${probe.wurzel}/product/${ITEM}/values`,
      payload: { propertiesWithLanguage: { languages: [], propertyIds: ["Doc1DigitalFile"] } },
    });
    const [datenblatt] = a.json() as Record<string, unknown>[];
    expect(datenblatt?.["needsResolve"]).toBe(true);
    expect(datenblatt?.["value"]).toBe("Doc1DigitalFile");
  });
});
