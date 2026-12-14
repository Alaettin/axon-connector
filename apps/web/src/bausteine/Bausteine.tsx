import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { Beanstandung } from "@/daten/typen";

/**
 * Die Bauteile, die in mehr als einem Bereich vorkommen.
 *
 * Alle Maße und Farben stammen aus den Entwürfen und sind dort gemessen, nicht erfunden.
 * Wer einen Wert ändert, ändert ihn zuerst in `Design-System.md`.
 */

/** Eine Glaskarte. `data-glas` ist Pflicht, siehe den Kommentar in `tokens.css`. */
export function Glaskarte({
  children,
  style,
  className,
  title,
  onDragOver,
  onDrop,
}: {
  children: ReactNode;
  style?: CSSProperties;
  className?: string;
  /** Ein erklärender Hinweis beim Überfahren, etwa für eine Kennzahl wie p95. */
  title?: string;
  /** Für Flächen, in denen Spalten oder Zeilen verschoben werden. */
  onDragOver?: (e: DragEvent) => void;
  onDrop?: (e: DragEvent) => void;
}) {
  return (
    <div
      data-glas
      className={className}
      title={title}
      onDragOver={onDragOver}
      onDrop={onDrop}
      style={{ borderRadius: "var(--radius-karte)", ...style }}
    >
      {children}
    </div>
  );
}

/** Der Kopfblock eines Bereichs: Titel links, Kennzahlen rechts. */
export function Bereichskopf({
  titel,
  kennzahlen = [],
  nebenTitel,
  untertitel,
  rechts,
}: {
  titel: string;
  /** Ein Satz unter dem Titel, etwa der Überblick über den Bestand. */
  untertitel?: ReactNode;
  kennzahlen?: { wert: string; label: string; farbe?: string }[];
  /**
   * Was zum Titel gehört und deshalb **neben** ihm steht, nicht am anderen Ende der Zeile:
   * die Basis-Adresse im API-Bereich ist keine Bedienung, sondern die Angabe, um die es auf
   * dem ganzen Bildschirm geht. Rechts, zwischen Titel und Kennzahlen, sah sie aus wie ein
   * Rest und wurde beschnitten.
   */
  nebenTitel?: ReactNode;
  rechts?: ReactNode;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 24,
        flex: "none",
        padding: "2px 0 0",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 16, minWidth: 0 }}>
        <h1
          className="font-mark"
          style={{
            fontSize: "var(--t-page)",
            letterSpacing: "var(--tr-page)",
            fontWeight: 700,
            lineHeight: 1.15,
            margin: 0,
            flex: "none",
            color: "var(--c-schrift)",
          }}
        >
          {titel}
        </h1>
        {nebenTitel}
      </div>
      {/*
        Kennzahlen als Satz unter dem Titel, nicht als große Zahlen am rechten Rand: dort
        standen sie bis zum 11.12.2026 und lasen sich wie ein Armaturenbrett, auf einem
        Bildschirm, der zum Arbeiten da ist.
      */}
      {(untertitel !== undefined || kennzahlen.length > 0) && (
        <span style={{ fontSize: "var(--t-body)", color: "var(--c-schrift-still)" }}>
          {untertitel ?? kennzahlen.map((k) => `${k.wert} ${k.label}`).join(" · ")}
        </span>
      )}
      </div>
      {rechts}
    </div>
  );
}

/**
 * Eine Zahl mit ihrer Beschriftung darunter, wie sie in jeder Vorschau steht.
 *
 * Bis zum 13.08.2026 stand sie nur in den Einstellungen. Seit der Excel-Weg auf „Assets und
 * Werte" liegt und das Datenmodell denselben bekommt, wird sie an drei Stellen gebraucht.
 */
export function Zahl({ wert, text }: { wert: number | string; text: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <span className="font-mono" style={{ fontSize: 18 }}>{wert}</span>
      <span className="mikro">{text}</span>
    </div>
  );
}

/**
 * Eine Beanstandung aus einer eingelesenen Tabelle: Fehler rot, Warnung orange.
 *
 * Der Unterschied ist keine Farbfrage: ein Fehler sperrt das Übernehmen, eine Warnung nicht.
 */
