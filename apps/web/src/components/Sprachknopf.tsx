import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAnsicht } from "@/store/ansicht";

/**
 * Der Sprachumschalter aus den Entwürfen.
 *
 * In jeder der sieben Seiten an derselben Stelle: rechts in der Kopfzeile, direkt vor dem
 * Avatar (`Assets und Werte.dc.html:70-76`). Globus, Kürzel, Überfahren
 * `rgba(255,255,255,.08)`.
 *
 * **Ein Klick kippt, kein Menü.** Es gibt zwei Sprachen; ein Aufklappmenü mit zwei Einträgen
 * wäre ein Klick mehr für dieselbe Entscheidung. Was passiert, steht im Tooltip, damit man
 * es nicht ausprobieren muss.
 */
export function Sprachknopf() {
  const { t } = useTranslation();
  const { sprache, setzeSprache } = useAnsicht();
  const [ueber, setUeber] = useState(false);
  const ziel = sprache === "de" ? "en" : "de";

  return (
    <button
      onClick={() => {
        setzeSprache(ziel);
      }}
      onMouseEnter={() => {
        setUeber(true);
      }}
      onMouseLeave={() => {
        setUeber(false);
      }}
      title={t(ziel === "en" ? "sprache.nachEn" : "sprache.nachDe")}
      // Der Name beginnt mit dem sichtbaren Kürzel: wer per Sprache steuert, sagt, was er sieht.
      aria-label={`${sprache.toUpperCase()}: ${t(ziel === "en" ? "sprache.nachEn" : "sprache.nachDe")}`}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 7,
        padding: "6px 8px",
        borderRadius: 6,
        border: 0,
        background: ueber ? "rgb(27 29 38 / 0.072)" : "transparent",
        cursor: "pointer",
        flex: "none",
        transition: "background 130ms",
      }}
    >
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        width="14"
        height="14"
        fill="none"
        stroke="var(--c-schrift)"
        strokeOpacity="0.75"
        strokeWidth="1.3"
      >
        <circle cx="8" cy="8" r="6.3" />
        <path d="M2 8h12M8 1.7c1.7 1.8 2.6 4 2.6 6.3S9.7 12.5 8 14.3C6.3 12.5 5.4 10.3 5.4 8S6.3 3.5 8 1.7z" />
      </svg>
      <span style={{ fontSize: 12, letterSpacing: ".03em", color: "var(--c-schrift)" }}>
        {sprache.toUpperCase()}
      </span>
    </button>
  );
}
