import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AnkerPopover, ankerVon, Knopf } from "@/bausteine/Bausteine";
import { useAuth } from "@/store/auth";

/**
 * Der Avatar rechts in der Kopfzeile und das Menü daran.
 *
 * **In den Entwürfen hat der Avatar keinen Klick.** Ohne Abmelden bliebe aber jeder
 * angemeldet, bis die Sitzung abläuft, also bekommt er hier eines.
 *
 * Bis zum 12.08.2026 stand er nur im Rahmen eines geöffneten Konnektors; die Konnektorliste
 * hatte stattdessen einen sichtbaren Knopf „Abmelden" neben einem Avatar ohne Funktion. Zwei
 * Kopfzeilen, die sich verschieden bedienen lassen, sind eine zu viel.
 */
export function Profilmenue() {
  const { t } = useTranslation();
  const { benutzer, abmelden } = useAuth();
  const [anker, setAnker] = useState<{ x: number; y: number } | null>(null);
  const [ueber, setUeber] = useState(false);

  return (
    <>
      <button
        onClick={(e) => {
          setAnker(anker === null ? ankerVon(e.currentTarget, 260, 170) : null);
        }}
        onMouseEnter={() => {
          setUeber(true);
        }}
        onMouseLeave={() => {
          setUeber(false);
        }}
        title={benutzer?.name}
        // Der Griff für die Abnahme: der Avatar sitzt je nach Seite in der Kopfzeile oder unten
        // in der Seitenleiste, und seine Initialen gleichen dem Sprachknopf daneben.
        data-profilmenue
        style={{
          display: "grid",
          placeItems: "center",
          width: 30,
          height: 30,
          flex: "none",
          borderRadius: "50%",
          border: `1px solid ${ueber || anker !== null ? "var(--c-schrift-still)" : "rgb(27 29 38 / 0.165)"}`,
          background: ueber || anker !== null ? "rgb(27 29 38 / 0.077)" : "transparent",
          color: "var(--c-schrift)",
          fontSize: 11,
          letterSpacing: ".06em",
          cursor: "pointer",
          transition: "background 130ms, border-color 130ms",
        }}
      >
        {(benutzer?.name ?? "?").slice(0, 2).toUpperCase()}
      </button>

      {anker !== null && (
        <AnkerPopover
          anker={anker}
          breite={260}
          schliessen={() => {
            setAnker(null);
          }}
        >
          <span className="mikro">{t("rahmen.angemeldetAls")}</span>
          <span style={{ fontSize: "var(--t-body)" }}>{benutzer?.name}</span>
          <div style={{ height: 1, background: "rgb(27 29 38 / 0.077)", margin: "6px 0" }} />
          <Knopf
            art="still"
            onClick={() => {
              void abmelden();
            }}
            style={{ color: "var(--c-schrift)", justifyContent: "center" }}
          >
            {t("rahmen.abmelden")}
          </Knopf>
        </AnkerPopover>
      )}
    </>
  );
}
