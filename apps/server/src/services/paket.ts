import { sql } from "drizzle-orm";
import { unzipSync, zipSync } from "fflate";
import { badRequest } from "../errors.js";
import type { Kontext } from "../kontext.js";
import { saeAus, type Aussaat } from "./aussaat.js";
import { holeBestand, holeDateien } from "./bestand.js";
import { knotenAusPfaden } from "./knoten.js";
import { entferneDatei, lisDateiInhalt, nimmDatei } from "./dateien.js";
import { holeEinstellungen, setzeEinstellungen } from "./konnektorEinstellungen.js";
import { entferneKonnektor, holeKonnektor, legeKonnektorAn, listeKonnektoren } from "./konnektoren.js";

/**
 * Export und Import eines Konnektors als **eine** ZIP-Datei.
 *
 * Das ist der Ersatz für die gestrichene automatische Sicherung, und der Preis steht in der
 * Akte: ein Plattenausfall oder ein gelöschtes Volume bedeutet Totalverlust, und niemand
 * wird täglich von Hand exportieren. Dafür trägt dieselbe Funktion mehr als eine Sicherung:
 * Umzug zwischen Instanzen, Weitergabe an einen Kunden, Vorlagen und das Nachstellen eines
 * Fehlers.
 *
 * **Ausgegeben werden die Daten als JSON, nicht die Mandanten-DB als Datei.** Die wäre an
 * den Schemastand gebunden und beim Zurücklesen in eine neuere Fassung wertlos, und sie
 * enthielte fremde Konnektoren desselben Arbeitsbereichs.
 */

const MANIFEST = "manifest.json";
const DATEN = "daten.json";
const ORDNER = "dateien/";

interface Manifest {
  fassung: number;
  konnektor: string;
  /** Seit 14.12.2026; aeltere Pakete tragen nur das Kuerzel. */
  anzeigename?: string;
  specVersion: string;
  appVersion: string;
  erzeugtAm: string;
  dateien: { pfad: string; name: string; mimeType: string; groesse: number }[];
}

/** Die Fassung des Paketformats, nicht die der Anwendung. */
const PAKETFASSUNG = 1;

export async function baueP(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
): Promise<{ dateiname: string; daten: Buffer }> {
  const k = holeKonnektor(ctx, mandantId, konnektorId);
  const bestand = holeBestand(ctx, mandantId, konnektorId);
  const dateiliste = holeDateien(ctx, mandantId, konnektorId);

  const eintraege: Record<string, Uint8Array> = {};
  const manifestDateien: Manifest["dateien"] = [];

  for (const d of dateiliste) {
    /*
     * Der Pfad im Paket ist die Dateikennung, nicht der Dateiname: zwei Dokumente dürfen
     * denselben Namen tragen, und ein Kundendateiname kann alles enthalten, auch einen
     * Schrägstrich. Der Name steht im Manifest.
     */
    const pfad = `${ORDNER}${d.id}`;
    const inhalt = await lisInhalt(ctx, mandantId, konnektorId, d.id);
    if (inhalt !== null) {
      eintraege[pfad] = inhalt;
      manifestDateien.push({ pfad, name: d.name, mimeType: d.mimeType, groesse: d.groesse });
    }
  }

  const manifest: Manifest = {
    fassung: PAKETFASSUNG,
    konnektor: k.name,
    anzeigename: k.anzeigename,
    specVersion: "1.0.0",
    appVersion: __APP_VERSION__,
    erzeugtAm: new Date().toISOString(),
    dateien: manifestDateien,
  };

  eintraege[MANIFEST] = Buffer.from(JSON.stringify(manifest, null, 2), "utf8");
  eintraege[DATEN] = Buffer.from(
    JSON.stringify(
      {
        ebenen: bestand.ebenen,
        eigenschaften: bestand.eigenschaften,
        items: bestand.items,
        werte: bestand.werte,
        einstellungen: holeEinstellungen(ctx, mandantId, konnektorId),
      },
      null,
      2,
    ),
    "utf8",
  );

  const tag = new Date().toISOString().slice(0, 10);
  return {
    dateiname: `${k.name}-${tag}.zip`,
    daten: Buffer.from(zipSync(eintraege, { level: 6 })),
  };
}

async function lisInhalt(
  ctx: Kontext,
  mandantId: string,
  konnektorId: string,
  dateiId: string,
): Promise<Uint8Array | null> {
  try {
    const { daten } = await lisDateiInhalt(ctx, mandantId, konnektorId, dateiId);
    return daten;
  } catch {
    // Eine Datei, deren Bytes fehlen, hält den Export nicht auf. Sie fehlt dann auch im
    // Manifest, und das Paket ist in sich stimmig statt halb.
    return null;
  }
}

