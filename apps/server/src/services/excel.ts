import ExcelJS from "exceljs";
import { badRequest } from "../errors.js";
import type { Aussaat, AussaatEigenschaft, AussaatWert } from "./aussaat.js";
import { knotenAusPfaden } from "./knoten.js";
import type { Bestand, BestandEigenschaft } from "./bestand.js";
import { KENNUNG_ERLAUBT, warnungenZuItemId } from "./pruefungen.js";
import { mimeAusName, wegFuerDokument } from "./mime.js";

/**
 * Das Blattformat des Excel Connectors, gelesen und geschrieben.
 *
 * **Das Format bleibt erhalten**, obwohl es unschön ist. Bestehende Kunden pflegen ihre
 * Stammdaten in genau diesem Blatt, und ein neues Format hieße, sie einmal umzustellen,
 * ohne dass ihnen das etwas bringt.
 *
 * An einer echten Kundendatei gemessen (`data.xlsx`, 268 Zeilen, 7 Assets, 250
 * Datenpunkte):
 *
 * ```
 * Zeile 1   Element | Type | VNDP77EV202504291 | lschulte | ...
 * Zeile 2   Hierarchy levels
 * Zeile 3   Segment      |          | 27 Electric engineering, ...
 * Zeile 6   Class        |          | 27-05-10-01 Electric vehicle battery
 * Zeile 7   (leer)  <-- beendet den Hierarchieblock
 * Zeile 8   EN:Image     | Document | image.png
 * Zeile 10  URIOfTheProduct | Property |
 * ...       Nachlauf aus leeren Zeilen, muss toleriert werden
 * ```
 */

const MARKE_HIERARCHIE = "hierarchy levels";

export interface Beanstandung {
  /** `fehler` blockiert die Übernahme, `warnung` nicht. */
  art: "fehler" | "warnung";
  text: string;
  /** Die Zeile im Blatt, eins-basiert, falls zuordenbar. */
  zeile?: number;
}

export interface Zerlegung {
  aussaat: Aussaat;
  beanstandungen: Beanstandung[];
  /** Was der Nutzer vor der Übernahme sehen soll. */
  ueberblick: {
    blatt: string;
    ebenen: number;
    assets: number;
    eigenschaften: number;
    werte: number;
    sprachen: string[];
  };
}

/** `EN:Name` wird zu `{ sprache: "en", name: "Name" }`. Ohne Präfix bleibt die Sprache leer. */
function trennePraefix(roh: string): { sprache: string; name: string } {
  const treffer = /^([A-Za-z]{2})(-[A-Za-z]{2})?:(.*)$/.exec(roh);
  if (treffer === null) return { sprache: "", name: roh };
  return {
    sprache: `${treffer[1] as string}${treffer[2] ?? ""}`.toLowerCase(),
    name: (treffer[3] ?? "").trim(),
  };
}

function zellText(zelle: ExcelJS.Cell | undefined): string {
  if (zelle === undefined) return "";
  const wert = zelle.value;
  if (wert === null || wert === undefined) return "";
  if (typeof wert === "object") {
    // Formeln, Rich Text und Hyperlinks. Der sichtbare Text ist gemeint, nicht die Formel.
    const o = wert as { result?: unknown; text?: unknown; richText?: { text: string }[] };
    if (Array.isArray(o.richText)) return o.richText.map((t) => t.text).join("").trim();
    if (o.text !== undefined) return String(o.text).trim();
    if (o.result !== undefined) return String(o.result).trim();
    if (wert instanceof Date) return wert.toISOString().slice(0, 10);
    return "";
  }
  return String(wert).trim();
}

