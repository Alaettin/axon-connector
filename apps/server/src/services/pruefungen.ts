import { badRequest } from "../errors.js";
import { istInlineBild } from "./mime.js";

/**
 * Die Regeln, die für **jeden** Schreibweg gelten.
 *
 * Drei Wege schreiben Fachdaten: die Aussaat, die Sammeländerung aus der Oberfläche und der
 * Excel-Import. Stünden die Prüfungen dreimal da, wäre die dritte Kopie irgendwann die
 * unvollständige, und ausgerechnet der Excel-Import ist der Weg, über den echte Kundendaten
 * hereinkommen.
 *
 * Was hier geprüft wird, ist der Vertrag nach außen, nicht Geschmack: eine `itemId` landet
 * in einer AAS, eine `propertyId` steht in den Zuordnungsregeln der DTI, und ein Bild auf
 * dem Ticketweg fällt erst im AAS Viewer auf, also beim Kunden.
 */

/**
 * Sprachkennzeichen, **strenger als das Muster der Spec**.
 *
 * Dort steht `^[a-zA-z]{2}(-[a-zA-z]{2})?$`, und der Bereich `Z` bis `z` schließt `[ \ ] ^ _`
 * und das Gravis mit ein. Das ist ein Fehler in der Datei, kein weiter Zeichenvorrat. Wer
 * strenger prüft, lehnt niemanden ab, den die Gegenseite annähme.
 */
export const LOCALE = /^[A-Za-z]{2}(-[A-Za-z]{2})?$/;

/**
 * Zeichen, die XML 1.0 verbietet.
 *
 * Erlaubt sind laut XML 1.0: #x9, #xA, #xD und ab #x20 aufwärts, ohne die Ersatzzeichen und
 * ohne #xFFFE und #xFFFF. Als Escape-Folgen geschrieben, nicht als Rohzeichen: sonst stehen
 * unsichtbare Steuerzeichen im Quelltext.
 */
// eslint-disable-next-line no-control-regex
export const XML_VERBOTEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/;

/** Nur diese Zeichen in einer `itemId`, wie im Entwurf und wie beim Vorgänger. */
export const KENNUNG_ERLAUBT = /^[A-Za-z0-9_-]+$/;

/** Der Guide rät zu höchstens so vielen Zeichen in einer `itemId`. Kein Fehler, eine Warnung. */
export const ITEMID_EMPFOHLEN = 50;

export function pruefeItemId(itemId: string): void {
  if (itemId.length < 1 || itemId.length > 2048) {
    throw badRequest("itemid-laenge", `itemId "${itemId}" must be 1 to 2048 characters.`);
  }
  if (XML_VERBOTEN.test(itemId)) {
    throw badRequest("itemid-zeichen", `itemId "${itemId}" contains characters XML 1.0 forbids.`);
  }
  try {
    // URL-kodierbar. `encodeURIComponent` wirft bei einer kaputten Ersatzzeichenfolge.
    encodeURIComponent(itemId);
  } catch {
    throw badRequest("itemid-zeichen", `itemId "${itemId}" is not URL-encodable.`);
  }
}

export function pruefePropertyId(propertyId: string): void {
  // Groß- und Kleinschreibung wird unterschieden, das sagt die Spec ausdrücklich.
  if (propertyId.length < 1 || propertyId.length > 1000) {
    throw badRequest(
      "property-laenge",
      `propertyId "${propertyId}" must be 1 to 1000 characters.`,
    );
  }
}

export function pruefeSprache(sprache: string): void {
  if (sprache !== "" && !LOCALE.test(sprache)) {
    throw badRequest("sprache-form", `"${sprache}" is not a valid language tag.`);
  }
}

export function pruefeEbene(level: number, name: string): void {
  if (!Number.isInteger(level) || level < 1 || level > 32766) {
    throw badRequest("ebene-level", `A hierarchy level must be 1 to 32766, got ${String(level)}.`);
  }
  if (name.length < 1 || name.length > 450) {
    throw badRequest("ebene-name", "A hierarchy level name must be 1 to 450 characters.");
  }
}

