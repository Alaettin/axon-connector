import { createRequire } from "node:module";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// exceljs haengt am Server-Paket, nicht an der Wurzel. Ueber dessen package.json aufloesen,
// statt es ein zweites Mal in die Wurzel zu haengen: das Skript laeuft einmal, die Abhaengigkeit
// gehoert dorthin, wo sie gebraucht wird.
const verlangeVomServer = createRequire(
  fileURLToPath(new URL("../apps/server/package.json", import.meta.url)),
);
const ExcelJS = (await import(pathToFileURL(verlangeVomServer.resolve("exceljs")).href)).default;

/**
 * Erzeugt die Testfixture aus der echten Kundendatei.
 *
 * **Warum es dieses Skript gibt und nicht nur die Fixture:** die Vertragstests messen gegen
 * ein echtes Blatt, nicht gegen ein selbst gebautes, denn ein selbst gebautes prueft nur die
 * eigene Vorstellung vom Format. Die echte Datei enthaelt aber Namen von Kollegen und
 * Anschriften, und die gehoeren nicht in eine Versionsgeschichte. Also: dieselbe Struktur,
 * dieselbe Zeilenzahl, dieselben Sprachpraefixe, erfundene Personen.
 *
 * Die Quelldatei bleibt draussen (`AXON Studio Design-System/` steht in der `.gitignore`),
 * dieses Skript kommt mit, damit der Vorgang nachvollziehbar ist.
 *
 *   node scripts/anonymisiere-blatt.mjs
 */

const QUELLE = fileURLToPath(
  new URL("../AXON Studio Design-System/uploads/data.xlsx", import.meta.url),
);
const ZIEL = fileURLToPath(new URL("../apps/server/test/fixtures/blatt.xlsx", import.meta.url));

/** Die sechs Visitenkarten. Ihre Spalten werden vollstaendig ersetzt. */
const PERSONEN = ["lschulte", "agruener", "jnagel", "tgalm", "awick", "adogan"];

/**
 * Felder, die auch in der Batteriepack-Spalte ein Personendatum tragen.
 *
 * Alles Uebrige dieser Spalte bleibt: Spannungen, Chemie, CAS-Nummern, Zertifikate. Das ist
 * kein Personendatum, und es ist genau der Teil, dessen Struktur der Test messen soll.
 */
const PERSOENLICH = new Set([
  "FirstName",
  "LastName",
  "Title",
  "ContactPosition",
  "EmailAddress",
  "Phone",
  "Mobile",
  "Fax",
  "Street",
  "Zipcode",
  "CityTown",
  "Webaddress",
  "ManufacturerIdentifier",
  "OperatorIdentifier",
  "UniqueFacilityIdentifier",
]);

/** Erfundene Werte, je Feld und je Personennummer stabil. */
function erfunden(feld, n) {
  const vornamen = ["Mara", "Tobias", "Ines", "Jonas", "Lena", "Ruben"];
  const nachnamen = ["Vogt", "Brenner", "Kaiser", "Sommer", "Reuter", "Falk"];
  const orte = ["Musterstadt", "Beispielheim", "Probenau"];
  const i = n % 6;
  switch (feld) {
    case "FirstName":
      return vornamen[i];
    case "LastName":
      return nachnamen[i];
    case "Title":
      // Belegt lassen, nicht leeren: eine leere Zelle veraendert die Zahl der Werte, und
      // genau die misst der Test.
      return ["Dr.", "Dipl.-Ing.", "M.Sc."][n % 3];
    case "ContactPosition":
      return ["Vertrieb", "Technik", "Einkauf"][n % 3];
    case "EmailAddress":
      return `${String(vornamen[i]).toLowerCase()}.${String(nachnamen[i]).toLowerCase()}@beispiel.invalid`;
    case "Phone":
      return `+49 700 555 0${String(100 + n)}`;
    case "Mobile":
      return `+49 700 555 1${String(100 + n)}`;
    case "Fax":
      return `+49 700 555 2${String(100 + n)}`;
    case "Street":
      return `Beispielweg ${String(10 + n)}`;
    case "Zipcode":
      return `1${String(1000 + n * 7)}`;
    case "CityTown":
      return orte[n % 3];
    case "Webaddress":
      return "https://beispiel.invalid";
    case "ManufacturerIdentifier":
      return `DUNS-000${String(100000 + n)}`;
    case "OperatorIdentifier":
      return `GLN-000${String(1000000 + n)}`;
    case "UniqueFacilityIdentifier":
      return `UFI-000${String(1000 + n)}`;
    default:
      // Alle uebrigen Felder einer Visitenkarte: ein neutraler, aber belegter Wert, damit
      // die Zellbelegung und damit die Kennzahl "Zellen belegt" unveraendert bleibt.
      return `Beispiel ${String(n + 1)}`;
  }
}