export function Beanstandungszeile({ b }: { b: Beanstandung }) {
  const { t } = useTranslation();
  const istFehler = b.art === "fehler";
  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 8,
        padding: "8px 10px",
        borderRadius: 4,
        background: istFehler ? "rgb(194 78 30 / 0.12)" : "rgb(247 112 57 / 0.12)",
        border: `1px solid ${istFehler ? "rgb(194 78 30 / 0.45)" : "rgb(247 112 57 / 0.45)"}`,
      }}
    >
      <span
        aria-hidden
        style={{ width: 6, height: 6, borderRadius: "50%", marginTop: 5, flex: "none", background: istFehler ? "var(--c-fehler)" : "var(--c-warn)" }}
      />
      <span style={{ fontSize: "var(--t-ui)", lineHeight: 1.45 }}>
        {b.zeile !== undefined && (
          <span className="font-mono" style={{ opacity: 0.7, marginRight: 6 }}>
            {t("bausteine.zeile", { nummer: b.zeile })}
          </span>
        )}
        {b.text}
      </span>
    </div>
  );
}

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
      <Austauschknopf text={textHeraus} titel={titelHeraus} pfad={PFEIL_HERAUS} onClick={herunterladen} />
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

/** Die Werkzeugleiste über einer Tabelle. */
export function Werkzeugleiste({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 10,
        flex: "none",
      }}
    >
      {children}
    </div>
  );
}

/**
 * Eine Segmentgruppe, wie sie im Entwurf viermal vorkommt (Zeilenart, Sprache, Zeitraum,
 * Filter). Zwei Größen, sonst identisch.
 */
export function Segmentgruppe<T extends string>({
  label,
  werte,
  gewaehlt,
  setzen,
  klein = false,
}: {
  label?: string;
  werte: { schluessel: T; text: string }[];
  gewaehlt: T;
  setzen: (w: T) => void;
  klein?: boolean;
}) {
  return (
    <div
      style={{
        // inline-flex: in einer Spalte gestreckt sah sie aus wie ein Eingabefeld.
        display: "inline-flex",
        alignSelf: "flex-start",
        alignItems: "center",
        gap: 0,
        padding: 2,
        borderRadius: "var(--radius-knopf)",
        border: "1px solid var(--c-rand-feld)",
        background: "#fff",
      }}
    >
      {label !== undefined && <span className="mikro" style={{ padding: "0 8px 0 6px" }}>{label}</span>}
      {werte.map((w) => (
        <button
          key={w.schluessel}
          type="button"
          aria-pressed={gewaehlt === w.schluessel}
          onClick={() => {
            setzen(w.schluessel);
          }}
          style={{
            padding: klein ? "4px 11px" : "6px 13px",
            borderRadius: "var(--radius-knopf)",
            border: 0,
            fontFamily: "inherit",
            fontWeight: 600,
            fontSize: klein ? "12px" : "var(--t-ui)",
            cursor: "pointer",
            background: gewaehlt === w.schluessel ? "var(--c-akzent-flaeche)" : "transparent",
            color: gewaehlt === w.schluessel ? "var(--c-akzent-hell)" : "var(--c-schrift-still)",
            transition: "color var(--dauer) var(--kurve), background var(--dauer) var(--kurve)",
          }}
        >
          {w.text}
        </button>
      ))}
    </div>
  );
}

/** Der Kippschalter aus der Werkzeugleiste. */
export function Kippschalter({
  an,
  setzen,
  text,
  titel,
}: {
  an: boolean;
  setzen: (an: boolean) => void;
  text: string;
  titel?: string;
}) {
  return (
    <button
      onClick={() => {
        setzen(!an);
      }}
      title={titel}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "6px 4px",
        borderRadius: "var(--radius-knopf)",
        border: 0,
        background: "transparent",
        fontFamily: "inherit",
        cursor: "pointer",
        color: "var(--c-schrift)",
        fontSize: "var(--t-ui)",
        transition: "color 140ms, border-color 140ms",
      }}
    >
      <span
        aria-hidden
        style={{
          position: "relative",
          width: 32,
          height: 18,
          borderRadius: 9,
          flex: "none",
          background: an ? "var(--c-akzent)" : "var(--c-rand-feld)",
          transition: "background 180ms",
        }}
      >
        <span
          style={{
            position: "absolute",
            top: 2,
            left: an ? 16 : 2,
            width: 14,
            height: 14,
            borderRadius: "50%",
            background: "#fff",
            boxShadow: "0 1px 2px rgb(27 29 38 / 0.2)",
            transition: "left 180ms cubic-bezier(.2,.7,.3,1)",
          }}
        />
      </span>
      {text}
    </button>
  );
}

