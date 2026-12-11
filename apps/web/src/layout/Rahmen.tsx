import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NavLink, useNavigate, useParams } from "react-router";
import { api, ApiError } from "@/api/client";
import { AnkerPopover, ankerVon, Knopf } from "@/bausteine/Bausteine";
import { Profilmenue } from "@/components/Profilmenue";
import { Sprachknopf } from "@/components/Sprachknopf";
import { Marke } from "@/components/Marke";
import type { Konnektor } from "@/daten/typen";

/**
 * Der Rahmen um alle sechs Bereiche: Kopfzeile, Sidebar, Fußleiste.
 *
 * In den Entwürfen steht er in jeder der sechs Dateien als Kopie, samt Konstanten. Das ist
 * ein Artefakt des Entwurfswerkzeugs und keine Vorgabe; hier ist es ein Layout.
 *
 * Maße aus `Design-System.md`: Kopfzeile 62 px, Sidebar 208 px, Fußleiste 28 px.
 */

const BEREICHE = [
  { pfad: "assets", schluessel: "bereich.assets" },
  { pfad: "datenmodell", schluessel: "bereich.datenmodell" },
  { pfad: "dokumente", schluessel: "bereich.dokumente" },
  { pfad: "api", schluessel: "bereich.api" },
  { pfad: "monitoring", schluessel: "bereich.monitoring" },
  { pfad: "einstellungen", schluessel: "bereich.einstellungen" },
] as const;