export interface PaketBericht {
  konnektorId: string;
  name: string;
  eigenschaften: number;
  items: number;
  werte: number;
  dateien: number;
  warnungen: string[];
}

/**
 * Liest ein Paket ein.
 *
 * @param ziel `neu` legt einen Konnektor an, sonst wird der genannte **überschrieben**. Die
 * Oberfläche warnt vorher, was dabei verloren geht; hier wird es ausgeführt.
 */
export async function lisP(
  ctx: Kontext,
  mandantId: string,
  daten: Buffer,
  ziel: { art: "neu"; name?: string } | { art: "ueber"; konnektorId: string },
): Promise<PaketBericht> {
  let eintraege: Record<string, Uint8Array>;
  try {
    eintraege = unzipSync(new Uint8Array(daten));
  } catch {
    throw badRequest("paket-kaputt", "The file is not a readable ZIP archive.");
  }

  const manifestRoh = eintraege[MANIFEST];
  const datenRoh = eintraege[DATEN];
  if (manifestRoh === undefined || datenRoh === undefined) {
    throw badRequest(
      "paket-unvollstaendig",
      `The archive must contain ${MANIFEST} and ${DATEN}.`,
    );
  }

  const manifest = JSON.parse(Buffer.from(manifestRoh).toString("utf8")) as Manifest;
  if (manifest.fassung > PAKETFASSUNG) {
    // Ein Paket aus einer neueren Fassung kann Felder tragen, die wir stillschweigend
    // verlören. Lieber abweisen als die Hälfte einlesen.
    throw badRequest(
      "paket-zu-neu",
      `This archive was written by a newer version (format ${String(manifest.fassung)}).`,
    );
  }

  const inhalt = JSON.parse(Buffer.from(datenRoh).toString("utf8")) as {
    ebenen?: { level: number; name: string }[];
    eigenschaften?: {
      propertyId: string;
      name?: string;
      beschreibung?: string;
      typ?: string;
      mlp?: boolean;
      filter?: Record<string, string[]>;
      semanticIds?: string[];
    }[];
    items?: { itemId: string; hierarchiePfad?: string[] }[];
    werte?: {
      itemId: string;
      propertyId: string;
      sprache?: string;
      wert?: string;
      weg?: string;
      dateiId?: string | null;
    }[];
    einstellungen?: Record<string, unknown>;
  };

  const konnektorId =
    ziel.art === "neu"
      ? legeKonnektorAn(
          ctx,
          mandantId,
          ziel.name ?? naechsterName(ctx, mandantId, manifest.anzeigename ?? manifest.konnektor),
        )
          .id
      : holeKonnektor(ctx, mandantId, ziel.konnektorId).id;
  const k = holeKonnektor(ctx, mandantId, konnektorId);

  /*
   * Die Dateien, die der Konnektor **vor** dem Einlesen hatte. Beim Ueberschreiben ersetzt
   * das Paket den ganzen Bestand, die alten Dateien haengen danach an keinem Wert mehr.
   * Bis zum 11.12.2026 blieben sie stehen: jedes erneute Einlesen verdoppelte die
   * Dateiliste, und die kleinen Dateien belegten das Kontingent zweimal.
   */
  const alteDateien =
    ziel.art === "ueber" ? holeDateien(ctx, mandantId, konnektorId).map((d) => d.id) : [];

  /*
   * Erst die Dateien, dann die Daten. Die Werte verweisen auf Dateikennungen, und die
   * entstehen beim Hochladen neu; ohne diese Reihenfolge zeigten sie ins Leere.
   */
  const neueId = new Map<string, string>();
  for (const d of manifest.dateien) {
    const bytes = eintraege[d.pfad];
    if (bytes === undefined) continue;
    const eintrag = await nimmDatei(ctx, mandantId, konnektorId, d.name, Buffer.from(bytes));
    neueId.set(d.pfad.slice(ORDNER.length), eintrag.id);
  }

  /*
   * Ein Wert, dessen Datei im Paket fehlt, wird ausgelassen und gemeldet, wie beim
   * Excel-Weg. Vorher ging er mit `dateiId: undefined` an `saeAus`, und das liess den
   * ganzen Import an einer einzigen fehlenden Datei scheitern.
   */
  const fehlend: string[] = [];
  const werteRoh = (inhalt.werte ?? []).filter((w) => {
    if (w.dateiId == null || neueId.has(w.dateiId)) return true;
    fehlend.push(`${w.itemId}/${w.propertyId}${w.sprache ? ` (${w.sprache})` : ""}`);
    return false;
  });

  const aussaat: Aussaat = {
    ebenen: inhalt.ebenen ?? [],
    knoten: knotenAusPfaden(
      (inhalt.items ?? []).map((i) => i.hierarchiePfad ?? []),
      (inhalt.ebenen ?? []).length,
    ),
    eigenschaften: (inhalt.eigenschaften ?? []).map((e) => ({
      propertyId: e.propertyId,
      name: e.name ?? "",
      beschreibung: e.beschreibung ?? "",
      typ: e.typ === "document" ? "document" : "property",
      mlp: e.mlp ?? false,
      filter: e.filter ?? {},
      semanticIds: e.semanticIds ?? [],
    })),
    items: (inhalt.items ?? []).map((i) => ({
      itemId: i.itemId,
      hierarchiePfad: i.hierarchiePfad ?? [],
    })),
    werte: werteRoh.map((w) => ({
      itemId: w.itemId,
      propertyId: w.propertyId,
      sprache: w.sprache ?? "",
      wert: w.wert ?? "",
      /*
       * **Nur `referenz` wird uebernommen.** Eine Adresse ist eine Wahl des Kunden und
       * steht so im Paket. Bei einem gespeicherten Dokument laesst der Guide dagegen keine
       * Wahl, deshalb wird der Weg hier weggelassen und von `saeAus` aus dem MIME-Typ
       * abgeleitet.
       *
       * Das macht die Wiederherstellung zugleich selbstheilend: ein aelteres Paket, in dem
       * ein Datenblatt noch mit `weg: "wert"` steht, kommt danach richtig als Ticket
       * heraus, statt an der neuen Pruefung zu scheitern.
       */
      ...(w.weg === "referenz" ? { weg: "referenz" as const } : {}),
      ...(w.dateiId == null ? {} : { dateiId: neueId.get(w.dateiId) }),
    })),
  };

  let bericht: ReturnType<typeof saeAus>;
  try {
    bericht = saeAus(ctx, mandantId, konnektorId, k.schluessel, aussaat);
  } catch (ursache) {
    /*
     * Scheitert die Aussaat (Kontingent, ungueltige Daten), sind die Dateien schon
     * hochgeladen. Ohne Aufraeumen blieben sie als Leichen stehen. Ein eben erst angelegter
     * Konnektor geht ganz, bei einem bestehenden nur das, was dieser Lauf hinzugefuegt hat.
     */
    if (ziel.art === "neu") {
      await entferneKonnektor(ctx, mandantId, konnektorId);
    } else {
      for (const id of neueId.values()) await entferneDatei(ctx, mandantId, konnektorId, id);
    }
    throw ursache;
  }

  for (const id of alteDateien) {
    if (!wirdVerwendet(ctx, mandantId, konnektorId, id)) {
      await entferneDatei(ctx, mandantId, konnektorId, id);
    }
  }

  if (inhalt.einstellungen !== undefined) {
    setzeEinstellungen(ctx, mandantId, konnektorId, inhalt.einstellungen);
  }

  return {
    konnektorId,
    name: k.name,
    eigenschaften: bericht.eigenschaften,
    items: bericht.items,
    werte: bericht.werte,
    dateien: neueId.size,
    warnungen: [
      ...bericht.warnungen,
      ...fehlend.map((w) => `Value ${w} was skipped: its file is missing from the archive.`),
    ],
  };
}

