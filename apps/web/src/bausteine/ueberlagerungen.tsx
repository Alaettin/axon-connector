import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Knopf } from "./knoepfe";

/**
 * Ein Popover, das an einem Element hängt.
 *
 * Die Ankerrechnung ist in allen Entwürfen dieselbe und steht deshalb genau hier:
 * `x = max(12, min(links, Fensterbreite - Breite - 12))`, `y = unterkante + 8`, bei Bedarf
 * nach unten begrenzt. Ohne die Begrenzung rutscht ein Popover am rechten oder unteren Rand
 * aus dem Bild.
 */
export function ankerVon(el: HTMLElement, breite: number, reserve = 0): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  return {
    x: Math.max(12, Math.min(r.left, window.innerWidth - breite - 12)),
    y: reserve === 0 ? r.bottom + 8 : Math.min(r.bottom + 8, window.innerHeight - reserve),
  };
}

/**
 * **Immer an `document.body`, nie dort, wo das Popover steht.**
 *
 * `[data-glas]` setzt `backdrop-filter`, und das erzeugt nicht nur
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

        <div
          style={{
            padding: "16px 20px",
            overflow: "auto",
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
            gap: 14,
          }}
        >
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
        <Knopf
          art="still"
          onClick={abbrechen}
          style={{ padding: "7px 13px", color: "var(--c-schrift)" }}
        >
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