/** Ein Suchfeld mit dem Präfixzeichen aus den Entwürfen. */
export function Suchfeld({
  wert,
  setzen,
  platzhalter,
  breite,
}: {
  wert: string;
  setzen: (w: string) => void;
  platzhalter: string;
  breite?: CSSProperties;
}) {
  return (
    <div
      className="suchfeld"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "0 12px",
        height: 36,
        borderRadius: 0,
        border: "1px solid var(--c-rand-feld)",
        background: "#fff",
        ...breite,
      }}
    >
      <svg aria-hidden viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" style={{ flex: "none", color: "var(--c-schrift-stiller)" }}>
        <circle cx="7" cy="7" r="4.5" />
        <path d="M10.5 10.5L14 14" strokeLinecap="round" />
      </svg>
      <input
        value={wert}
        onChange={(e) => {
          setzen(e.target.value);
        }}
        placeholder={platzhalter}
        className="outline-none"
        style={{
          border: 0,
          background: "transparent",
          color: "var(--c-schrift)",
          fontFamily: "inherit",
          fontSize: "var(--t-ui)",
          width: "100%",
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
   * zuging. Gefunden am 12.08.2026.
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
        transition: "color var(--dauer) var(--kurve), border-color var(--dauer) var(--kurve), background var(--dauer) var(--kurve)",
        ...stile[art],
        ...style,
      }}
    >
      {children}
    </button>
  );
}

/**
 * Ein Popover, das an einem Element hängt.
 *
 * Die Ankerrechnung ist in allen Entwürfen dieselbe und steht deshalb genau hier:
 * `x = max(12, min(links, Fensterbreite - Breite - 12))`, `y = unterkante + 8`, bei Bedarf
 * nach unten begrenzt. Ohne die Begrenzung rutscht ein Popover am rechten oder unteren Rand
 * aus dem Bild.
 */
export function ankerVon(
  el: HTMLElement,
  breite: number,
  reserve = 0,
): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  return {
    x: Math.max(12, Math.min(r.left, window.innerWidth - breite - 12)),
    y: reserve === 0 ? r.bottom + 8 : Math.min(r.bottom + 8, window.innerHeight - reserve),
  };
}

/**
 * **Immer an `document.body`, nie dort, wo das Popover steht.**
 *
 * Gemessen am 13.08.2026: `[data-glas]` setzt `backdrop-filter`, und das erzeugt nicht nur
 * einen eigenen Stapelkontext, sondern auch einen **Enthaltungsblock für `position: fixed`**.
 * Das Profilmenü hängt in der Kopfzeile, also war sein `inset: 0` die Kopfzeile und sein
 * `zIndex: 9` galt nur zwischen deren Kindern. Der Bereichskopf im `main` steht im DOM später
 * und malte darüber. Die Ankerrechnung ist bereits in Fensterkoordinaten und passt erst hier.
 */
export function AnkerPopover({
  anker,
  breite = 320,
  schliessen,
  dunkeln = false,
  children,
}: {
  anker: { x: number; y: number };
  breite?: number;
  schliessen: () => void;
  dunkeln?: boolean;
  children: ReactNode;
}) {
  return createPortal(
    <div
      onClick={schliessen}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9,
        background: dunkeln ? "rgb(27 29 38 / 0.32)" : "transparent",
      }}
    >
      <div
        onClick={(e) => {
          e.stopPropagation();
        }}
        style={{
          position: "absolute",
          top: anker.y,
          left: anker.x,
          width: breite,
          borderRadius: "var(--radius-karte)",
          background: "var(--c-dialog)",
          border: "1px solid rgb(27 29 38 / 0.121)",
          boxShadow: "0 20px 56px rgb(27 29 38 / 0.14)",
          padding: "14px 16px 13px",
          display: "flex",
          flexDirection: "column",
          gap: 9,
        }}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Ein mittiger Dialog mit Titelzeile, Rumpf und einer Fußzeile für die Knöpfe.
 *
 * Am `document.body` aus demselben Grund wie `AnkerPopover`, und mit Escape zum Schließen:
 * ein Dialog, den nur ein Klick auf den Rand schließt, ist auf der Tastatur eine Sackgasse.
 */
