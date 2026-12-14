import { useTranslation } from "react-i18next";
import type { BestandWert } from "@/daten/typen";
import { ZEILENHOEHE, type Ende } from "./zeilen";

export function Zelle({
  links,
  breite,
  children,
}: {
  links: number;
  breite: number;
  children: React.ReactNode;
}) {
  return (
    <div
      style={{
        position: "absolute",
        top: 0,
        left: links,
        width: breite,
        height: ZEILENHOEHE - 1,
        borderRight: "1px solid var(--glas-rand)",
        display: "flex",
        alignItems: "stretch",
        boxSizing: "border-box",
      }}
    >
      {children}
    </div>
  );
}

export function Teilfeld({
  erster,
  wert,
  grundwert,
  rueckfall,
  rueckfallWert,
  sprache,
  istDokument,
  entwurf,
  dokEntwurf,
  dateiNameVon,
  inBearbeitung,
  aktiv,
  waehlen,
  ziehen,
  oeffnen,
  beende,
  setzen,
  schluessel,
  fokusWaechter,
}: {
  erster: boolean;
  schluessel: string;
  wert: BestandWert | undefined;
  /** Wenn die Zelle nicht aus `werte` kommt, sondern aus dem Hierarchiepfad. */
  grundwert?: string;
  rueckfall?: string;
  rueckfallWert: (s: string) => string;
  sprache: string;
  istDokument: boolean;
  entwurf: string | undefined;
  /** Offene Dateizuordnung. `null` heißt: soll entfernt werden. */
  dokEntwurf?: string | null;
  dateiNameVon?: (id: string) => string;
  inBearbeitung: boolean;
  /** Die aktive Zelle der Auswahl. */
  aktiv: boolean;
  /** Maustaste gedrückt: wählen, mit Umschalt die Auswahl bis hierher erweitern. */
  waehlen: (erweitern: boolean) => void;
  /** Mit gedrückter Taste darübergezogen: die Auswahl wächst mit. */
  ziehen: () => void;
  /** Doppelklick: bearbeiten, bei Dokumenten die Dateiwahl. */
  oeffnen: () => void;
  /** Enter, Tab, Escape oder Blur: wie die Bearbeitung endet, entscheidet das Raster. */
  beende: (wie: Ende) => void;
  setzen: (w: string) => void;
  fokusWaechter: React.RefObject<string | null>;
}) {
  const { t } = useTranslation();
  const text =
    entwurf ?? wert?.wert ?? grundwert ?? (rueckfall === undefined ? "" : rueckfallWert(rueckfall));
  const istRueckfall =
    entwurf === undefined &&
    wert === undefined &&
    grundwert === undefined &&
    rueckfall !== undefined;

  /*
   * Bei Dokumenten steht in der Zelle der **Dateiname**, nicht der Wert. Eine Datei wird
   * gewählt und nicht geschrieben, deshalb ein Popover statt eines Eingabefelds.
   */
  const dateiName =
    dokEntwurf === undefined
      ? (wert?.dateiName ?? null)
      : dokEntwurf === null
        ? null
        : (dateiNameVon?.(dokEntwurf) ?? null);
  const geaendert = entwurf !== undefined || dokEntwurf !== undefined;

  return (
    <div
      /*
       * Der Griff für die Abnahme. Ein Teilfeld ist ein `div` ohne Rolle und ohne Text,
       * solange nichts darin steht, und über seine Lage im virtualisierten Raster zu greifen
       * hieße, die Prüfung an die Geometrie zu binden statt an die Zelle.
       */
      data-zelle={schluessel}
      data-geaendert={geaendert || undefined}
      data-aktiv={aktiv || undefined}
      className="teilfeld"
      onMouseDown={(e) => {
        if (e.button !== 0 || inBearbeitung) return;
        waehlen(e.shiftKey);
      }}
      onMouseEnter={(e) => {
        if (e.buttons === 1) ziehen();
      }}
      onDoubleClick={() => {
        if (!inBearbeitung) oeffnen();
      }}
      title={
        istRueckfall
          ? t("assets.rueckfall", {
              sprache: sprache.toUpperCase(),
              andere: rueckfall.toUpperCase(),
            })
          : undefined
      }
      style={{
        cursor: "cell",
        borderLeft: erster ? "0" : "1px solid var(--glas-rand)",
      }}
    >
      {inBearbeitung && !istDokument ? (
        /*
         * **Das Feld wächst über die Zelle hinaus, solange es bearbeitet wird.** Ein langer
         * Wert liest sich sonst nur als Ausschnitt; so legt sich das Feld über die Nachbarn,
         * wie es eine Tabellenkalkulation auch tut.
         */
        <input
          ref={(el) => {
            /*
             * Fokus mit Wächter. Ohne ihn setzt jeder Rendervorgang den Fokus neu, und der
             * Cursor springt bei jedem Tastendruck ans Ende.
             */
            if (el !== null && fokusWaechter.current !== schluessel) {
              fokusWaechter.current = schluessel;
              el.focus({ preventScroll: true });
              el.setSelectionRange(el.value.length, el.value.length);
            }
          }}
          value={text}
          onChange={(e) => {
            setzen(e.target.value);
          }}
          onKeyDown={(e) => {
            const wie: Ende | null =
              e.key === "Enter"
                ? e.shiftKey
                  ? "oben"
                  : "unten"
                : e.key === "Tab"
                  ? e.shiftKey
                    ? "links"
                    : "rechts"
                  : e.key === "Escape"
                    ? "abbruch"
                    : null;
            if (wie === null) return;
            e.preventDefault();
            fokusWaechter.current = null;
            beende(wie);
          }}
          onBlur={() => {
            if (fokusWaechter.current === schluessel) fokusWaechter.current = null;
            beende("fertig");
          }}
          className="zellfeld"
          style={{ width: `${String(Math.max(text.length + 4, 26))}ch` }}
        />
      ) : istDokument ? (
        dateiName === null ? (
          <span className="dok-leer">{t("assets.dokumentWaehlen")}</span>
        ) : (
          <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <span className="marke" data-dokument>
              {(dateiName.split(".").pop() ?? "").toUpperCase().slice(0, 4)}
            </span>
            <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {dateiName}
            </span>
          </span>
        )
      ) : (
        <span
          style={{
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            // Kursiv und blasser heißt: dieser Wert steht in einer anderen Sprache.
            color: istRueckfall ? "var(--c-schrift-stiller)" : "var(--c-schrift)",
            fontStyle: istRueckfall ? "italic" : "normal",
          }}
        >
          {text}
        </span>
      )}
    </div>
  );
}
