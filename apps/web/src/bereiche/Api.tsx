import { useMemo, useState } from "react";
import { useOutletContext } from "react-router";
import { Bereichskopf, Glaskarte, Knopf, KopierKnopf } from "@/bausteine/Bausteine";
import type { BereichKontext } from "@/daten/kontext";

/**
 * Die Aufrufkonsole.
 *
 * Sie ersetzt den gestrichenen Prüfstand nicht: sie prüft keine Konformität, sie zeigt
 * Antworten. Was sie kann, kann sie aber ehrlich, denn sie ruft **wirklich** auf, über
 * dieselbe öffentliche Adresse, die auch die DTI benutzt. Der Entwurf täuscht die Antworten
 * mit einem Zeitgeber vor.
 */

interface Endpunkt {
  gruppe: string;
  verb: "GET" | "POST";
  pfad: string;
  beschreibung: string;
  optional?: boolean;
  rumpf?: string;
}

const RUMPF_VALUES = `{
  "propertiesWithLanguage": {
    "languages": ["de", "en"],
    "propertyIds": []
  },
  "propertiesWithoutLanguage": { "propertyIds": [] }
}`;

const RUMPF_DOCUMENTS = `{ "languages": ["de"], "propertyIds": [] }`;

const ENDPUNKTE: Endpunkt[] = [
  {
    gruppe: "Zustand",
    verb: "GET",
    pfad: "/health",
    beschreibung:
      "Prüft, ob der Konnektor läuft und seine Datenhaltung erreichbar ist. Der Inhalt der " +
      "Antwort wird nicht ausgewertet, nur der Statuscode.",
  },
  {
    gruppe: "Zustand",
    verb: "GET",
    pfad: "/versions",
    beschreibung:
      "Gibt die Fassung der Konnektor-Spezifikation und die der Anwendung selbst zurück, " +
      "beide nach Semantic Versioning.",
  },
  {
    gruppe: "Datenmodell",
    verb: "GET",
    pfad: "/model",
    beschreibung:
      "Zählt alle Eigenschaften auf, die im Back Office auf die Zielstruktur abgebildet " +
      "werden können. Jede trägt eine eindeutige, groß- und kleinschreibungsempfindliche ID, " +
      "dazu Name, Beschreibung, Typ, Filter und Semantic IDs.",
  },
  {
    gruppe: "Hierarchie",
    verb: "GET",
    pfad: "/product/hierarchy/levels",
    beschreibung:
      "Beschreibt den Aufbau des Klassifikationssystems: wie viele Ebenen es hat und wie sie " +
      "heißen.",
  },
  {
    gruppe: "Hierarchie",
    verb: "GET",
    pfad: "/product/hierarchies",
    beschreibung:
      "Liefert den vollständigen Baum, in den Produkte eingeordnet sind. Der Vorgänger " +
      "antwortet hier immer mit einer leeren Liste, dieser Konnektor baut den Baum.",
  },
  {
    gruppe: "Hierarchie",
    verb: "GET",
    pfad: "/product/{itemId}/hierarchy",
    beschreibung:
      "Gibt den Pfad zurück, an dem das genannte Asset im Klassifikationssystem hängt. " +
      "404, wenn die itemId nicht bekannt ist.",
  },
  {
    gruppe: "Werte",
    verb: "POST",
    pfad: "/product/{itemId}/values",
    beschreibung:
      "Nimmt eine Auswahl von Eigenschafts-IDs entgegen und liefert deren Werte für das " +
      "genannte Asset. Die Sprachliste ist als Wunschsprache samt Rückfällen zu lesen; leer " +
      "heißt: alle Varianten.",
    rumpf: RUMPF_VALUES,
  },
  {
    gruppe: "Werte",
    verb: "POST",
    pfad: "/product/{itemId}/documents",
    beschreibung:
      "Löst Dokumente ein, die zuvor nur als Ticket geliefert wurden (needsResolve true). " +
      "Der Ticketwert ist hier die propertyId selbst.",
    rumpf: RUMPF_DOCUMENTS,
  },
  {
    gruppe: "Werte",
    verb: "GET",
    pfad: "/product/ids",
    beschreibung:
      "Optional. Gibt alle itemIds zurück, die der Konnektor kennt. In den Einstellungen " +
      "abschaltbar.",
    optional: true,
  },
];

