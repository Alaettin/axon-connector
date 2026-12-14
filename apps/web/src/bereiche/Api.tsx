import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useOutletContext } from "react-router";
import { Bereichskopf, Glaskarte, Hinweiszeichen, Knopf, KopierKnopf } from "@/bausteine/Bausteine";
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
  /** Schlüssel der Gruppe im Wörterbuch, nicht ihr Text. */
  gruppe: string;
  verb: "GET" | "POST";
  pfad: string;
  /** Schlüssel der Beschreibung im Wörterbuch. */
  schluessel: string;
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
  { gruppe: "zustand", verb: "GET", pfad: "/health", schluessel: "health" },
  { gruppe: "zustand", verb: "GET", pfad: "/versions", schluessel: "versions" },
  { gruppe: "datenmodell", verb: "GET", pfad: "/model", schluessel: "model" },
  {
    gruppe: "hierarchie",
    verb: "GET",
    pfad: "/product/hierarchy/levels",
    schluessel: "levels",
  },
  { gruppe: "hierarchie", verb: "GET", pfad: "/product/hierarchies", schluessel: "hierarchies" },
  {
    gruppe: "hierarchie",
    verb: "GET",
    pfad: "/product/{itemId}/hierarchy",
    schluessel: "hierarchy",
  },
  {
    gruppe: "werte",
    verb: "POST",
    pfad: "/product/{itemId}/values",
    schluessel: "values",
    rumpf: RUMPF_VALUES,
  },
  {
    gruppe: "werte",
    verb: "POST",
    pfad: "/product/{itemId}/documents",
    schluessel: "documents",
    rumpf: RUMPF_DOCUMENTS,
  },
  { gruppe: "werte", verb: "GET", pfad: "/product/ids", schluessel: "ids" },
];