export function Rahmen({ children, laeuft = false }: { children: ReactNode; laeuft?: boolean }) {
  const { t } = useTranslation();
  const { konnektorId } = useParams();
  const navigate = useNavigate();

  const [liste, setListe] = useState<Konnektor[]>([]);
  const [wechselAnker, setWechselAnker] = useState<{ x: number; y: number } | null>(null);
  const [neu, setNeu] = useState<string | null>(null);
  const [neuFehler, setNeuFehler] = useState<string | null>(null);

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

  async function anlegen(name: string) {
    setNeuFehler(null);
    try {
      const k = await api<Konnektor>("/api/konnektoren", { method: "POST", body: { name } });
      setNeu(null);
      void navigate(`/k/${k.id}/assets`);
    } catch (ursache) {
      setNeuFehler(ursache instanceof ApiError ? ursache.text : t("fehler.anlegen"));
    }
  }

  return (
    <div
      style={{
        height: "100vh",
        display: "grid",
        gridTemplateColumns: "var(--b-sidebar) minmax(0, 1fr)",
        boxSizing: "border-box",
      }}
    >
      {/*
        Ein schmaler Balken am oberen Rand, solange etwas laeuft. Bis 11.12.2026 stand dafuer
        eine feste Fussleiste mit Uhrzeit; sie hat Hoehe gekostet und nichts gesagt, was
        jemand sucht.
      */}
      {laeuft && (
        <div
          aria-hidden
          style={{ position: "fixed", top: 0, left: 0, right: 0, height: 2, zIndex: 20, overflow: "hidden", background: "var(--c-akzent-flaeche)" }}
        >
          <div style={{ width: "34%", height: "100%", background: "var(--c-akzent)", animation: "axon-balken 1100ms ease-in-out infinite" }} />
        </div>
      )}

      <aside
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 20,
          padding: "20px 16px 16px",
          background: "#fff",
          borderRight: "1px solid var(--glas-rand)",
          overflow: "auto",
          minHeight: 0,
        }}
      >
        <NavLink to="/konnektoren" aria-label={t("liste.titel")} style={{ display: "block", padding: "2px 4px" }}>
          <Marke />
        </NavLink>

        {/* Der Konnektor-Umschalter: zeigt, wo man ist, und wechselt. */}
        <button
          onClick={(e) => {
            setWechselAnker(wechselAnker === null ? ankerVon(e.currentTarget, 320) : null);
          }}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            width: "100%",
            padding: "9px 12px",
            border: "1px solid var(--glas-rand)",
            background: wechselAnker === null ? "var(--c-grund)" : "var(--c-akzent-flaeche)",
            fontFamily: "inherit",
            textAlign: "left",
            cursor: "pointer",
            transition: "background var(--dauer) var(--kurve)",
          }}
        >
          <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
            <span className="mikro" style={{ fontWeight: 600 }}>{t("rahmen.konnektor")}</span>
            <span
              style={{
                fontSize: "var(--t-body)",
                fontWeight: 600,
                color: "var(--c-schrift)",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {aktiv?.name ?? t("rahmen.keinerGewaehlt")}
            </span>
          </span>
          <svg width="10" height="6" viewBox="0 0 10 6" fill="none" stroke="var(--c-schrift)" strokeWidth="1.5" style={{ flex: "none" }}>
            <path d="M1 1l4 4 4-4" />
          </svg>
        </button>

        <nav style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {BEREICHE.map((b) => (
            <NavLink
              key={b.pfad}
              to={konnektorId === undefined ? "#" : `/k/${konnektorId}/${b.pfad}`}
              style={({ isActive }) => ({
                fontSize: "var(--t-body)",
                padding: "9px 12px",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                textDecoration: "none",
                transition: "background var(--dauer) var(--kurve)",
                color: "var(--c-schrift)",
                fontWeight: isActive ? 700 : 500,
                background: isActive ? "var(--c-akzent-flaeche)" : "transparent",
                boxShadow: isActive ? "inset 2px 0 0 0 var(--c-akzent)" : "none",
              })}
            >
              {t(b.schluessel)}
            </NavLink>
          ))}
        </nav>

        <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 10 }}>
          {/*
            Der Weg zurueck zur Uebersicht. Er gehoert nicht zu den sechs Bereichen: die zeigen
            **diesen** Konnektor, dieser Eintrag verlaesst ihn.
          */}
          <NavLink
            to="/konnektoren"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "8px 12px",
              fontSize: "var(--t-ui)",
              color: "var(--c-schrift-still)",
              textDecoration: "none",
            }}
          >
            <svg aria-hidden viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ flex: "none" }}>
              <path d="M7.2 2.4 3.6 6l3.6 3.6" />
            </svg>
            {t("liste.titel")}
          </NavLink>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, paddingTop: 10, borderTop: "1px solid var(--glas-rand)" }}>
            <Profilmenue />
            <Sprachknopf />
          </div>
        </div>
      </aside>

      <main style={{ minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column", padding: "24px 32px 20px", gap: 16, overflow: "hidden" }}>
        {children}
      </main>

      {wechselAnker !== null && (
        <AnkerPopover
          anker={wechselAnker}
          breite={320}
          schliessen={() => {
            setWechselAnker(null);
          }}
        >
          <span className="mikro" style={{ padding: "4px 10px 8px" }}>
            {t("rahmen.wechseln")}
          </span>
          {liste.length === 0 && (
            <span style={{ fontSize: "var(--t-ui)", color: "var(--c-schrift-stiller)", padding: "0 10px 8px" }}>
              {t("rahmen.keinerAngelegt")}
            </span>
          )}
          {liste.map((k) => (
            <button
              key={k.id}
              onClick={() => {
                setWechselAnker(null);
                void navigate(`/k/${k.id}/assets`);
              }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "9px 10px",
                borderRadius: "var(--radius-knopf)",
                border: 0,
                textAlign: "left",
                background: k.id === konnektorId ? "rgb(0 165 135 / 0.16)" : "transparent",
              }}
            >
              <span
                aria-hidden
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: "50%",
                  background: k.id === konnektorId ? "var(--c-akzent)" : "rgb(27 29 38 / 0.165)",
                }}
              />
              <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                <span
                  style={{
                    fontSize: "var(--t-body)",
                    color: k.id === konnektorId ? "var(--c-schrift)" : "var(--c-schrift-still)",
                  }}
                >
                  {k.name}
                </span>
                <span className="font-mono" style={{ fontSize: 10, opacity: 0.64 }}>
                  {t(k.status === "entwurf" ? "rahmen.entwurf" : "rahmen.aktiv")}
                </span>
              </span>
            </button>
          ))}
          <div style={{ height: 1, background: "rgb(27 29 38 / 0.077)", margin: "8px 6px" }} />
          <button
            onClick={() => {
              setWechselAnker(null);
              setNeu("");
            }}
            style={{
              padding: "9px 10px",
              borderRadius: "var(--radius-knopf)",
              border: 0,
              background: "transparent",
              color: "var(--c-akzent-hell)",
              textAlign: "left",
              fontSize: "var(--t-body)",
            }}
          >
            {t("rahmen.neuerKonnektor")}
          </button>
        </AnkerPopover>
      )}

      {neu !== null && (
        <NeuDialog
          name={neu}
          setzen={setNeu}
          fehler={neuFehler}
          belegt={liste.map((k) => k.name)}
          anlegen={anlegen}
          abbrechen={() => {
            setNeu(null);
            setNeuFehler(null);
          }}
        />
      )}
    </div>
  );
}