/**
 * Ein Knotenname im Hierarchiepfad eines Assets, etwa „27 Electric".
 *
 * Anders als eine Ebenenbezeichnung darf er **leer** sein: ein Asset, das auf dieser Stufe
 * nicht einsortiert ist, trägt dort nichts. Es zur Pflicht zu machen zwänge zu einem
 * Platzhalternamen, und der stünde danach als echter Knoten in `GET /product/hierarchies`.
 *
 * Verboten sind allein die Zeichen, die kein XML-Dokument tragen kann: die Antwort der DTI
 * geht in eine AAS-Umgebung, und ein Steuerzeichen im Namen macht sie dort unlesbar.
 */
export function pruefeKnotenname(name: unknown): void {
  if (typeof name !== "string") {
    throw badRequest("knoten-name", "A hierarchy node name must be a string.");
  }
  if (name.length > 450) {
    throw badRequest("knoten-name", "A hierarchy node name must be at most 450 characters.");
  }
  if (XML_VERBOTEN.test(name)) {
    throw badRequest("knoten-name", "A hierarchy node name contains characters XML cannot carry.");
  }
}

/**
 * Der Abholweg eines Dokumentwerts.
 *
 * Die Tabelle des Guides im Kapitel „Document Value Retrieval" ordnet gespeicherten
 * Dokumenten genau einen Weg zu, und die Regel hat **zwei Richtungen**:
 *
 * * **Der Ticketweg ist für Bilder nicht erlaubt.** Der Guide sagt es ausdrücklich, und die
 *   OpenAPI verlangt für Bilder sogar Base64.
 * * **`By Value` ist nur für Bilder erlaubt**, dort steht „supported only for image
 *   documents". Ein Datenblatt gehört in den `documents`-Aufruf, nicht in die Antwort von
 *   `/values`.
 *
 * Geprüft war lange nur die erste. Die zweite fehlte, und damit sah die Regel wie eine
 * geprüfte Regel aus. Ohne diese Sperren fällt es erst im AAS Viewer auf.
 *
 * Ein ausdrücklich genannter Weg wird hier **abgelehnt** und nicht stillschweigend
 * umgeschrieben: sonst weicht der gespeicherte Weg von dem ab, was der Aufrufer geschickt
 * hat, und niemand erfährt davon. Wo der Weg nur vorbelegt ist, leitet `wegFuerDokument`
 * ihn ab.
 */
export function pruefeWeg(
  propertyId: string,
  istDokument: boolean,
  weg: string,
  wert: string,
  mimeType: string | null,
): void {
  if (!istDokument && weg !== "wert") {
    throw badRequest("weg-ungueltig", `Only document properties can use "${weg}".`);
  }
  if (weg === "referenz" && !/^https?:\/\//.test(wert)) {
    throw badRequest("referenz-form", 'A "referenz" value must be an http or https address.');
  }
  if (weg === "ticket" && mimeType !== null && istInlineBild(mimeType)) {
    throw badRequest(
      "bild-kein-ticket",
      `Images must not use the ticket path (propertyId "${propertyId}", ${mimeType}).`,
    );
  }
  if (weg === "wert" && istDokument && mimeType !== null && !istInlineBild(mimeType)) {
    throw badRequest(
      "dokument-kein-wert",
      `Only images may use the value path, other documents must use the ticket path ` +
        `(propertyId "${propertyId}", ${mimeType}).`,
    );
  }
}

/**
 * Beanstandungen, die **nicht** blockieren.
 *
 * Sie gehören in die Antwort, nicht in einen Abbruch: ein zulässiger Zwischenstand darf
 * nicht wie ein Fehler aussehen, und eine Warnung, die niemand sieht, ist keine.
 */
export function warnungenZuItemId(itemId: string): string[] {
  if (itemId.length > ITEMID_EMPFOHLEN) {
    return [
      `itemId "${itemId}" is longer than the ${String(ITEMID_EMPFOHLEN)} characters the guide recommends.`,
    ];
  }
  return [];
}