export function Dialog({
  mikro,
  titel,
  breite = 560,
  schliessen,
  fuss,
  children,
}: {
  mikro?: string;
  titel: string;
  breite?: number;
  schliessen: () => void;
  fuss?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    function taste(e: KeyboardEvent) {
      if (e.key === "Escape") schliessen();
    }
    window.addEventListener("keydown", taste);
    return () => {
      window.removeEventListener("keydown", taste);
    };
  }, [schliessen]);

  return createPortal(
    <div
      onClick={schliessen}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9,
        background: "rgb(27 29 38 / 0.32)",
        display: "grid",
        placeItems: "center",
        padding: 32,
      }}
    >
      <div
        role="dialog"
        aria-modal
        aria-label={titel}
        onClick={(e) => {
          e.stopPropagation();
        }}
        style={{
          width: breite,
          maxWidth: "100%",
          maxHeight: "100%",
          display: "flex",
          flexDirection: "column",
          borderRadius: "var(--radius-karte)",
          border: "1px solid rgb(27 29 38 / 0.121)",
          background: "var(--c-dialog)",
          boxShadow: "0 28px 70px rgb(27 29 38 / 0.14)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 5,
            padding: "16px 20px 14px",
            borderBottom: "1px solid rgb(27 29 38 / 0.066)",
            flex: "none",
          }}
        >
          {mikro !== undefined && <span className="mikro">{mikro}</span>}
          <span
            className="font-mark"
            style={{ fontSize: 19, letterSpacing: "-.012em", lineHeight: 1.15, fontWeight: 500 }}
          >
            {titel}
          </span>
        </div>

        <div style={{ padding: "16px 20px", overflow: "auto", minHeight: 0, display: "flex", flexDirection: "column", gap: 14 }}>
          {children}
        </div>

        {fuss !== undefined && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              flexWrap: "wrap",
              padding: "13px 20px",
              borderTop: "1px solid rgb(27 29 38 / 0.066)",
              flex: "none",
            }}
          >
            {fuss}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** Die Bestätigungsfrage aus den Entwürfen: Titel, Folgesatz, zwei Knöpfe. */
export function Bestaetigung({
  anker,
  titel,
  text,
  knopf,
  art = "gefahr",
  breite = 320,
  dunkeln = false,
  ja,
  abbrechen,
}: {
  anker: { x: number; y: number };
  titel: string;
  text: string;
  knopf?: string;
  art?: "gefahr" | "warn";
  breite?: number;
  dunkeln?: boolean;
  ja: () => void;
  abbrechen: () => void;
}) {
  const { t } = useTranslation();
  return (
    <AnkerPopover anker={anker} breite={breite} schliessen={abbrechen} dunkeln={dunkeln}>
      <span style={{ fontSize: "var(--t-body)", fontWeight: 500 }}>{titel}</span>
      {/*
        Der Folgesatz nennt die **Auswirkung**, nicht die Handlung. "Wirklich löschen?" sagt
        dem Nutzer nichts, was er nicht weiß.
      */}
      <span
        style={{
          fontSize: "var(--t-ui)",
          lineHeight: 1.5,
          color: "var(--c-schrift-still)",
          textWrap: "pretty",
        }}
      >
        {text}
      </span>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 3 }}>
        <Knopf art="still" onClick={abbrechen} style={{ padding: "7px 13px", color: "var(--c-schrift)" }}>
          {t("allgemein.abbrechen")}
        </Knopf>
        <Knopf art={art} onClick={ja} style={{ padding: "7px 14px" }}>
          {knopf ?? t("allgemein.entfernen")}
        </Knopf>
      </div>
    </AnkerPopover>
  );
}

/**
 * Ein winziges „i" mit einem Hinweis beim Überfahren.
 *
 * Für Kennzahlen, deren Name allein nicht reicht: p95 heißt niemandem etwas, der nicht
 * ohnehin weiß, was ein Perzentil ist. Der Hinweis steht **neben** der Zahl und nicht darunter
 * als Dauertext: er wird einmal gelesen und danach nie wieder gebraucht.
 *
 * Ein `title` und kein eigenes Fenster: der Browser platziert ihn, er überlebt jedes Layout,
 * und er funktioniert auch dort, wo ein selbstgebautes Popover aus dem Bild rutschen würde.
 */