const NAME_ERLAUBT = /^[A-Za-z0-9_-]+$/;

function NeuDialog({
  name,
  setzen,
  fehler,
  belegt,
  anlegen,
  abbrechen,
}: {
  name: string;
  setzen: (n: string) => void;
  fehler: string | null;
  belegt: string[];
  anlegen: (n: string) => Promise<void>;
  abbrechen: () => void;
}) {
  const { t } = useTranslation();
  const feld = useRef<HTMLInputElement>(null);
  useEffect(() => {
    feld.current?.focus();
  }, []);

  const verboten = [...new Set([...name].filter((z) => !/[A-Za-z0-9_-]/.test(z)))];
  const istBelegt = belegt.includes(name);
  const gueltig = name !== "" && NAME_ERLAUBT.test(name) && !istBelegt;

  const hinweis =
    name === ""
      ? { text: t("neu.regel"), farbe: "var(--c-schrift-stiller)" }
      : verboten.length > 0
        ? { text: t("neu.verboten", { zeichen: verboten.join(" ") }), farbe: "var(--c-warn)" }
        : istBelegt
          ? { text: t("neu.belegt"), farbe: "var(--c-warn)" }
          : { text: t("neu.frei"), farbe: "var(--c-akzent-hell)" };

  return (
    <div
      onClick={abbrechen}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9,
        background: "rgb(27 29 38 / 0.32)",
        display: "grid",
        placeItems: "center",
        padding: 24,
      }}
    >
      <div
        onClick={(e) => {
          e.stopPropagation();
        }}
        style={{
          width: 400,
          maxWidth: "100%",
          borderRadius: "var(--radius-karte)",
          border: "1px solid rgb(27 29 38 / 0.121)",
          background: "var(--c-dialog)",
          boxShadow: "0 28px 70px rgb(27 29 38 / 0.14)",
          padding: 22,
          display: "flex",
          flexDirection: "column",
          gap: 18,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="mikro">{t("neu.mikro")}</span>
          <span
            className="font-mark"
            style={{ fontSize: 22, letterSpacing: "-.014em", lineHeight: 1.15, fontWeight: 500 }}
          >
            {t("neu.titel")}
          </span>
        </div>

        <label style={{ display: "flex", flexDirection: "column", gap: 7 }}>
          <span className="mikro">{t("neu.name")}</span>
          <input
            ref={feld}
            value={name}
            onChange={(e) => {
              setzen(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && gueltig) void anlegen(name);
              if (e.key === "Escape") abbrechen();
            }}
            placeholder={t("neu.platzhalter")}
            className="font-mono outline-none"
            style={{
              padding: "10px 12px",
              borderRadius: "var(--radius-knopf)",
              border: `1px solid ${
                name === ""
                  ? "var(--glas-rand)"
                  : gueltig
                    ? "rgb(0 165 135 / 0.6)"
                    : "rgb(247 112 57 / 0.7)"
              }`,
              background: "rgb(27 29 38 / 0.045)",
              color: "var(--c-schrift)",
              fontSize: "var(--t-body)",
              letterSpacing: ".02em",
            }}
          />
          <span style={{ fontSize: 11, lineHeight: 1.4, color: hinweis.farbe }}>{hinweis.text}</span>
        </label>

        {fehler !== null && (
          <span role="alert" style={{ color: "var(--c-fehler-text)", fontSize: "var(--t-ui)" }}>
            {fehler}
          </span>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Knopf art="still" onClick={abbrechen} style={{ color: "var(--c-schrift)" }}>
            {t("allgemein.abbrechen")}
          </Knopf>
          <Knopf
            art="haupt"
            disabled={!gueltig}
            onClick={() => {
              if (gueltig) void anlegen(name);
            }}
          >
            {t("allgemein.anlegen")}
          </Knopf>
        </div>
      </div>
    </div>
  );
}
