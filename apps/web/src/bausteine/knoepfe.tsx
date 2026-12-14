import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";

/** Ein Knopf der Werkzeugleiste mit Pfeilsymbol, nach dem Entwurf. */
export function Austauschknopf({
  text,
  titel,
  pfad,
  onClick,
}: {
  text: string;
  titel?: string;
  pfad: string;
  onClick: () => void;
}) {
  const [ueber, setUeber] = useState(false);
  return (
    <button
      onClick={onClick}
      onMouseEnter={() => {
        setUeber(true);
      }}
      onMouseLeave={() => {
        setUeber(false);
      }}
      title={titel}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 7,
        padding: "7px 14px",
        borderRadius: "var(--radius-knopf)",
        cursor: "pointer",
        fontFamily: "inherit",
        fontWeight: 500,
        border: `1px solid ${ueber ? "var(--c-schrift)" : "var(--c-rand-feld)"}`,
        background: "#fff",
        color: "var(--c-schrift)",
        fontSize: "var(--t-ui)",
        letterSpacing: "var(--tr-ui)",
        transition: "color 130ms, border-color 130ms",
      }}
    >
      <svg
        aria-hidden
        viewBox="0 0 14 14"
        width="13"
        height="13"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ flex: "none" }}
      >
        <path d={pfad} />
      </svg>
      <span>{text}</span>
    </button>
  );
}

/** Die beiden Pfeile der Austauschknöpfe: heraus und herein. */
export const PFEIL_HERAUS = "M7 1.6v7.2M4.2 6l2.8 2.8L9.8 6M1.8 11.2h10.4";

export const PFEIL_HEREIN = "M7 8.8V1.6M4.2 4.4L7 1.6l2.8 2.8M1.8 11.2h10.4";

/**
 * Das Paar aus „herunterladen" und „einlesen", wie es über Assets und Datenmodell steht.
 *
 * Der Dateiwähler gehört hierher und nicht an die Aufrufstelle: er ist ein verstecktes Feld,
 * das mit dem Knopf zusammen eine Einheit bildet, und ein zurückgesetztes `value` nach jeder
 * Wahl ist Pflicht — sonst löst dieselbe Datei ein zweites Mal kein `change` aus.
 */
export function Tabellenaustausch({
  herunterladen,
  einlesen,
  textHeraus,
  textHerein,
  titelHeraus,
  titelHerein,
  feld,
}: {
  herunterladen: () => void;
  einlesen: (datei: File) => void;
  textHeraus: string;
  textHerein: string;
  titelHeraus?: string;
  titelHerein?: string;
  /**
   * Der versteckte Dateiwähler gehört dem Aufrufer, damit er ihn auch von anderswo öffnen
   * kann, etwa aus einem Leerzustand heraus.
   */
  feld: RefObject<HTMLInputElement | null>;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flex: "none" }}>
      <Austauschknopf
        text={textHeraus}
        titel={titelHeraus}
        pfad={PFEIL_HERAUS}
        onClick={herunterladen}
      />
      <Austauschknopf
        text={textHerein}
        titel={titelHerein}
        pfad={PFEIL_HEREIN}
        onClick={() => feld.current?.click()}
      />
      <input
        ref={feld}
        type="file"
        accept=".xlsx"
        hidden
        onChange={(e) => {
          const d = e.target.files?.[0];
          if (d !== undefined) einlesen(d);
          e.target.value = "";
        }}
      />
    </div>
  );
}