function text(zelle) {
  const w = zelle?.value;
  if (w === null || w === undefined) return "";
  if (typeof w === "object") {
    if (Array.isArray(w.richText)) return w.richText.map((t) => t.text).join("").trim();
    if (w.text !== undefined) return String(w.text).trim();
    if (w.result !== undefined) return String(w.result).trim();
    if (w instanceof Date) return w.toISOString().slice(0, 10);
    return "";
  }
  return String(w).trim();
}

/** `EN:Name` wird zu `Name`. Das Praefix bleibt im Blatt, hier zaehlt nur der Feldname. */
function ohnePraefix(roh) {
  const t = /^[A-Za-z]{2}(-[A-Za-z]{2})?:(.*)$/.exec(roh);
  return t ? (t[2] ?? "").trim() : roh;
}

if (!existsSync(QUELLE)) {
  console.error(
    `Die Quelldatei fehlt: ${QUELLE}\n` +
      "Sie liegt im Ordner der Design-Entwuerfe und ist bewusst nicht im Repo. Ohne sie " +
      "laesst sich die Fixture nicht neu erzeugen; die vorhandene bleibt gueltig.",
  );
  process.exit(1);
}

const quelle = new ExcelJS.Workbook();
await quelle.xlsx.readFile(QUELLE);
const blattQ = quelle.worksheets[0];

const ziel = new ExcelJS.Workbook();
const blattZ = ziel.addWorksheet("Asset data");

// Zeile 1: die Asset-IDs. Die sechs Visitenkarten werden umbenannt.
const kopf = [];
for (let s = 1; s <= blattQ.getRow(1).cellCount; s += 1) kopf.push(text(blattQ.getRow(1).getCell(s)));
const neueIds = kopf.map((id, i) => {
  if (i < 2) return id;
  const n = PERSONEN.indexOf(id);
  return n < 0 ? id : `person-0${String(n + 1)}`;
});
blattZ.addRow(neueIds);

// Ab Zeile 2 alles uebernehmen, nur die Werte in den betroffenen Zellen ersetzen.
let imHierarchieblock = false;
for (let z = 2; z <= blattQ.rowCount; z += 1) {
  const zeile = blattQ.getRow(z);
  const spalten = [];
  for (let s = 1; s <= Math.max(zeile.cellCount, neueIds.length); s += 1) {
    spalten.push(text(zeile.getCell(s)));
  }

  const marke = spalten[0] ?? "";
  if (z === 2) imHierarchieblock = marke.toLowerCase() === "hierarchy levels";
  if (imHierarchieblock && z > 2 && marke === "") imHierarchieblock = false;

  const feld = ohnePraefix(marke);
  const raus = spalten.map((wert, s) => {
    if (s < 2 || wert === "") return wert;
    // Die Hierarchiezeilen bleiben, sie tragen Klassifikationen und keine Personen.
    if (imHierarchieblock || marke.toLowerCase() === "hierarchy levels") return wert;
    const n = PERSONEN.indexOf(kopf[s] ?? "");
    if (n >= 0) return erfunden(feld, n);
    return PERSOENLICH.has(feld) ? erfunden(feld, 0) : wert;
  });

  blattZ.addRow(raus);
}

mkdirSync(dirname(ZIEL), { recursive: true });
await ziel.xlsx.writeFile(ZIEL);
console.log(`Fixture geschrieben: ${resolve(ZIEL)}`);
console.log(`${String(blattQ.rowCount)} Zeilen, ${String(neueIds.length - 2)} Assets.`);