export function Api() {
  const { konnektor, bestand } = useOutletContext<BereichKontext>();
  const [aktiv, setAktiv] = useState(6);
  const [itemId, setItemId] = useState("");
  const [ruempfe, setRuempfe] = useState<Record<number, string>>({});
  const [laeuft, setLaeuft] = useState(false);
  const [ergebnisse, setErgebnisse] = useState<
    Record<number, { status: number; dauer: number; text: string }>
  >({});

  const e = ENDPUNKTE[aktiv] as Endpunkt;
  const erstesItem = bestand?.items[0]?.itemId ?? "";
  const wirklicheItemId = itemId === "" ? erstesItem : itemId;
  const brauchtItem = e.pfad.includes("{itemId}");
  const rumpf = ruempfe[aktiv] ?? e.rumpf ?? "";

  const rumpfOk = useMemo(() => {
    if (e.rumpf === undefined) return true;
    try {
      JSON.parse(rumpf);
      return true;
    } catch {
      return false;
    }
  }, [rumpf, e.rumpf]);

  const pfadFertig = e.pfad.replace("{itemId}", encodeURIComponent(wirklicheItemId || "itemId"));
  /** Was der Nutzer kopiert und in seiner DTI einträgt. */
  const vollAdresse = `${konnektor.basisAdresse}${pfadFertig}`;
  /*
   * Aufgerufen wird über die **eigene Herkunft**, nicht über die öffentliche Adresse.
   *
   * Beides ist derselbe Dienst, aber die öffentliche Adresse kann auf einer anderen Herkunft
   * liegen (eigene Domain, anderer Port), und dann sperrt unsere eigene CSP mit
   * `connect-src 'self'` den Aufruf. Gemessen am 12.08.2026: die Konsole meldete
   * „Failed to fetch", obwohl die API einwandfrei antwortete.
   */
  const eigenerPfad = (() => {
    try {
      return new URL(konnektor.basisAdresse).pathname + pfadFertig;
    } catch {
      return pfadFertig;
    }
  })();
  const bereit = !laeuft && rumpfOk && (!brauchtItem || wirklicheItemId !== "");

  async function aufrufen() {
    setLaeuft(true);
    const start = performance.now();
    try {
      const antwort = await fetch(eigenerPfad, {
        method: e.verb,
        ...(e.rumpf === undefined
          ? {}
          : { headers: { "content-type": "application/json" }, body: rumpf }),
      });
      const text = await antwort.text();
      let huebsch = text;
      try {
        huebsch = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        // Kein JSON, etwa der leere Rumpf von /health. Dann bleibt der Rohtext stehen.
      }
      setErgebnisse((r) => ({
        ...r,
        [aktiv]: {
          status: antwort.status,
          dauer: Math.round(performance.now() - start),
          text: huebsch === "" ? "(leerer Rumpf, so sieht die Spec /health vor)" : huebsch,
        },
      }));
    } catch (ursache) {
      setErgebnisse((r) => ({
        ...r,
        [aktiv]: {
          status: 0,
          dauer: Math.round(performance.now() - start),
          text: ursache instanceof Error ? ursache.message : "Der Aufruf ist gescheitert.",
        },
      }));
    } finally {
      setLaeuft(false);
    }
  }

  const gruppen = [...new Set(ENDPUNKTE.map((x) => x.gruppe))];
  const ergebnis = ergebnisse[aktiv];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, padding: "22px 22px 14px", minHeight: 0, flex: 1 }}>
      <Bereichskopf
        titel="API"
        rechts={
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "6px 8px 6px 11px",
              borderRadius: "var(--radius-knopf)",
              border: "1px solid rgb(255 255 255 / 0.14)",
              background: "rgb(255 255 255 / 0.04)",
              maxWidth: "60%",
            }}
          >
            <span className="mikro">Base URL</span>
            <div aria-hidden style={{ width: 1, height: 13, background: "rgb(255 255 255 / 0.2)" }} />
            <span
              className="font-mono"
              style={{ fontSize: "var(--t-mono)", color: "rgb(255 255 255 / 0.78)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
            >
              {konnektor.basisAdresse}
            </span>
            <KopierKnopf text={konnektor.basisAdresse} titel="Adresse kopieren" />
          </div>
        }
      />

      <div style={{ display: "grid", gridTemplateColumns: "296px minmax(520px,1fr)", gap: 14, flex: 1, minHeight: 0 }}>
        <Glaskarte style={{ overflow: "hidden", display: "flex", flexDirection: "column" }}>
          <div style={{ flex: 1, minHeight: 0, overflow: "auto", padding: "10px 8px" }}>
            {gruppen.map((g) => (
              <div key={g} style={{ paddingBottom: 12 }}>
                <div className="mikro" style={{ padding: "6px 10px 7px" }}>{g}</div>
                {ENDPUNKTE.map((x, i) => (x.gruppe === g ? { x, i } : null))
                  .filter((v): v is { x: Endpunkt; i: number } => v !== null)
                  .map(({ x, i }) => (
                    <button
                      key={x.pfad}
                      onClick={() => {
                        setAktiv(i);
                      }}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 9,
                        padding: "8px 10px",
                        borderRadius: "var(--radius-knopf)",
                        border: 0,
                        width: "100%",
                        textAlign: "left",
                        background: i === aktiv ? "rgb(0 165 135 / 0.16)" : "transparent",
                        boxShadow: i === aktiv ? "inset 2px 0 0 0 var(--c-akzent)" : "none",
                        transition: "background 130ms",
                      }}
                    >
                      <span
                        className="font-mono"
                        style={{ width: 34, fontSize: 9.5, letterSpacing: ".06em", color: x.verb === "POST" ? "var(--c-warn-text)" : "rgb(255 255 255 / 0.5)" }}
                      >
                        {x.verb}
                      </span>
                      <span
                        className="font-mono"
                        style={{ flex: 1, fontSize: 11.5, color: i === aktiv ? "#fff" : "rgb(255 255 255 / 0.74)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
                      >
                        {x.pfad}
                      </span>
                      {x.optional === true && (
                        <span style={{ fontSize: 9, textTransform: "uppercase", letterSpacing: ".1em", opacity: 0.5 }}>
                          opt
                        </span>
                      )}
                    </button>
                  ))}
              </div>
            ))}
          </div>
        </Glaskarte>

        <Glaskarte style={{ display: "flex", flexDirection: "column", overflow: "hidden", minHeight: 0 }}>
          <div style={{ padding: "18px 20px 16px", borderBottom: "1px solid rgb(255 255 255 / 0.1)", display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span
                className="font-mono"
                style={{
                  padding: "4px 8px",
                  borderRadius: 3,
                  fontSize: 10,
                  letterSpacing: ".1em",
                  border: `1px solid ${e.verb === "POST" ? "rgb(247 112 57 / 0.55)" : "rgb(255 255 255 / 0.24)"}`,
                  color: e.verb === "POST" ? "var(--c-warn-text)" : "rgb(255 255 255 / 0.72)",
                }}
              >
                {e.verb}
              </span>
              <span className="font-mono" style={{ fontSize: 15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {e.pfad}
              </span>
            </div>
            <p style={{ fontSize: "var(--t-body)", lineHeight: 1.55, color: "var(--c-schrift-still)", maxWidth: "66ch", textWrap: "pretty", margin: 0 }}>
              {e.beschreibung}
            </p>
          </div>

          <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
            {brauchtItem && (
              <div style={{ padding: "16px 20px", borderBottom: "1px solid rgb(255 255 255 / 0.08)", display: "flex", flexDirection: "column", gap: 8 }}>
                <span className="mikro">ItemID</span>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <input
                    value={itemId}
                    onChange={(ev) => {
                      setItemId(ev.target.value);
                    }}
                    placeholder={erstesItem === "" ? "VNDP77EV202504291" : erstesItem}
                    className="font-mono outline-none"
                    style={{ flex: 1, minWidth: 220, padding: "9px 11px", borderRadius: "var(--radius-knopf)", border: "1px solid var(--glas-rand)", background: "rgb(255 255 255 / 0.05)", color: "#fff", fontSize: 12.5 }}
                  />
                  {/* Die Vorschläge sind im Entwurf vorbereitet, aber nicht gezeichnet. */}
                  {(bestand?.items ?? []).slice(0, 3).map((i) => (
                    <Knopf
                      key={i.itemId}
                      onClick={() => {
                        setItemId(i.itemId);
                      }}
                      style={{ fontSize: 11 }}
                    >
                      {i.itemId}
                    </Knopf>
                  ))}
                </div>
              </div>
            )}

            {e.rumpf !== undefined && (
              <div style={{ padding: "16px 20px", borderBottom: "1px solid rgb(255 255 255 / 0.08)", display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="mikro">Anfragerumpf</span>
                  <Knopf
                    onClick={() => {
                      setRuempfe((r) => ({ ...r, [aktiv]: e.rumpf as string }));
                    }}
                    style={{ fontSize: 11, padding: "4px 9px" }}
                  >
                    Zurücksetzen
                  </Knopf>
                </div>
                <textarea
                  value={rumpf}
                  onChange={(ev) => {
                    setRuempfe((r) => ({ ...r, [aktiv]: ev.target.value }));
                  }}
                  spellCheck={false}
                  className="font-mono outline-none"
                  style={{
                    width: "100%",
                    height: 220,
                    padding: 16,
                    borderRadius: "var(--radius-feld)",
                    background: "rgb(2 10 26 / 0.34)",
                    border: `1px solid ${rumpfOk ? "rgb(255 255 255 / 0.12)" : "rgb(247 112 57 / 0.7)"}`,
                    color: "#fff",
                    fontSize: 13.5,
                    lineHeight: 1.7,
                    resize: "none",
                    boxSizing: "border-box",
                  }}
                />
                <span style={{ fontSize: 11, color: rumpfOk ? "rgb(255 255 255 / 0.45)" : "var(--c-warn)" }}>
                  {rumpfOk ? "JSON ist gültig." : "JSON ist nicht lesbar, der Aufruf bleibt gesperrt."}
                </span>
              </div>
            )}

            <div style={{ padding: "16px 20px", borderBottom: "1px solid rgb(255 255 255 / 0.08)", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <Knopf art="haupt" disabled={!bereit} onClick={() => void aufrufen()}>
                {laeuft ? "läuft" : "Aufrufen"}
              </Knopf>
              <span className="font-mono" style={{ fontSize: 11.5, opacity: 0.64, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", flex: 1 }}>
                {vollAdresse}
              </span>
            </div>

            {ergebnis === undefined ? (
              <div style={{ padding: "22px 20px", fontSize: "var(--t-body)", opacity: 0.5 }}>
                Noch kein Aufruf für diesen Endpunkt.
              </div>
            ) : (
              <div style={{ padding: "16px 20px 22px", display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                  <span
                    aria-hidden
                    style={{ width: 7, height: 7, borderRadius: "50%", background: ergebnis.status > 0 && ergebnis.status < 300 ? "var(--c-akzent)" : "var(--c-warn)" }}
                  />
                  <span
                    className="font-mono"
                    style={{ fontSize: "var(--t-body)", color: ergebnis.status > 0 && ergebnis.status < 300 ? "var(--c-akzent-hell)" : "var(--c-warn)" }}
                  >
                    {ergebnis.status === 0 ? "kein Kontakt" : `${String(ergebnis.status)} ${ergebnis.status < 300 ? "OK" : "Fehler"}`}
                  </span>
                  <div aria-hidden style={{ width: 1, height: 14, background: "rgb(255 255 255 / 0.16)" }} />
                  <span className="font-mono" style={{ fontSize: 11.5, opacity: 0.64 }}>{ergebnis.dauer} ms</span>
                  <span className="font-mono" style={{ fontSize: 11.5, opacity: 0.64 }}>
                    {(ergebnis.text.length / 1024).toFixed(1).replace(".", ",")} kB
                  </span>
                  <div style={{ flex: 1 }} />
                  <KopierKnopf text={ergebnis.text} titel="Antwort kopieren" />
                </div>
                <pre
                  className="font-mono"
                  style={{ padding: 14, borderRadius: "var(--radius-feld)", background: "rgb(2 10 26 / 0.34)", border: "1px solid rgb(255 255 255 / 0.1)", fontSize: "var(--t-mono)", lineHeight: 1.65, overflow: "auto", margin: 0 }}
                >
                  {ergebnis.text}
                </pre>
              </div>
            )}
          </div>
        </Glaskarte>
      </div>
    </div>
  );
}