/** Zeigt noch ein Wert dieses Konnektors auf die Datei? */
function wirdVerwendet(ctx: Kontext, mandantId: string, konnektorId: string, dateiId: string): boolean {
  const db = ctx.mandanten.hole(mandantId);
  return (
    db
      .all<{ n: number }>(
        sql`select count(*) as n from werte where konnektor_id = ${konnektorId} and datei_id = ${dateiId}`,
      )
      .at(0)?.n !== 0
  );
}

/**
 * `vn-produktdaten-01` wird zu `vn-produktdaten-01-2`, wenn der Name schon vergeben ist.
 * Verglichen wird der Anzeigename ohne Gross/klein, wie beim Anlegen.
 *
 * Ein Import darf nicht daran scheitern, dass es den Konnektor schon gibt: der häufigste
 * Fall ist genau der, ein Paket noch einmal einzulesen, um einen alten Stand danebenzulegen.
 */
function naechsterName(ctx: Kontext, mandantId: string, vorschlag: string): string {
  const belegt = new Set(listeKonnektoren(ctx, mandantId).map((k) => k.anzeigename.toLowerCase()));
  if (!belegt.has(vorschlag.toLowerCase())) return vorschlag;
  for (let n = 2; n < 1000; n += 1) {
    const kandidat = `${vorschlag}-${String(n)}`;
    if (!belegt.has(kandidat.toLowerCase())) return kandidat;
  }
  throw badRequest("name-belegt", "No free name found for the imported connector.");
}