export async function zerlegeBlatt(daten: Buffer): Promise<Zerlegung> {
  const mappe = new ExcelJS.Workbook();
  // `as never`: die Typen von exceljs verlangen einen ArrayBuffer, nehmen aber einen Buffer.
  await mappe.xlsx.load(daten as never);

  const blaetter = mappe.worksheets;
  if (blaetter.length === 0) throw badRequest("blatt-fehlt", "The workbook has no sheet.");
  const blatt = blaetter[0] as ExcelJS.Worksheet;

  const beanstandungen: Beanstandung[] = [];

  /*
   * **Gelesen wird nur das erste Arbeitsblatt.** Wer sein Blatt an zweiter Stelle hat,
   * bekommt beim Vorgänger eine leere Antwort ohne jede Meldung. Hier steht es da.
   */
  if (blaetter.length > 1) {
    beanstandungen.push({
      art: "warnung",
      text:
        `Die Mappe hat ${String(blaetter.length)} Blätter, gelesen wird nur das erste ` +
        `("${blatt.name}"). Die übrigen: ${blaetter
          .slice(1)
          .map((b) => `"${b.name}"`)
          .join(", ")}.`,
    });
  }

  const zeileAls = (n: number): string[] => {
    const z = blatt.getRow(n);
    const raus: string[] = [];
    for (let s = 1; s <= Math.max(z.cellCount, 2); s += 1) raus.push(zellText(z.getCell(s)));
    return raus;
  };

  // --- Zeile 1: Kopf mit den Asset-IDs ab Spalte C ---
  const kopf = zeileAls(1);
  const assetIds = kopf.slice(2).filter((s) => s !== "");
  if (assetIds.length === 0) {
    beanstandungen.push({
      art: "fehler",
      zeile: 1,
      text: "In Zeile 1 steht ab Spalte C keine einzige Asset-ID.",
    });
  }

  // --- Zeile 2: der Marker ---
  const marke = (zeileAls(2)[0] ?? "").toLowerCase();
  if (marke !== MARKE_HIERARCHIE) {
    beanstandungen.push({
      art: "warnung",
      zeile: 2,
      text:
        `In Zeile 2 wird "Hierarchy levels" erwartet, dort steht "${zeileAls(2)[0] ?? ""}". ` +
        "Der Hierarchieblock wird trotzdem ab Zeile 3 gelesen.",
    });
  }

  // --- Ab Zeile 3: der Hierarchieblock, bis zur ersten leeren Zeile ---
  const ebenen: { level: number; name: string }[] = [];
  const pfadJeAsset = new Map<string, string[]>(assetIds.map((a) => [a, []]));
  let zeile = 3;
  const letzte = blatt.rowCount;
  for (; zeile <= letzte; zeile += 1) {
    const z = zeileAls(zeile);
    const name = z[0] ?? "";
    if (name === "") break;
    ebenen.push({ level: ebenen.length + 1, name });
    assetIds.forEach((a, i) => {
      pfadJeAsset.get(a)?.push(z[2 + i] ?? "");
    });
  }
  const endeHierarchie = zeile;
  zeile += 1;

  // --- Ab dort: die Datenpunkte ---
  const eigenschaften: AussaatEigenschaft[] = [];
  const gesehen = new Map<string, AussaatEigenschaft>();
  const werte: AussaatWert[] = [];
  const sprachen = new Set<string>();

  for (; zeile <= letzte; zeile += 1) {
    const z = zeileAls(zeile);
    const roh = z[0] ?? "";
    const typRoh = (z[1] ?? "").toLowerCase();
    if (roh === "") continue; // Nachlauf und Leerzeilen zwischen Datenpunkten

    /*
     * **Die Falle, die den Vorgänger teuer macht.** Die erste leere Zeile beendet den
     * Hierarchieblock. Steht die Leerzeile versehentlich *innerhalb* des Blocks, werden
     * die restlichen Ebenen als Datenpunkte gelesen, und der Rest der Datei rutscht
     * lautlos in die falsche Rolle.
     *
     * Erkennbar ist das daran, dass eine Datenpunktzeile **keinen Typ** in Spalte B trägt:
     * echte Datenpunkte haben dort `Property` oder `Document`, Hierarchieebenen haben dort
     * nichts. Wir melden es mit beiden Zeilennummern, statt es hinzunehmen.
     */
    if (typRoh === "") {
      beanstandungen.push({
        art: "warnung",
        zeile,
        text:
          `Zeile ${String(zeile)} ("${roh}") hat keinen Typ in Spalte B. Wenn das eine ` +
          `Hierarchieebene sein soll, endet der Hierarchieblock zu früh: Zeile ` +
          `${String(endeHierarchie)} ist leer.`,
      });
    }

    const { sprache, name } = trennePraefix(roh);
    if (sprache !== "") sprachen.add(sprache);
    if (name === "") {
      beanstandungen.push({
        art: "fehler",
        zeile,
        text: `Zeile ${String(zeile)} hat ein Sprachpräfix ohne Namen dahinter.`,
      });
      continue;
    }

    const istDokument = typRoh === "document";
    const vorhanden = gesehen.get(name);
    if (vorhanden === undefined) {
      const neu: AussaatEigenschaft = {
        propertyId: name,
        typ: istDokument ? "document" : "property",
        // Mehrsprachig ist eine Eigenschaft genau dann, wenn ihre Zeile ein Präfix trägt.
        mlp: sprache !== "",
      };
      gesehen.set(name, neu);
      eigenschaften.push(neu);
    } else if (sprache !== "") {
      vorhanden.mlp = true;
    }

    assetIds.forEach((a, i) => {
      const wert = z[2 + i] ?? "";
      if (wert === "") return;
      /*
       * **Kein `weg`.** Dokumente kommen aus dem Blatt als Dateiname, und die Zuordnung auf
       * eine hochgeladene Datei geschieht in `verknuepfeDateien`, nicht hier: die Zerlegung
       * kennt keine Datenbank und damit auch keinen MIME-Typ. Ein `weg: "wert"` an dieser
       * Stelle waere eine Behauptung, die sie nicht belegen kann, und genau die stand hier
       * vorher.
       */
      werte.push({ itemId: a, propertyId: name, sprache, wert });
    });
  }

  // --- Die Asset-IDs prüfen ---
  for (const a of assetIds) {
    if (!KENNUNG_ERLAUBT.test(a)) {
      beanstandungen.push({
        art: "fehler",
        zeile: 1,
        text:
          `Die Asset-ID "${a}" enthält unzulässige Zeichen. Erlaubt sind Buchstaben, ` +
          "Ziffern, Bindestrich und Unterstrich.",
      });
    }
    for (const w of warnungenZuItemId(a)) beanstandungen.push({ art: "warnung", zeile: 1, text: w });
  }

  const doppelt = assetIds.filter((a, i) => assetIds.indexOf(a) !== i);
  for (const a of new Set(doppelt)) {
    beanstandungen.push({
      art: "fehler",
      zeile: 1,
      text: `Die Asset-ID "${a}" steht mehrfach in Zeile 1.`,
    });
  }

  return {
    aussaat: {
      ebenen,
      knoten: knotenAusPfaden([...pfadJeAsset.values()], ebenen.length),
      eigenschaften,
      items: assetIds.map((a) => ({
        itemId: a,
        hierarchiePfad: (pfadJeAsset.get(a) ?? []).filter((s) => s !== ""),
      })),
      werte,
    },
    beanstandungen,
    ueberblick: {
      blatt: blatt.name,
      ebenen: ebenen.length,
      assets: assetIds.length,
      eigenschaften: eigenschaften.length,
      werte: werte.length,
      sprachen: [...sprachen].sort(),
    },
  };
}