export function Knopf({
  children,
  onClick,
  art = "still",
  disabled,
  titel,
  style,
  typ = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  /**
   * `submit` nur dort, wo der Knopf ein Formular absenden **soll**.
   *
   * Ein `<button>` ohne `type` ist in einem Formular ein Absendeknopf, und die Eingabetaste
   * löst den **ersten** davon aus. In jedem Dialog steht links „Abbrechen": Enter hat also
   * abgebrochen statt bestätigt, und zwar ohne eine Spur, weil der Dialog dabei ordentlich
   * zuging.
   */
  typ?: "button" | "submit";
  /** `haupt` grün, `still` mit Rand, `gefahr` rot, `warn` orange. */
  art?: "haupt" | "still" | "gefahr" | "warn";
  disabled?: boolean;
  titel?: string;
  style?: CSSProperties;
}) {
  const stile: Record<string, CSSProperties> = {
    haupt: {
      background: disabled === true ? "var(--c-rand-feld)" : "var(--c-akzent-knopf)",
      border: "1px solid transparent",
      color: "#fff",
      fontWeight: 600,
    },
    still: {
      background: "#fff",
      border: "1px solid var(--c-rand-feld)",
      color: "var(--c-schrift)",
      fontWeight: 500,
    },
    gefahr: {
      background: "var(--c-fehler)",
      border: "1px solid transparent",
      color: "#fff",
      fontWeight: 600,
    },
    warn: {
      background: "var(--c-warn-text)",
      border: "1px solid transparent",
      color: "#fff",
      fontWeight: 600,
    },
  };
  return (
    <button
      type={typ}
      onClick={onClick}
      disabled={disabled}
      title={titel}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "8px 16px",
        borderRadius: "var(--radius-knopf)",
        fontSize: "var(--t-ui)",
        fontFamily: "inherit",
        whiteSpace: "nowrap",
        opacity: disabled === true && art !== "haupt" ? 0.5 : 1,
        cursor: disabled === true ? "default" : "pointer",
        transition:
          "color var(--dauer) var(--kurve), border-color var(--dauer) var(--kurve), background var(--dauer) var(--kurve)",
        ...stile[art],
        ...style,
      }}
    >
      {children}
    </button>
  );
}

/**
 * Das Entfernen-Kreuz, wie es die Entwürfe an jeder Listen- und Rasterzeile zeichnen.
 *
 * Ruhend ein gedämpftes Grau, beim Überfahren **rot hinterlegt** und weiß:
 * `style-hover="background:rgba(226,59,78,.28);color:#fff"` (Entwurf `Assets und Werte:193`,
 * `Dokumente:121`, `Datenmodell:162`), bei den kleinen Kreuzen `.32`.
 *
 * Ein Baustein statt handgeschriebener Kreuze: sonst laufen Farbwerte, Größen und der
 * Überfahreffekt auseinander, und keiner merkt, dass einer fehlt.
 *
 * `title` ist Pflicht. Ein Kreuz ohne Beschriftung sagt nicht, was es entfernt, und diese
 * Frage stellt sich genau einmal, nämlich zu spät.
 */
export function Kreuz({
  onClick,
  titel,
  gross = true,
  style,
}: {
  onClick: (el: HTMLElement) => void;
  titel: string;
  /** `false` für die Kreuze an Merken und Filterwerten, die im Text stehen. */
  gross?: boolean;
  style?: CSSProperties;
}) {
  const [ueber, setUeber] = useState(false);

  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onClick(e.currentTarget);
      }}
      onMouseEnter={() => {
        setUeber(true);
      }}
      onMouseLeave={() => {
        setUeber(false);
      }}
      title={titel}
      aria-label={titel}
      className="font-mono"
      style={{
        flex: "none",
        lineHeight: 1,
        border: 0,
        cursor: "pointer",
        transition: "background 130ms, color 130ms",
        fontSize: gross ? 12 : 10.5,
        padding: gross ? "3px 5px" : "1px 3px",
        borderRadius: gross ? 3 : 2,
        background: ueber ? `rgb(194 78 30 / ${gross ? "0.28" : "0.32"})` : "transparent",
        color: ueber ? "var(--c-schrift)" : `rgb(255 255 255 / ${gross ? "0.26" : "0.35"})`,
        ...style,
      }}
    >
      ×
    </button>
  );
}