export function Api() {
  const { t, i18n } = useTranslation();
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
          text: huebsch === "" ? t("api.leererRumpf") : huebsch,
        },
      }));
    } catch (ursache) {
      setErgebnisse((r) => ({
        ...r,
        [aktiv]: {
          status: 0,
          dauer: Math.round(performance.now() - start),
          text: ursache instanceof Error ? ursache.message : t("api.gescheitert"),
        },
      }));
    } finally {
      setLaeuft(false);
    }
  }

  const gruppen = [...new Set(ENDPUNKTE.map((x) => x.gruppe))];
  const ergebnis = ergebnisse[aktiv];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, minHeight: 0, flex: 1 }}>
      <Bereichskopf
        titel={t("api.titel")}
        nebenTitel={
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "6px 8px 6px 11px",
              borderRadius: "var(--radius-knopf)",
              border: "1px solid rgb(27 29 38 / 0.077)",
              background: "rgb(27 29 38 / 0.036)",
              minWidth: 0,
            }}
          >
            <span className="mikro" style={{ flex: "none" }}>{t("api.basisAdresse")}</span>
            <div aria-hidden style={{ width: 1, height: 13, background: "rgb(27 29 38 / 0.11)", flex: "none" }} />
            {/*
              Vollständig, ohne Beschneiden. Diese Adresse ist das, was beim Kunden eingetragen
              wird; eine halbe Adresse mit drei Punkten ist an dieser Stelle wertlos.
            */}
            <span
              className="font-mono"
              style={{ fontSize: "var(--t-mono)", color: "var(--c-schrift-still)", wordBreak: "break-all" }}
            >
              {konnektor.basisAdresse}
            </span>
            <KopierKnopf text={konnektor.basisAdresse} titel={t("api.adresseKopieren")} />
          </div>
        }
      />

      <div style={{ display: "grid", gridTemplateColumns: "296px minmax(520px,1fr)", gap: 14, flex: 1, minHeight: 0 }}>
        <Glaskarte style={{ overflow: "hidden", display: "flex", flexDirection: "column" }}>
          <div style={{ flex: 1, minHeight: 0, overflow: "auto", padding: "10px 8px" }}>
            {gruppen.map((g) => (
              <div key={g} style={{ paddingBottom: 12 }}>
                <div className="mikro" style={{ padding: "6px 10px 7px" }}>{t(`api.gruppe.${g}`)}</div>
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
                        background: i === aktiv ? "var(--c-akzent-flaeche)" : "transparent",
                        boxShadow: i === aktiv ? "inset 2px 0 0 0 var(--c-akzent)" : "none",
                        transition: "background 130ms",
                      }}
                    >
                      <span
                        className="font-mono"
                        style={{ width: 34, fontSize: 9.5, letterSpacing: ".06em", color: x.verb === "POST" ? "var(--c-warn-text)" : "var(--c-schrift-stiller)" }}
                      >
                        {x.verb}
                      </span>
                      <span
                        className="font-mono"
                        style={{ flex: 1, fontSize: 11.5, color: i === aktiv ? "var(--c-schrift)" : "var(--c-schrift-still)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
                      >
                        {x.pfad}
                      </span>
                    </button>
                  ))}
              </div>
            ))}
          </div>
        </Glaskarte>

        <Glaskarte style={{ display: "flex", flexDirection: "column", overflow: "hidden", minHeight: 0 }}>
          <div style={{ padding: "18px 20px 16px", borderBottom: "1px solid rgb(27 29 38 / 0.055)", display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span
                className="font-mono"
                style={{
                  padding: "4px 8px",
                  borderRadius: 3,
                  fontSize: 10,
                  letterSpacing: ".1em",
                  border: `1px solid ${e.verb === "POST" ? "rgb(247 112 57 / 0.55)" : "rgb(27 29 38 / 0.132)"}`,
                  color: e.verb === "POST" ? "var(--c-warn-text)" : "var(--c-schrift-still)",
                }}
              >
                {e.verb}
              </span>
              <span className="font-mono" style={{ fontSize: 15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {e.pfad}
              </span>
            </div>
            <p style={{ fontSize: "var(--t-body)", lineHeight: 1.55, color: "var(--c-schrift-still)", maxWidth: "66ch", textWrap: "pretty", margin: 0 }}>
              {t(`api.endpunkt.${e.schluessel}`)}
              {i18n.exists(`api.endpunktHinweis.${e.schluessel}`) && (
                <span style={{ display: "inline-flex", verticalAlign: "middle", marginLeft: 6 }}>
                  <Hinweiszeichen text={t(`api.endpunktHinweis.${e.schluessel}`)} />
                </span>
              )}
            </p>
          </div>

          <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
            {brauchtItem && (
              <div style={{ padding: "16px 20px", borderBottom: "1px solid rgb(27 29 38 / 0.072)", display: "flex", flexDirection: "column", gap: 8 }}>
                <span className="mikro">{t("api.itemId")}</span>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <input
                    value={itemId}
                    onChange={(ev) => {
                      setItemId(ev.target.value);
                    }}
                    /*
                      Der Platzhalter zeigt die **erste echte** Item ID dieses Konnektors,
                      solange es eine gibt. Ein erfundenes Muster wäre eine Einladung, es
                      abzutippen, und der Aufruf liefe dann gegen ein Asset, das es nicht gibt.
                    */
                    placeholder={erstesItem === "" ? t("api.itemIdPlatzhalter") : erstesItem}
                    className="font-mono outline-none"
                    style={{ flex: 1, minWidth: 220, padding: "9px 11px", borderRadius: "var(--radius-knopf)", border: "1px solid var(--glas-rand)", background: "rgb(27 29 38 / 0.045)", color: "var(--c-schrift)", fontSize: 12.5 }}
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
              <div style={{ padding: "16px 20px", borderBottom: "1px solid rgb(27 29 38 / 0.072)", display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="mikro">{t("api.anfragerumpf")}</span>
                  <Knopf
                    onClick={() => {
                      setRuempfe((r) => ({ ...r, [aktiv]: e.rumpf as string }));
                    }}
                    style={{ fontSize: 11, padding: "4px 9px" }}
                  >
                    {t("api.zuruecksetzen")}
                  </Knopf>
                </div>
                <textarea
                  aria-label={t("api.anfragerumpf")}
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
                    background: "var(--c-mulde)",
                    border: `1px solid ${rumpfOk ? "rgb(27 29 38 / 0.066)" : "rgb(247 112 57 / 0.7)"}`,
                    color: "var(--c-schrift)",
                    fontSize: 13.5,
                    lineHeight: 1.7,
                    resize: "none",
                    boxSizing: "border-box",
                  }}
                />
                <span style={{ fontSize: 11, color: rumpfOk ? "var(--c-schrift-stiller)" : "var(--c-warn)" }}>
                  {t(rumpfOk ? "api.jsonGueltig" : "api.jsonUngueltig")}
                </span>
              </div>
            )}

            <div style={{ padding: "16px 20px", borderBottom: "1px solid rgb(27 29 38 / 0.072)", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <Knopf art="haupt" disabled={!bereit} onClick={() => void aufrufen()}>
                {t(laeuft ? "api.laeuft" : "api.aufrufen")}
              </Knopf>
              <span className="font-mono" style={{ fontSize: 11.5, opacity: 0.64, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", flex: 1 }}>
                {vollAdresse}
              </span>
            </div>

            {ergebnis === undefined ? (
              <div style={{ padding: "22px 20px", fontSize: "var(--t-body)", opacity: 0.5 }}>
                {t("api.nochKeinAufruf")}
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
                    {ergebnis.status === 0 ? t("api.keinKontakt") : `${String(ergebnis.status)} ${t(ergebnis.status < 300 ? "api.ok" : "api.fehler")}`}
                  </span>
                  <div aria-hidden style={{ width: 1, height: 14, background: "rgb(27 29 38 / 0.088)" }} />
                  <span className="font-mono" style={{ fontSize: 11.5, opacity: 0.64 }}>{ergebnis.dauer} ms</span>
                  <span className="font-mono" style={{ fontSize: 11.5, opacity: 0.64 }}>
                    {(ergebnis.text.length / 1024).toLocaleString(i18n.language, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kB
                  </span>
                  <div style={{ flex: 1 }} />
                  <KopierKnopf text={ergebnis.text} titel={t("api.antwortKopieren")} />
                </div>
                <pre
                  className="font-mono"
                  style={{ padding: 14, borderRadius: "var(--radius-feld)", background: "var(--c-mulde)", border: "1px solid rgb(27 29 38 / 0.055)", fontSize: "var(--t-mono)", lineHeight: 1.65, overflow: "auto", margin: 0 }}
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
