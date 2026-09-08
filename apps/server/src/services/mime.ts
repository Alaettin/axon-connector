/**
 * MIME-Typ **aus der Endung**, nicht aus dem Header.
 *
 * Beim Hochladen meldet der Browser fuer CAD-Dateien `file.type === ""`, und ein Speicher
 * liefert dann `application/octet-stream`. Ein Header ist damit nie leer, und eine
 * Endungstabelle **dahinter** laeuft ins Leere: sie greift nie, weil immer schon etwas
 * dasteht. Die Endung hat deshalb Vorrang, und der Nutzer kann den Wert von Hand
 * korrigieren.
 */
const NACH_ENDUNG: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
  pdf: "application/pdf",
  xml: "application/xml",
  json: "application/json",
  zip: "application/zip",
  txt: "text/plain",
  csv: "text/csv",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  aasx: "application/asset-administration-shell-package",
  // CAD. Beide sind bei IANA unter `image/` registriert, und genau das ist die Falle,
  // siehe `istInlineBild`.
  dwg: "image/vnd.dwg",
  dxf: "image/vnd.dxf",
  stp: "model/step",
  step: "model/step",
  igs: "model/iges",
  iges: "model/iges",
  stl: "model/stl",
  edz: "application/octet-stream",
};

export function mimeAusName(dateiname: string): string {
  const punkt = dateiname.lastIndexOf(".");
  if (punkt < 0 || punkt === dateiname.length - 1) return "application/octet-stream";
  const endung = dateiname.slice(punkt + 1).toLowerCase();
  return NACH_ENDUNG[endung] ?? "application/octet-stream";
}

/**
 * Ist das ein Bild, das inline als Base64 ausgeliefert werden darf?
 *
 * **Nicht `startsWith("image/")`.** `image/vnd.dwg` und `image/vnd.dxf` sind bei IANA
 * unter `image/` registriert, sind aber CAD-Zeichnungen und keine Bilder. Ein
 * Praefixvergleich liefert eine 40-MB-Zeichnung als Base64 inline aus. Der Excel Connector
 * hat dafuer eine eigene Pruefung, Global Connector und Connector Proxy haben die Luecke
 * bis heute.
 *
 * Gebraucht wird das in Auftrag 2 und 3. Es steht hier, weil die Regel zur Ableitung des
 * Typs gehoert und nicht zur Auslieferung.
 */
export function istInlineBild(mimeType: string): boolean {
  if (!mimeType.startsWith("image/")) return false;
  return !mimeType.startsWith("image/vnd.");
}

/** Der Abholweg eines Dokumentwerts. */
export type Weg = "wert" | "referenz" | "ticket";

/**
 * Der Abholweg eines **gespeicherten** Dokuments, abgeleitet statt gewaehlt.
 *
 * Der Guide laesst hier keine Wahl. Seine Tabelle im Kapitel „Document Value Retrieval"
 * fuehrt `By Value` als **„supported only for image documents"**, und `By Ticket` ist bei
 * Bildern verboten. Fuer ein gespeichertes Dokument folgt daraus genau eine Zuordnung:
 * Bild geht `wert`, alles andere geht `ticket`.
 *
 * Die Regel stand bisher nur in einer Richtung im Baum (`bild-kein-ticket` in
 * `pruefeWeg`). Die andere fehlte, und der Excel-Import setzte jedes Datenblatt auf
 * `wert`, also Base64 mitten in die Antwort von `/values`.
 *
 * `referenz` bleibt unberuehrt: eine Adresse ist eine Wahl des Kunden, und der Guide
 * erlaubt sie fuer alles.
 */
export function wegFuerDokument(weg: Weg, mimeType: string | null): Weg {
  if (weg === "referenz") return "referenz";
  return mimeType !== null && istInlineBild(mimeType) ? "wert" : "ticket";
}
