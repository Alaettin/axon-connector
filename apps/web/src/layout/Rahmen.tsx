import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NavLink, useLocation, useNavigate, useParams } from "react-router";
import { api } from "@/api/client";
import { AnkerPopover, ankerVon, Suchfeld } from "@/bausteine/Bausteine";
import { Kopfzeile } from "@/components/Kopfzeile";
import type { Konnektor } from "@/daten/typen";
import { useSeitentitel } from "@/lib/seitentitel";

/**
 * Der Rahmen um die sechs Bereiche eines Konnektors: Kopfzeile mit Umschalter, darunter die
 * Reiter, darunter der Bereich.
 *
 * **Navigation oben, nicht links** (11.12.2026, nach dem Muster der HMI-App). Die Seitenleiste
 * kostete den beiden großen Tabellen 240 px. Verworfen: Seitenleiste einklappbar; ein Knopf
 * mehr, und eingeklappt sah man nicht mehr, wo man ist.
 */

const BEREICHE = [
  { pfad: "assets", schluessel: "bereich.assets", breit: true },
  { pfad: "datenmodell", schluessel: "bereich.datenmodell", breit: true },
  { pfad: "dokumente", schluessel: "bereich.dokumente", breite: 1280 },
  { pfad: "api", schluessel: "bereich.api", breite: 1040 },
  { pfad: "monitoring", schluessel: "bereich.monitoring", breite: 1040 },
  { pfad: "einstellungen", schluessel: "bereich.einstellungen", breite: 880 },
] as const;

/** Ab so vielen Konnektoren bekommt der Umschalter ein Suchfeld. */
const SUCHE_AB = 8;

export function Rahmen({
  children,
  laeuft = false,
  name,
}: {
  children: ReactNode;
  laeuft?: boolean;
  /** Der Name des geöffneten Konnektors, frisch aus dem Bereich; schlägt die Liste nach einem Umbenennen. */
  name?: string;
}) {
  const { t, i18n } = useTranslation();
  const { konnektorId } = useParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const [liste, setListe] = useState<Konnektor[]>([]);
  const [wechselAnker, setWechselAnker] = useState<{ x: number; y: number } | null>(null);
  const [suche, setSuche] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const antwort = await api<{ konnektoren: Konnektor[] }>("/api/konnektoren");
        setListe(antwort.konnektoren);
      } catch {
        setListe([]);
      }
    })();
  }, [konnektorId]);

  const aktiv = liste.find((k) => k.id === konnektorId);
  const anzeigename = name !== undefined && name !== "" ? name : aktiv?.anzeigename;
  const bereich = BEREICHE.find((b) => pathname.split("/")[3] === b.pfad);
  const maxBreite = bereich === undefined || "breit" in bereich ? undefined : bereich.breite;
  useSeitentitel(bereich === undefined ? undefined : t(bereich.schluessel), anzeigename);
  const s = suche.trim().toLowerCase();
  const gefiltert = s === "" ? liste : liste.filter((k) => k.anzeigename.toLowerCase().includes(s));

  return (
    <div style={{ height: "100vh", display: "flex", flexDirection: "column" }}>
      {/* Ein schmaler Balken am oberen Rand, solange etwas läuft. */}
      {laeuft && (
        <div
          aria-hidden
          style={{ position: "fixed", top: 0, left: 0, right: 0, height: 2, zIndex: 20, overflow: "hidden", background: "var(--c-akzent-flaeche)" }}
        >
          <div style={{ width: "34%", height: "100%", background: "var(--c-akzent)", animation: "axon-balken 1100ms ease-in-out infinite" }} />
        </div>
      )}

      <header style={{ flex: "none", background: "#fff" }}>
        <Kopfzeile
          mitte={
            <>
              <span aria-hidden className="kopfzeile-trenner" />
              {/* Der Konnektor-Umschalter: zeigt, wo man ist, und wechselt. */}
              <button
                type="button"
                className="umschalter"
                aria-expanded={wechselAnker !== null}
                onClick={(e) => {
                  setSuche("");
                  setWechselAnker(wechselAnker === null ? ankerVon(e.currentTarget, 320) : null);
                }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                  {anzeigename ?? t("rahmen.keinerGewaehlt")}
                </span>
                <svg width="10" height="6" viewBox="0 0 10 6" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ flex: "none" }}>
                  <path d="M1 1l4 4 4-4" />
                </svg>
              </button>
            </>
          }
        />
        <nav aria-label={t("rahmen.bereiche")} className="reiterzeile">
          {BEREICHE.map((b) => (
            <NavLink
              key={b.pfad}
              to={konnektorId === undefined ? "#" : `/k/${konnektorId}/${b.pfad}`}
              className="reiter"
            >
              {t(b.schluessel)}
            </NavLink>
          ))}
        </nav>
      </header>

      <main style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", padding: "24px 24px 20px", overflow: "hidden" }}>
        <div
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
            gap: 16,
            maxWidth: maxBreite,
          }}
        >
          {children}
        </div>
      </main>

      {wechselAnker !== null && (
        <AnkerPopover
          anker={wechselAnker}
          breite={320}
          schliessen={() => {
            setWechselAnker(null);
          }}
        >
          <span className="mikro" style={{ padding: "2px 4px 2px" }}>
            {t("rahmen.wechseln")}
          </span>
          {liste.length >= SUCHE_AB && (
            <Suchfeld wert={suche} setzen={setSuche} platzhalter={t("rahmen.suchen")} breite={{ width: "100%" }} />
          )}
          <div style={{ display: "flex", flexDirection: "column", maxHeight: 360, overflow: "auto", margin: "0 -6px" }}>
            {gefiltert.map((k) => (
              <button
                key={k.id}
                type="button"
                className="umschalter-eintrag"
                data-aktiv={k.id === konnektorId ? "" : undefined}
                onClick={() => {
                  setWechselAnker(null);
                  void navigate(`/k/${k.id}/${bereich?.pfad ?? "assets"}`);
                }}
              >
                <span className="umschalter-name">{k.id === konnektorId && anzeigename !== undefined ? anzeigename : k.anzeigename}</span>
                <span className="umschalter-zahl">
                  {t("rahmen.assets", { count: k.assets ?? 0, anzahl: (k.assets ?? 0).toLocaleString(i18n.language) })}
                </span>
              </button>
            ))}
            {gefiltert.length === 0 && (
              <span style={{ fontSize: "var(--t-ui)", color: "var(--c-schrift-stiller)", padding: "6px 10px" }}>
                {liste.length === 0 ? t("rahmen.keinerAngelegt") : t("rahmen.keinTreffer")}
              </span>
            )}
          </div>
          <div style={{ height: 1, background: "var(--glas-rand)", margin: "2px -16px 0" }} />
          <NavLink to="/konnektoren" className="umschalter-alle">
            {t("rahmen.alleKonnektoren")}
          </NavLink>
        </AnkerPopover>
      )}
    </div>
  );
}