/**
 * Verknüpft Dokumentwerte mit hochgeladenen Dateien.
 *
 * **Das Blatt nennt Dokumente über den Dateinamen**, nicht über eine Kennung: in der Zelle
 * steht `image.png`. Die Zerlegung kennt keine Datenbank, also geschieht die Auflösung hier,
 * mit einer Namensliste von außen.
 *
 * Was nicht aufgeht, wird **gemeldet und nicht stillschweigend übernommen**. Ein Wert, der
 * einen Dateinamen trägt, den es nicht gibt, wäre sonst ein Dokument ohne Inhalt, und das
 * fällt erst im AAS Viewer auf. Der Vorgänger lässt es an dieser Stelle kommentarlos aus.
 */
export function verknuepfeDateien(
  zerlegung: Zerlegung,
  dateienNachName: Map<string, string>,
): void {
  const dokumente = new Set(
    (zerlegung.aussaat.eigenschaften ?? [])
      .filter((e) => e.typ === "document")
      .map((e) => e.propertyId),
  );
  const fehlend = new Set<string>();
  const behalten: typeof zerlegung.aussaat.werte = [];

  for (const w of zerlegung.aussaat.werte ?? []) {
    if (!dokumente.has(w.propertyId)) {
      behalten.push(w);
      continue;
    }
    const name = (w.wert ?? "").trim();
    /*
     * Eine Adresse im Blatt ist ein Verweis, kein Dateiname. Der Guide erlaubt beides, und
     * ein `https://` in der Zelle ist eindeutig genug.
     */
    if (/^https?:\/\//.test(name)) {
      behalten.push({ ...w, weg: "referenz" });
      continue;
    }
    const id = dateienNachName.get(name);
    if (id === undefined) {
      fehlend.add(name);
      continue;
    }
    /*
     * Der Weg wird **abgeleitet**. Vorher stand hier fest `weg: "wert"`, und damit konnte
     * der Excel-Weg gar kein Ticket erzeugen: jedes Datenblatt und jede STEP-Datei ging als
     * Base64 mitten in die Antwort von `/values`. Der Guide erlaubt `By Value` nur fuer
     * Bilder.
     *
     * Der MIME-Typ kommt aus der Endung, genau wie in `nimmDatei`, deshalb steht hier
     * derselbe Wert wie an der Datei selbst.
     */
    behalten.push({
      ...w,
      wert: "",
      weg: wegFuerDokument("wert", mimeAusName(name)),
      dateiId: id,
    });
  }

  zerlegung.aussaat.werte = behalten;
  for (const name of fehlend) {
    zerlegung.beanstandungen.push({
      art: "warnung",
      text:
        `Die Datei "${name}" wird im Blatt genannt, ist hier aber nicht hochgeladen. ` +
        "Der Wert wird ausgelassen. Lade die Datei im Bereich Dokumente hoch und lies die " +
        "Tabelle danach erneut ein.",
    });
  }
  zerlegung.ueberblick.werte = behalten.length;
}

