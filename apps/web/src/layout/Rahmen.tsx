import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, useNavigate, useParams } from "react-router";
import { api, ApiError } from "@/api/client";
import { AnkerPopover, ankerVon, Knopf } from "@/bausteine/Bausteine";
import { Fussleiste } from "@/components/Fussleiste";
import { Marke } from "@/components/Marke";
import { useAuth } from "@/store/auth";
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
  { pfad: "assets", text: "Assets und Werte" },
  { pfad: "datenmodell", text: "Datenmodell" },
  { pfad: "dokumente", text: "Dokumente" },
  { pfad: "api", text: "API" },
  { pfad: "monitoring", text: "Monitoring" },
  { pfad: "einstellungen", text: "Einstellungen" },
] as const;

export function Rahmen({ children }: { children: ReactNode }) {
  const { konnektorId } = useParams();
  const navigate = useNavigate();
  const { benutzer, arbeitsbereich, abmelden } = useAuth();

  const [liste, setListe] = useState<Konnektor[]>([]);
  const [wechselAnker, setWechselAnker] = useState<{ x: number; y: number } | null>(null);
  const [profilAnker, setProfilAnker] = useState<{ x: number; y: number } | null>(null);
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
      setNeuFehler(ursache instanceof ApiError ? ursache.text : "Anlegen ist gescheitert.");
    }
  }

  return (
    <div
      style={{
        position: "relative",
        zIndex: 3,
        height: "100vh",
        display: "grid",
        gridTemplateRows: "auto 1fr",
        gridTemplateColumns: "var(--b-sidebar) 1fr",
        paddingBottom: "var(--h-fussleiste)",
        boxSizing: "border-box",
      }}
    >
      <header
        data-glas
        style={{
          gridColumn: "1 / -1",
          display: "flex",
          alignItems: "center",
          gap: 20,
          padding: "0 20px 0 24px",
          height: "var(--h-kopfzeile)",
          borderRadius: 0,
          borderWidth: "0 0 1px 0",
        }}
      >
        <Marke />
        <div aria-hidden style={{ width: 1, height: 30, background: "rgb(255 255 255 / 0.16)" }} />

        {/* Der Konnektor-Umschalter. In den Entwürfen die einzige Stelle, an der gewechselt wird. */}
        <button
          onClick={(e) => {
            setWechselAnker(wechselAnker === null ? ankerVon(e.currentTarget, 320) : null);
          }}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "5px 9px",
            margin: "0 -9px",
            borderRadius: "var(--radius-knopf)",
            border: 0,
            background: wechselAnker === null ? "transparent" : "rgb(255 255 255 / 0.1)",
            transition: "background 130ms",
          }}
        >
          <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2 }}>
            <span className="mikro">Konnektor</span>
            <span style={{ fontSize: "var(--t-body)", color: "#fff" }}>
              {aktiv?.name ?? "keiner gewählt"}
            </span>
          </span>
          <svg width="10" height="6" viewBox="0 0 10 6" fill="none" stroke="#fff" strokeOpacity=".6" strokeWidth="1.4">
            <path d="M1 1l4 4 4-4" />
          </svg>
        </button>

        <div style={{ flex: 1 }} />

        <button
          onClick={(e) => {
            setProfilAnker(profilAnker === null ? ankerVon(e.currentTarget, 260) : null);
          }}
          title={benutzer?.name}
          style={{
            display: "grid",
            placeItems: "center",
            width: 30,
            height: 30,
            borderRadius: "50%",
            border: "1px solid rgb(255 255 255 / 0.3)",
            background: "transparent",
            color: "#fff",
            fontSize: 11,
            letterSpacing: ".06em",
          }}
        >
          {(benutzer?.name ?? "?").slice(0, 2).toUpperCase()}
        </button>
      </header>

      <aside
        data-glas
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 2,
          padding: "18px 10px",
          borderRadius: 0,
          borderWidth: "0 1px 0 0",
          overflow: "auto",
        }}
      >
        {BEREICHE.map((b) => (
          <NavLink
            key={b.pfad}
            to={konnektorId === undefined ? "#" : `/k/${konnektorId}/${b.pfad}`}
            style={({ isActive }) => ({
              fontSize: "var(--t-body)",
              letterSpacing: ".02em",
              padding: "9px 12px",
              borderRadius: "var(--radius-knopf)",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
              transition: "color 140ms",
              color: isActive ? "#fff" : "var(--c-schrift-still)",
              boxShadow: isActive
                ? "inset 2px 0 0 0 var(--c-akzent), inset 0 0 0 999px rgb(0 165 135 / 0.14)"
                : "none",
            })}
          >
            {b.text}
          </NavLink>
        ))}
      </aside>

      <main style={{ minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column" }}>
        {children}
      </main>

      <Fussleiste
        rechts={
          aktiv === undefined ? null : (
            <span className="mikro">Fassung {__APP_VERSION__}</span>
          )
        }
      />

      {wechselAnker !== null && (
        <AnkerPopover
          anker={wechselAnker}
          breite={320}
          schliessen={() => {
            setWechselAnker(null);
          }}
        >
          <span className="mikro" style={{ padding: "4px 10px 8px" }}>
            Konnektor wechseln
          </span>
          {liste.length === 0 && (
            <span style={{ fontSize: "var(--t-ui)", color: "var(--c-schrift-stiller)", padding: "0 10px 8px" }}>
              Noch keiner angelegt.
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
                  background: k.id === konnektorId ? "var(--c-akzent)" : "rgb(255 255 255 / 0.3)",
                }}
              />
              <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                <span
                  style={{
                    fontSize: "var(--t-body)",
                    color: k.id === konnektorId ? "#fff" : "rgb(255 255 255 / 0.72)",
                  }}
                >
                  {k.name}
                </span>
                <span className="font-mono" style={{ fontSize: 10, opacity: 0.64 }}>
                  {k.status === "entwurf" ? "Entwurf" : "aktiv"}
                </span>
              </span>
            </button>
          ))}
          <div style={{ height: 1, background: "rgb(255 255 255 / 0.14)", margin: "8px 6px" }} />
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
            + Konnektor anlegen
          </button>
        </AnkerPopover>
      )}

      {profilAnker !== null && (
        <AnkerPopover
          anker={profilAnker}
          breite={260}
          schliessen={() => {
            setProfilAnker(null);
          }}
        >
          {/*
            Das Profilmenü ist in den Entwürfen nicht vorhanden, der Avatar hat dort keinen
            Klick. Ohne Abmelden bleibt aber jeder angemeldet, bis die Sitzung abläuft.
          */}
          <span className="mikro">Angemeldet als</span>
          <span style={{ fontSize: "var(--t-body)" }}>{benutzer?.name}</span>
          {arbeitsbereich !== null && (
            <span className="mikro" style={{ marginTop: 4 }}>
              Arbeitsbereich: {arbeitsbereich.name}
            </span>
          )}
          <div style={{ height: 1, background: "rgb(255 255 255 / 0.14)", margin: "6px 0" }} />
          <Knopf
            art="still"
            onClick={() => {
              void abmelden();
            }}
            style={{ color: "#fff", justifyContent: "center" }}
          >
            Abmelden
          </Knopf>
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
  const feld = useRef<HTMLInputElement>(null);
  useEffect(() => {
    feld.current?.focus();
  }, []);

  const verboten = [...new Set([...name].filter((z) => !/[A-Za-z0-9_-]/.test(z)))];
  const istBelegt = belegt.includes(name);
  const gueltig = name !== "" && NAME_ERLAUBT.test(name) && !istBelegt;

  const hinweis =
    name === ""
      ? { text: "Erlaubt sind Buchstaben, Zahlen, Unterstrich und Minus.", farbe: "rgb(255 255 255 / 0.5)" }
      : verboten.length > 0
        ? { text: `Nicht erlaubt: ${verboten.join(" ")}`, farbe: "var(--c-warn)" }
        : istBelegt
          ? { text: "Dieser Name ist schon belegt.", farbe: "var(--c-warn)" }
          : { text: "Name ist frei.", farbe: "var(--c-akzent-hell)" };

  return (
    <div
      onClick={abbrechen}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9,
        background: "rgb(2 10 26 / 0.45)",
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
          border: "1px solid rgb(255 255 255 / 0.22)",
          background: "var(--c-dialog)",
          boxShadow: "0 28px 70px rgb(2 10 26 / 0.6)",
          padding: 22,
          display: "flex",
          flexDirection: "column",
          gap: 18,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span className="mikro">Neuer Konnektor</span>
          <span
            className="font-mark"
            style={{ fontSize: 22, letterSpacing: "-.014em", lineHeight: 1.15, fontWeight: 500 }}
          >
            Konnektor anlegen
          </span>
        </div>

        <label style={{ display: "flex", flexDirection: "column", gap: 7 }}>
          <span className="mikro">Name</span>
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
            placeholder="vn-produktdaten-02"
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
              background: "rgb(255 255 255 / 0.05)",
              color: "#fff",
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
          <Knopf art="still" onClick={abbrechen} style={{ color: "#fff" }}>
            Abbrechen
          </Knopf>
          <Knopf
            art="haupt"
            disabled={!gueltig}
            onClick={() => {
              if (gueltig) void anlegen(name);
            }}
          >
            Anlegen
          </Knopf>
        </div>
      </div>
    </div>
  );
}