/**
 * Eine Einfügemarke in einer Fuge des Rasters.
 *
 * **Sie ruht sichtbar**, anders als im Entwurf (`Assets und Werte.dc.html:203` und `:229`):
 * eine bis zum Überfahren unsichtbare Marke findet niemand, und der Bildschirm wirkt dann wie
 * „nur mit Excel zu füllen". Ruhend ist sie ein blasser Umriss, beim Überfahren grün.
 *
 * Sie stand zweimal fast gleich in `AssetsUndWerte` und `Datenmodell`; ausgerechnet die
 * Sichtbarkeit an zwei Stellen zu pflegen wäre die Gelegenheit, sie auseinanderlaufen zu
 * lassen.
 */
export function Einfuegemarke({
  titel,
  style,
  onClick,
}: {
  titel: string;
  style: CSSProperties;
  onClick: () => void;
}) {
  const [ueber, setUeber] = useState(false);
  return (
    <button
      onClick={onClick}
      onMouseEnter={() => {
        setUeber(true);
      }}
      onMouseLeave={() => {
        setUeber(false);
      }}
      title={titel}
      aria-label={titel}
      style={{
        position: "absolute",
        width: 20,
        height: 20,
        padding: 0,
        boxSizing: "border-box",
        borderRadius: 5,
        display: "grid",
        placeItems: "center",
        fontSize: 13,
        fontWeight: 600,
        lineHeight: 1,
        zIndex: 2,
        cursor: "pointer",
        transition: "background 120ms, color 120ms, border-color 120ms",
        border: `1px solid ${ueber ? "var(--c-akzent)" : "transparent"}`,
        background: ueber ? "var(--c-akzent)" : "transparent",
        color: ueber ? "#fff" : "transparent",
        ...style,
      }}
    >
      +
    </button>
  );
}

/** Der Kopierknopf, mit dem Hakenwechsel für 1400 ms. */
export function KopierKnopf({ text, titel }: { text: string; titel?: string }) {
  const { t } = useTranslation();
  const [kopiert, setKopiert] = useState(false);
  const [ueber, setUeber] = useState(false);
  const uhr = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (uhr.current !== null) clearTimeout(uhr.current);
    },
    [],
  );

  return (
    <button
      onClick={() => {
        void navigator.clipboard.writeText(text);
        setKopiert(true);
        if (uhr.current !== null) clearTimeout(uhr.current);
        uhr.current = setTimeout(() => {
          setKopiert(false);
        }, 1400);
      }}
      onMouseEnter={() => {
        setUeber(true);
      }}
      onMouseLeave={() => {
        setUeber(false);
      }}
      title={kopiert ? t("bausteine.kopiert") : (titel ?? t("bausteine.kopieren"))}
      style={{
        display: "grid",
        placeItems: "center",
        width: 30,
        height: 30,
        borderRadius: 4,
        cursor: "pointer",
        /*
         * Derselbe Überfahreffekt wie an den übrigen Knöpfen der Entwürfe:
         * `color:#fff;border-color:rgba(255,255,255,.36)`. Ein Knopf ohne Rückmeldung sieht
         * aus wie eine Anzeige, und dann probiert ihn niemand aus.
         */
        border: `1px solid ${ueber ? "rgb(27 29 38 / 0.198)" : "var(--glas-rand)"}`,
        background: ueber ? "rgb(27 29 38 / 0.055)" : "rgb(27 29 38 / 0.045)",
        color: kopiert
          ? "var(--c-akzent-hell)"
          : ueber
            ? "var(--c-schrift)"
            : "var(--c-schrift-still)",
        transition: "color 130ms, border-color 130ms, background 130ms",
      }}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {kopiert ? (
          <polyline points="3,8.5 6.3,12 13,4.5" />
        ) : (
          <>
            <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
            <path d="M10.5 3.2A1.7 1.7 0 0 0 8.8 2H4.2A1.7 1.7 0 0 0 2.5 3.7v4.6a1.7 1.7 0 0 0 1.2 1.6" />
          </>
        )}
      </svg>
    </button>
  );
}