/**
 * Schreibt dasselbe Format zurück.
 *
 * Damit ein Bestandskunde seine Datei wiedererkennt und sie in derselben Tabellenkalkulation
 * weiterpflegen kann, in der sie entstanden ist.
 */
export async function baueBlatt(bestand: Bestand): Promise<Buffer> {
  const mappe = new ExcelJS.Workbook();
  const blatt = mappe.addWorksheet("Asset data");

  const assets = bestand.items.map((i) => i.itemId);
  blatt.addRow(["Element", "Type", ...assets]);
  blatt.addRow(["Hierarchy levels"]);

  for (const e of bestand.ebenen) {
    blatt.addRow([
      e.name,
      "",
      ...bestand.items.map((i) => i.hierarchiePfad[e.level - 1] ?? ""),
    ]);
  }
  // Die leere Zeile, die den Hierarchieblock beendet. Sie ist Teil des Formats.
  blatt.addRow([]);

  const wertVon = new Map<string, string>();
  for (const w of bestand.werte) {
    wertVon.set(`${w.propertyId}|${w.sprache}|${w.itemId}`, w.dateiName ?? w.wert);
  }

  for (const e of bestand.eigenschaften) {
    const typ = e.typ === "document" ? "Document" : "Property";
    // Mehrsprachige Eigenschaften bekommen je Sprache eine Zeile mit Präfix, wie im
    // Original. Sprachunabhängige genau eine Zeile ohne Präfix.
    const sprachen = e.mlp && bestand.sprachen.length > 0 ? bestand.sprachen : [""];
    for (const s of sprachen) {
      const kopf = s === "" ? e.propertyId : `${s.toUpperCase()}:${e.propertyId}`;
      blatt.addRow([
        kopf,
        typ,
        ...bestand.items.map((i) => wertVon.get(`${e.propertyId}|${s}|${i.itemId}`) ?? ""),
      ]);
    }
  }

  return Buffer.from(await mappe.xlsx.writeBuffer());
}