export function Hinweiszeichen({ text, breite = 300 }: { text: string; breite?: number }) {
  const [anker, setAnker] = useState<{ x: number; y: number } | null>(null);

  return (
    <>
      <span
        aria-label={text}
        role="note"
        tabIndex={0}
        onMouseEnter={(e) => {
          setAnker(ankerVon(e.currentTarget, breite, 140));
        }}
        onMouseLeave={() => {
          setAnker(null);
        }}
        onFocus={(e) => {
          setAnker(ankerVon(e.currentTarget, breite, 140));
        }}
        onBlur={() => {
          setAnker(null);
        }}
        style={{
          display: "grid",
          placeItems: "center",
          width: 13,
          height: 13,
          flex: "none",
          borderRadius: "50%",
          border: `1px solid ${anker === null ? "rgb(27 29 38 / 0.165)" : "var(--c-schrift-still)"}`,
          color: anker === null ? "var(--c-schrift-stiller)" : "var(--c-schrift)",
          fontSize: 9,
          lineHeight: 1,
          cursor: "help",
          transition: "color 130ms, border-color 130ms",
        }}
      >
        i
      </span>

      {anker !== null &&
        /*
         * Kein `title` des Browsers: der sieht auf jedem Rechner anders aus, kommt mit einer
         * Sekunde Verzögerung und trägt die Schrift des Betriebssystems mitten in eine
         * Oberfläche, die sonst durchgestaltet ist. Dieselbe Fläche wie die Popover, nur
         * kleiner und ohne Klickfang: ein Hinweis, den man wegklicken muss, ist keiner.
         *
         * An `document.body` aus demselben Grund wie `AnkerPopover`: in einer Glasfläche wäre
         * `position: fixed` an deren Kasten gebunden.
         */
        createPortal(
          <div
            role="tooltip"
            style={{
              position: "fixed",
              top: anker.y,
              left: anker.x,
              width: breite,
              zIndex: 10,
              pointerEvents: "none",
              borderRadius: "var(--radius-karte)",
              background: "var(--c-dialog)",
              border: "1px solid rgb(27 29 38 / 0.121)",
              boxShadow: "0 18px 46px rgb(27 29 38 / 0.14)",
              padding: "11px 13px",
              fontSize: "var(--t-ui)",
              lineHeight: 1.5,
              color: "var(--c-schrift-still)",
              textWrap: "pretty",
            }}
          >
            {text}
          </div>,
          document.body,
        )}
    </>
  );
}

/**
 * Das Entfernen-Kreuz, wie es die Entwürfe an jeder Listen- und Rasterzeile zeichnen.
 *
 * Ruhend ein gedämpftes Grau, beim Überfahren **rot hinterlegt** und weiß:
 * `style-hover="background:rgba(226,59,78,.28);color:#fff"` (Entwurf `Assets und Werte:193`,
 * `Dokumente:121`, `Datenmodell:162`), bei den kleinen Kreuzen `.32`.
 *
 * Bis zum 12.08.2026 stand dasselbe Kreuz fünfmal handgeschrieben im Bestand, mit vier
 * verschiedenen Farbwerten in drei Größen und **ohne jeden Überfahreffekt**. Genau deshalb
 * ist niemandem aufgefallen, dass er fehlt: es gab keine Stelle, an der er hätte stehen
 * müssen.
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
        background: ueber
          ? `rgb(194 78 30 / ${gross ? "0.28" : "0.32"})`
          : "transparent",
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
 * **Sie ruht sichtbar.** Der Entwurf zeichnet sie unsichtbar bis zum Überfahren
 * (`Assets und Werte.dc.html:203` und `:229`), und genau so war sie bis zum 24.08.2026
 * gebaut: 20 × 20 px, Rahmen, Fläche und Schrift allesamt durchsichtig. Ein Kollege hat den
 * Bildschirm daraufhin für „nur mit Excel zu füllen" gehalten und die Marke erst nach
 * längerem Suchen entdeckt. Eine Schaltfläche, die niemand findet, gibt es nicht. Ruhend ist
 * sie jetzt ein blasser Umriss, beim Überfahren wie im Entwurf grün.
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
        color: kopiert ? "var(--c-akzent-hell)" : ueber ? "var(--c-schrift)" : "var(--c-schrift-still)",
        transition: "color 130ms, border-color 130ms, background 130ms",
      }}
    >
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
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

/**
 * Der Ladehinweis: ein drehender Ring, mittig, mit einem Satz darunter.
 *
 * **Er ist nicht dasselbe wie ein leerer Zustand, und das war der Fehler.** Solange die
 * Antwort noch unterwegs ist, sieht ein Bestand mit hundert Dateien genauso aus wie einer
 * ohne, und der Leerzustand behauptet dann „noch keine Dokumente" über etwas, das gleich
 * dasteht. Wer das einmal liest, glaubt beim zweiten Mal auch dem richtigen Leerzustand
 * nicht mehr.
 *
 * `prefers-reduced-motion` hält den Schimmer an, das steht in `tokens.css` global.
 */
