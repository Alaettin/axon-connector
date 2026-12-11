import { useEffect, useRef, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";

/**
 * Verschieben von Spalten und Zeilen: ein Griff zum Ziehen, ein Menü als Weg ohne Maus und
 * die Rechnung von der Lücke zur Stelle.
 *
 * Natives HTML5 Drag and Drop, keine Bibliothek: es gibt genau zwei Listen, beide schicken
 * nach dem Ablegen eine einzige Änderung, und mehr als die Lücke unter dem Zeiger braucht
 * keine von beiden.
 */

/**
 * Die Stelle, die der Dienst für `*-verschieben` erwartet.
 *
 * `luecke` zählt die Fugen von 0 (vor dem ersten) bis `n` (nach dem letzten). Liegt sie hinter
 * dem gezogenen Eintrag, rückt alles um eins auf, sobald er herausgenommen ist. `null` heißt:
 * abgelegt, wo er schon stand.
 */
export function stelleAusLuecke(von: number, luecke: number): number | null {
  const stelle = luecke > von ? luecke - 1 : luecke;
  return stelle === von ? null : stelle;
}

/**
 * Am Rand eines Scrollbereichs mitrollen, solange gezogen wird. `dragover` kommt auch bei
 * ruhender Maus laufend, das genügt als Takt.
 */
export function randRollen(el: HTMLElement, e: DragEvent, achse: "x" | "y") {
  const r = el.getBoundingClientRect();
  const RAND = 56;
  const SCHRITT = 22;
  if (achse === "x") {
    if (e.clientX > r.right - RAND) el.scrollLeft += SCHRITT;
    else if (e.clientX < r.left + RAND) el.scrollLeft -= SCHRITT;
  } else {
    if (e.clientY > r.bottom - RAND) el.scrollTop += SCHRITT;
    else if (e.clientY < r.top + RAND) el.scrollTop -= SCHRITT;
  }
}

/** Sechs Punkte, der übliche Griff. */
export function Griff({
  titel,
  gesperrt = false,
  beimStart,
  beimEnde,
  bild,
}: {
  titel: string;
  gesperrt?: boolean;
  beimStart: () => void;
  beimEnde: () => void;
  /** Das Element, das beim Ziehen unter dem Zeiger mitläuft; ohne Angabe der Griff selbst. */
  bild?: (griff: HTMLElement) => Element | null;
}) {
  return (
    <span
      className="griff"
      data-gesperrt={gesperrt ? "" : undefined}
      draggable={!gesperrt}
      title={titel}
      aria-hidden
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        // Firefox zieht ohne Daten gar nicht los.
        e.dataTransfer.setData("text/plain", titel);
        const b = bild?.(e.currentTarget);
        if (b instanceof HTMLElement) e.dataTransfer.setDragImage(b, 14, 14);
        /*
         * Den Zustand erst im nächsten Bild setzen. Ändert React das DOM noch während
         * `dragstart`, bricht Chrome den Zug mitunter sofort wieder ab.
         */
        requestAnimationFrame(beimStart);
      }}
      onDragEnd={beimEnde}
    >
      <svg width="8" height="14" viewBox="0 0 8 14" fill="currentColor">
        <circle cx="2" cy="3" r="1.2" />
        <circle cx="6" cy="3" r="1.2" />
        <circle cx="2" cy="7" r="1.2" />
        <circle cx="6" cy="7" r="1.2" />
        <circle cx="2" cy="11" r="1.2" />
        <circle cx="6" cy="11" r="1.2" />
      </svg>
    </span>
  );
}

export interface Menuepunkt {
  text: string;
  tun: (knopf: HTMLElement) => void;
  aus?: boolean;
  gefahr?: boolean;
}

/**
 * Ein „⋯"-Knopf mit einer kurzen Liste. Immer sichtbar, wenn auch leise: was nur beim
 * Überfahren erscheint, findet niemand (so ging es dem Kreuz zum Löschen eines Assets).
 */
export function Menue({ titel, punkte }: { titel: string; punkte: Menuepunkt[] }) {
  const [offen, setOffen] = useState<{ x: number; y: number } | null>(null);
  const knopf = useRef<HTMLButtonElement | null>(null);
  const liste = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (offen === null) return;
    liste.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [offen]);

  const schliessen = () => {
    setOffen(null);
    knopf.current?.focus();
  };

  return (
    <>
      <button
        ref={knopf}
        type="button"
        className="menue-knopf"
        title={titel}
        aria-label={titel}
        aria-haspopup="menu"
        aria-expanded={offen !== null}
        onClick={(e) => {
          e.stopPropagation();
          const r = e.currentTarget.getBoundingClientRect();
          setOffen({
            x: Math.max(12, Math.min(r.right - 190, window.innerWidth - 202)),
            y: Math.min(r.bottom + 6, window.innerHeight - 40 * punkte.length - 20),
          });
        }}
      >
        ⋯
      </button>
      {offen !== null &&
        createPortal(
          <div
            onClick={schliessen}
            style={{ position: "fixed", inset: 0, zIndex: 9 }}
          >
            <div
              ref={liste}
              role="menu"
              className="menue-liste"
              style={{ top: offen.y, left: offen.x }}
              onClick={(e) => {
                e.stopPropagation();
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  schliessen();
                  return;
                }
                if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
                e.preventDefault();
                const alle = [
                  ...(liste.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []),
                ];
                const n = alle.indexOf(document.activeElement as HTMLButtonElement);
                const weiter = e.key === "ArrowDown" ? n + 1 : n - 1;
                alle[(weiter + alle.length) % alle.length]?.focus();
              }}
            >
              {punkte.map((p) => (
                <button
                  key={p.text}
                  type="button"
                  role="menuitem"
                  disabled={p.aus === true}
                  data-gefahr={p.gefahr === true ? "" : undefined}
                  onClick={() => {
                    const ziel = knopf.current;
                    setOffen(null);
                    if (ziel !== null) p.tun(ziel);
                  }}
                >
                  {p.text}
                </button>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