/* ------------------------------------------------------------------------- *
 * Das Datenmodell allein, als eigenes Blatt
 * ------------------------------------------------------------------------- */

/**
 * Sieben Spalten, so wie der Bildschirm „Datenmodell" sie zeigt.
 *
 * **Ein eigenes Format, nicht das des Excel Connectors.** Dessen Blatt kennt nur `Element`
 * und `Type`; `semanticIds`, `filters` und `description` haben dort keinen Platz, und genau
 * das ist eine der Lücken, die dieses Projekt schließt. Wer die Werte mitnehmen will, nimmt
 * den Bestandsexport, dieses Blatt trägt allein das Modell.
 *
 * Mehrfachwerte stehen als **weitere Zeilen in derselben Zelle**: mehrere Semantic IDs
 * untereinander, ein Filter je Zeile als `schlüssel=wert|wert`. Das ist in einer
 * Tabellenkalkulation ohne Erklärung zu pflegen, und es hält eine Eigenschaft auf einer Zeile.
 */
const MODELLKOPF = ["ID", "Name", "Beschreibung", "Typ", "MLP", "Semantic ID", "Filter"];
const MODELLBLATT = "Data model";

export interface ModellEigenschaft {
  propertyId: string;
  name: string;
  beschreibung: string;
  typ: "property" | "document";
  mlp: boolean;
  semanticIds: string[];
  filter: Record<string, string[]>;
}

export interface Modellzerlegung {
  eigenschaften: ModellEigenschaft[];
  beanstandungen: Beanstandung[];
  ueberblick: { blatt: string; eigenschaften: number };
}

/** `region=EU|US` wird zu `["region", ["EU", "US"]]`. Ohne `=` ist die Zeile unbrauchbar. */
function trenneFilter(zeile: string): { schluessel: string; werte: string[] } | null {
  const stelle = zeile.indexOf("=");
  if (stelle <= 0) return null;
  const schluessel = zeile.slice(0, stelle).trim();
  if (schluessel === "") return null;
  return {
    schluessel,
    werte: zeile
      .slice(stelle + 1)
      .split("|")
      .map((w) => w.trim())
      .filter((w) => w !== ""),
  };
}

/** Die Zeilen einer Zelle, ohne Leerzeilen. Excel schreibt `\n`, kopierte Zellen `\r\n`. */
function zellZeilen(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((z) => z.trim())
    .filter((z) => z !== "");
}

export async function baueModellblatt(eigenschaften: BestandEigenschaft[]): Promise<Buffer> {
  const mappe = new ExcelJS.Workbook();
  const blatt = mappe.addWorksheet(MODELLBLATT);
  blatt.addRow(MODELLKOPF);

  for (const e of eigenschaften) {
    const zeile = blatt.addRow([
      e.propertyId,
      e.name,
      e.beschreibung,
      e.typ === "document" ? "Document" : "Property",
      e.mlp ? "ja" : "nein",
      e.semanticIds.join("\n"),
      Object.entries(e.filter)
        .map(([k, w]) => `${k}=${w.join("|")}`)
        .join("\n"),
    ]);
    // Ohne Umbruch zeigt Excel die Mehrfachwerte als eine lange Zeile mit Kästchen darin.
    zeile.getCell(6).alignment = { wrapText: true, vertical: "top" };
    zeile.getCell(7).alignment = { wrapText: true, vertical: "top" };
  }

  blatt.getRow(1).font = { bold: true };
  blatt.columns.forEach((s, i) => {
    s.width = [26, 26, 40, 13, 8, 34, 30][i] ?? 20;
  });

  return Buffer.from(await mappe.xlsx.writeBuffer());
}