export function Ladeanzeige({ text, zeilen = 5 }: { text?: string; zeilen?: number }) {
  // Ein Skelett in der Form einer Liste: der Bildschirm springt beim Eintreffen der Daten
  // nicht von einem Kreisel in der Mitte auf Zeilen oben. Der Text bleibt für Vorleser.
  const breiten = [62, 48, 71, 39, 56, 66, 44];
  return (
    <div role="status" style={{ display: "flex", flexDirection: "column", padding: "8px 0" }}>
      {Array.from({ length: zeilen }, (_, i) => (
        <div key={i} aria-hidden className="skelett-zeile">
          <span className="skelett" style={{ width: `${String(breiten[i % breiten.length])}%` }} />
          <span className="skelett" style={{ width: 90, marginLeft: "auto" }} />
        </div>
      ))}
      {text !== undefined && <span className="sr-only">{text}</span>}
    </div>
  );
}

/**
 * Ein leerer Zustand.
 *
 * **Die Entwürfe kennen keinen.** Sie starten immer mit gefüllten Daten, ein frisch
 * angelegter Konnektor ist aber leer, und das ist der erste Bildschirm, den ein neuer
 * Nutzer sieht. Er zeigt deshalb den Weg und behauptet nicht, es sei etwas kaputt.
 */
export function Leerzustand({
  titel,
  text,
  aktion,
}: {
  titel: string;
  text: string;
  aktion?: ReactNode;
}) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 12,
        padding: "64px 24px",
        textAlign: "center",
      }}
    >
      <span
        className="font-mark"
        style={{ fontSize: 22, fontWeight: 500, letterSpacing: "-.014em" }}
      >
        {titel}
      </span>
      <span
        style={{
          fontSize: "var(--t-body)",
          lineHeight: 1.55,
          color: "var(--c-schrift-still)",
          maxWidth: "46ch",
          textWrap: "pretty",
        }}
      >
        {text}
      </span>
      {aktion !== undefined && <div style={{ marginTop: 6 }}>{aktion}</div>}
    </div>
  );
}

/**
 * Der Zähler „n Änderungen offen" samt Speichern-Knopf.
 *
 * Er ist der Grund, warum die Bearbeitungs-API eine **Sammeländerung** ist und kein Endpunkt
 * je Feld: hier klickt jemand einmal, und alles geht zusammen hinaus.
 */
export function Aenderungszaehler({
  anzahl,
  speichern,
  verwerfen,
  laeuft,
}: {
  anzahl: number;
  speichern: () => void;
  /** Ohne diesen Weg fehlt der Knopf „Verwerfen". */
  verwerfen?: () => void;
  laeuft: boolean;
}) {
  const { t } = useTranslation();
  /*
   * „Gespeichert" kurz bestätigen, sobald ein Speichern ohne Rest endet. Hängt am Übergang
   * von „läuft" zu „fertig", nicht an der Zahl: auch Verwerfen bringt sie auf null, und das
   * ist kein Speichern.
   */
  const [bestaetigt, setBestaetigt] = useState(false);
  const lief = useRef(false);
  useEffect(() => {
    if (lief.current && !laeuft && anzahl === 0) setBestaetigt(true);
    lief.current = laeuft;
  }, [laeuft, anzahl]);
  useEffect(() => {
    if (!bestaetigt) return;
    const uhr = window.setTimeout(() => {
      setBestaetigt(false);
    }, 2200);
    return () => {
      window.clearTimeout(uhr);
    };
  }, [bestaetigt]);

  if (anzahl === 0 && !bestaetigt) return null;
  return (
    <div className="speicherleiste" role="status">
      {anzahl === 0 ? (
        <span>{t("bausteine.gespeichert")}</span>
      ) : (
        <>
          <span>{t("bausteine.aenderungOffen", { count: anzahl })}</span>
          {verwerfen !== undefined && (
            <button type="button" className="speicherleiste-verwerfen" onClick={verwerfen} disabled={laeuft}>
              {t("allgemein.verwerfen")}
            </button>
          )}
          <Knopf art="haupt" onClick={speichern} disabled={laeuft}>
            {t(laeuft ? "bausteine.speichertLaeuft" : "allgemein.speichern")}
          </Knopf>
        </>
      )}
    </div>
  );
}