export async function zerlegeModellblatt(daten: Buffer): Promise<Modellzerlegung> {
  const mappe = new ExcelJS.Workbook();
  await mappe.xlsx.load(daten as never);

  const blaetter = mappe.worksheets;
  if (blaetter.length === 0) throw badRequest("blatt-fehlt", "The workbook has no sheet.");
  /*
   * Das Blatt mit dem passenden Namen, sonst das erste. Wer den Bestandsexport aus Versehen
   * hier einliest, soll das an einer Beanstandung merken und nicht daran, dass sein
   * Datenmodell hinterher aus zwei Zeilen besteht.
   */
  const blatt = blaetter.find((b) => b.name === MODELLBLATT) ?? (blaetter[0] as ExcelJS.Worksheet);

  const beanstandungen: Beanstandung[] = [];
  const zeileAls = (n: number): string[] => {
    const z = blatt.getRow(n);
    const raus: string[] = [];
    for (let s = 1; s <= MODELLKOPF.length; s += 1) raus.push(zellText(z.getCell(s)));
    return raus;
  };

  const kopf = zeileAls(1);
  if ((kopf[0] ?? "").toLowerCase() !== "id" || (kopf[3] ?? "").toLowerCase() !== "typ") {
    beanstandungen.push({
      art: "fehler",
      zeile: 1,
      text:
        `Zeile 1 trägt nicht den erwarteten Kopf (${MODELLKOPF.join(", ")}). ` +
        "Diese Tabelle sieht nicht nach einem Datenmodell aus.",
    });
    return {
      eigenschaften: [],
      beanstandungen,
      ueberblick: { blatt: blatt.name, eigenschaften: 0 },
    };
  }

  const eigenschaften: ModellEigenschaft[] = [];
  const gesehen = new Set<string>();

  for (let zeile = 2; zeile <= blatt.rowCount; zeile += 1) {
    const z = zeileAls(zeile);
    const propertyId = z[0] ?? "";
    if (propertyId === "") continue; // Leerzeilen und Nachlauf

    if (!KENNUNG_ERLAUBT.test(propertyId)) {
      beanstandungen.push({
        art: "fehler",
        zeile,
        text:
          `Die ID "${propertyId}" enthält unzulässige Zeichen. Erlaubt sind Buchstaben, ` +
          "Ziffern, Bindestrich und Unterstrich.",
      });
      continue;
    }
    if (gesehen.has(propertyId)) {
      beanstandungen.push({
        art: "fehler",
        zeile,
        text: `Die ID "${propertyId}" steht mehrfach in der Tabelle.`,
      });
      continue;
    }
    gesehen.add(propertyId);

    const typRoh = (z[3] ?? "").toLowerCase();
    if (typRoh !== "property" && typRoh !== "document") {
      beanstandungen.push({
        art: "warnung",
        zeile,
        text:
          `In Spalte D steht "${z[3] ?? ""}" statt "Property" oder "Document". ` +
          "Gelesen wird Property.",
      });
    }

    const mlpRoh = (z[4] ?? "").toLowerCase();
    const mlp = ["ja", "yes", "true", "x", "1"].includes(mlpRoh);
    if (mlpRoh !== "" && !mlp && !["nein", "no", "false", "0"].includes(mlpRoh)) {
      beanstandungen.push({
        art: "warnung",
        zeile,
        text: `In Spalte E steht "${z[4] ?? ""}" statt "ja" oder "nein". Gelesen wird nein.`,
      });
    }

    const filter: Record<string, string[]> = {};
    for (const roh of zellZeilen(z[6] ?? "")) {
      const teil = trenneFilter(roh);
      if (teil === null) {
        beanstandungen.push({
          art: "warnung",
          zeile,
          text:
            `Der Filter "${roh}" hat nicht die Form schlüssel=wert. Er wird ausgelassen.`,
        });
        continue;
      }
      filter[teil.schluessel] = teil.werte;
    }

    eigenschaften.push({
      propertyId,
      name: z[1] ?? "",
      beschreibung: z[2] ?? "",
      typ: typRoh === "document" ? "document" : "property",
      mlp,
      semanticIds: zellZeilen(z[5] ?? ""),
      filter,
    });
  }

  if (eigenschaften.length === 0 && beanstandungen.length === 0) {
    beanstandungen.push({
      art: "fehler",
      text: "In der Tabelle steht unter der Kopfzeile kein einziger Datenpunkt.",
    });
  }

  return {
    eigenschaften,
    beanstandungen,
    ueberblick: { blatt: blatt.name, eigenschaften: eigenschaften.length },
  };
}
