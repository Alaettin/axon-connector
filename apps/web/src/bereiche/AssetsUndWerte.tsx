import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useOutletContext } from "react-router";
import {
  Aenderungszaehler,
  Bestaetigung,
  Glaskarte,
  Kippschalter,
  Knopf,
  Leerzustand,
  Segmentgruppe,
  Suchfeld,
  Werkzeugleiste,
  Bereichskopf,
} from "@/bausteine/Bausteine";
import type { BereichKontext } from "@/daten/kontext";
import type { Aenderung, BestandWert } from "@/daten/typen";

/**
 * Das Raster: Zeilen sind Eigenschaften, Spalten sind Assets.
 *
 * Der dichteste Bildschirm der Anwendung, und der einzige, der wie eine Tabellenkalkulation
 * aussehen darf. Alle Maße stammen aus dem Entwurf.
 *
 * **Die Sprache ist eine eigene Achse, kein Namenspräfix.** Im Blattformat des Vorgängers
 * steckt sie als `EN:` im Zellnamen; hier steht sie über dem Raster als Umschalter, und der
 * Zustand „nebeneinander" teilt jede Spalte in so viele Teilfelder wie Sprachen.
 */

const ZEILENHOEHE = 34;
const SPALTE = 250;
const SPALTE_BREIT = 380;
const KOPFSPALTE = 312;
const KOPFZEILE = 50;
/** Vorlauf beim Virtualisieren, in Zeilen und Spalten. */
const VORLAUF_Z = 4;
const VORLAUF_S = 1;
/** So viele Assets zeigt das Raster ohne eigene Auswahl. */
const SPALTEN_VORGABE = 7;

type Zeilenart = "alle" | "prop" | "dok";

export function AssetsUndWerte() {
  const { bestand, laedt, neuLaden, senden, konnektor } = useOutletContext<BereichKontext>();

  const [nurBelegt, setNurBelegt] = useState(true);
  const [hierarchieAn, setHierarchieAn] = useState(true);
  const [zeilenart, setZeilenart] = useState<Zeilenart>("alle");
  const [sprache, setSprache] = useState<string>("alle");
  const [suche, setSuche] = useState("");
  const [auswahl, setAuswahl] = useState<string[] | null>(null);
  const [waehlerOffen, setWaehlerOffen] = useState(false);
  const [assetSuche, setAssetSuche] = useState("");

  const [bearbeitung, setBearbeitung] = useState<string | null>(null);
  const [entwurf, setEntwurf] = useState<Record<string, string>>({});
  const [frage, setFrage] = useState<{
    anker: { x: number; y: number };
    titel: string;
    text: string;
    ja: () => void;
  } | null>(null);
  const [speichert, setSpeichert] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  const scroller = useRef<HTMLDivElement | null>(null);
  const kopfzeile = useRef<HTMLDivElement | null>(null);
  const kopfspalte = useRef<HTMLDivElement | null>(null);
  const fokus = useRef<string | null>(null);
  const [sichtfenster, setSichtfenster] = useState({ top: 0, left: 0, h: 600, w: 900 });

  const sprachen = bestand?.sprachen ?? [];
  const breite = sprache === "alle" && sprachen.length > 1 ? SPALTE_BREIT : SPALTE;

  /*
   * Der Scroller ist die **einzige** Quelle. Kopfzeile und Kopfspalte folgen per
   * `transform`, direkt am Element, nicht über den Zustand: sonst rendert jedes
   * Scrollereignis das ganze Fenster neu, und das Raster ruckelt genau dann, wenn es
   * ruhig sein müsste.
   */
  const beimScrollen = useCallback(() => {
    const el = scroller.current;
    if (el === null) return;
    if (kopfzeile.current !== null) {
      kopfzeile.current.style.transform = `translateX(${String(-el.scrollLeft)}px)`;
    }
    if (kopfspalte.current !== null) {
      kopfspalte.current.style.transform = `translateY(${String(-el.scrollTop)}px)`;
    }
    setSichtfenster((v) =>
      // Nur setzen, wenn sich das Fenster wirklich verschiebt: sonst rendert jedes
      // Pixel neu, obwohl dieselben Zeilen sichtbar bleiben.
      Math.abs(v.top - el.scrollTop) < ZEILENHOEHE && Math.abs(v.left - el.scrollLeft) < breite
        ? v
        : { ...v, top: el.scrollTop, left: el.scrollLeft },
    );
  }, [breite]);

  useEffect(() => {
    const el = scroller.current;
    if (el === null) return;
    const beobachter = new ResizeObserver(() => {
      setSichtfenster((v) => ({ ...v, h: el.clientHeight, w: el.clientWidth }));
    });
    beobachter.observe(el);
    setSichtfenster((v) => ({ ...v, h: el.clientHeight, w: el.clientWidth }));
    return () => {
      beobachter.disconnect();
    };
  }, [bestand === null]);

  // --- Spalten ---
  const alleAssets = useMemo(() => bestand?.items.map((i) => i.itemId) ?? [], [bestand]);
  const spalten = useMemo(
    () => auswahl ?? alleAssets.slice(0, SPALTEN_VORGABE),
    [auswahl, alleAssets],
  );

  // --- Werte, nach Schlüssel ---
  const werteNach = useMemo(() => {
    const karte = new Map<string, BestandWert>();
    for (const w of bestand?.werte ?? []) {
      karte.set(`${w.propertyId}|${w.itemId}|${w.sprache}`, w);
    }
    return karte;
  }, [bestand]);

  // --- Zeilen ---
  const ebenenZeilen = hierarchieAn ? (bestand?.ebenen ?? []) : [];
  const eigenschaftsZeilen = useMemo(() => {
    const suchtext = suche.trim().toLowerCase();
    return (bestand?.eigenschaften ?? []).filter((e) => {
      if (zeilenart === "prop" && e.typ === "document") return false;
      if (zeilenart === "dok" && e.typ !== "document") return false;
      if (suchtext !== "" && !e.propertyId.toLowerCase().includes(suchtext)) return false;
      if (!nurBelegt) return true;
      return spalten.some((a) =>
        [...sprachen, ""].some((s) => werteNach.has(`${e.propertyId}|${a}|${s}`)),
      );
    });
  }, [bestand, zeilenart, suche, nurBelegt, spalten, sprachen, werteNach]);

  const zeilenGesamt = ebenenZeilen.length + eigenschaftsZeilen.length;

  const vonZeile = Math.max(0, Math.floor(sichtfenster.top / ZEILENHOEHE) - VORLAUF_Z);
  const bisZeile = Math.min(
    zeilenGesamt,
    Math.ceil((sichtfenster.top + sichtfenster.h) / ZEILENHOEHE) + VORLAUF_Z,
  );
  const vonSpalte = Math.max(0, Math.floor(sichtfenster.left / breite) - VORLAUF_S);
  const bisSpalte = Math.min(
    spalten.length,
    Math.ceil((sichtfenster.left + sichtfenster.w) / breite) + VORLAUF_S,
  );

  // --- Bearbeiten ---
  const schluesselVon = (propertyId: string, itemId: string, s: string) =>
    `${propertyId}|${itemId}|${s}`;

  function setzeEntwurf(schluessel: string, wert: string) {
    setEntwurf((e) => ({ ...e, [schluessel]: wert }));
  }

  async function speichern() {
    setFehler(null);
    setSpeichert(true);
    try {
      const liste: Aenderung[] = Object.entries(entwurf).map(([schluessel, wert]) => {
        const [propertyId, itemId, s] = schluessel.split("|") as [string, string, string];
        return { art: "wert", itemId, propertyId, sprache: s, wert };
      });
      await senden(liste);
      setEntwurf({});
      setBearbeitung(null);
      await neuLaden();
    } catch (ursache) {
      /*
       * Die Entwürfe bleiben stehen. Der Server wendet alles oder nichts an, es ist also
       * nichts angekommen, und der Nutzer verliert nichts, während er den Fehler liest.
       */
      setFehler(ursache instanceof Error ? ursache.message : "Speichern ist gescheitert.");
    } finally {
      setSpeichert(false);
    }
  }

  if (laedt && bestand === null) {
    return <div style={{ padding: 22, color: "var(--c-schrift-stiller)" }}>Bestand wird geladen.</div>;
  }

  const leer = (bestand?.eigenschaften.length ?? 0) === 0 && (bestand?.items.length ?? 0) === 0;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 14,
        padding: "22px 22px 14px",
        minHeight: 0,
        flex: 1,
      }}
    >
      <Bereichskopf
        titel="Assets und Werte"
        kennzahlen={[
          { wert: String(bestand?.eigenschaften.length ?? 0), label: "Eigenschaften" },
          { wert: String(bestand?.items.length ?? 0), label: "Assets" },
          {
            wert: `${String(belegungInProzent(bestand?.eigenschaften.length ?? 0, spalten.length, werteNach))} %`,
            label: "Zellen belegt",
            farbe: "var(--c-akzent)",
          },
        ]}
      />

      {leer ? (
        <Glaskarte style={{ flex: 1 }}>
          <Leerzustand
            titel="Noch keine Daten"
            text={
              "Dieser Konnektor ist leer. Der schnellste Weg ist eine Excel-Datei im Format des " +
              "Excel Connectors: Zeile 1 die Asset-IDs ab Spalte C, darunter der Hierarchieblock, " +
              "danach die Datenpunkte. Von Hand anfangen geht auch, über das Datenmodell."
            }
            aktion={
              <Knopf art="haupt" onClick={() => window.location.assign(`/k/${konnektor.id}/einstellungen`)}>
                Excel importieren
              </Knopf>
            }
          />
        </Glaskarte>
      ) : (
        <>
          <Werkzeugleiste>
            <Kippschalter an={nurBelegt} setzen={setNurBelegt} text="nur belegte Zeilen" />
            <Kippschalter an={hierarchieAn} setzen={setHierarchieAn} text="Hierarchie" />
            <Segmentgruppe
              label="Zeilenart"
              gewaehlt={zeilenart}
              setzen={setZeilenart}
              werte={[
                { schluessel: "alle", text: "alle" },
                { schluessel: "prop", text: "PROP" },
                { schluessel: "dok", text: "DOC" },
              ]}
            />
            {sprachen.length > 0 && (
              <Segmentgruppe
                label="Sprache"
                gewaehlt={sprache}
                setzen={setSprache}
                werte={[
                  ...sprachen.map((s) => ({ schluessel: s, text: s.toUpperCase() })),
                  { schluessel: "alle", text: "nebeneinander" },
                ]}
              />
            )}
            <Suchfeld
              wert={suche}
              setzen={setSuche}
              platzhalter="Eigenschaft suchen"
              breite={{ flex: 1, minWidth: 150, maxWidth: 250 }}
            />
            {/*
              Der Assetwähler ist im Entwurf gezeichnet, aber an keinen Knopf gebunden. Ohne
              Auslöser ist er nicht erreichbar, also bekommt er hier einen.
            */}
            <Knopf
              onClick={() => {
                setWaehlerOffen(true);
              }}
            >
              Spalten wählen ({spalten.length})
            </Knopf>
            <div style={{ flex: 1 }} />
            <Aenderungszaehler
              anzahl={Object.keys(entwurf).length}
              speichern={() => void speichern()}
              laeuft={speichert}
            />
          </Werkzeugleiste>

          {fehler !== null && (
            <span role="alert" style={{ color: "var(--c-fehler-text)", fontSize: "var(--t-ui)" }}>
              {fehler} Die Änderungen sind nicht verloren, sie stehen noch offen.
            </span>
          )}

          <Glaskarte style={{ flex: 1, minHeight: 0, position: "relative", overflow: "hidden" }}>
            {/* Ecke */}
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: KOPFSPALTE,
                height: KOPFZEILE,
                zIndex: 4,
                background: "var(--deckend, #0C2C58)",
                borderRight: "1px solid rgb(255 255 255 / 0.2)",
                borderBottom: "1px solid rgb(255 255 255 / 0.2)",
                display: "flex",
                flexDirection: "column",
                justifyContent: "flex-end",
                gap: 4,
                padding: "0 14px 8px",
                boxSizing: "border-box",
              }}
            >
              <span className="mikro">Eigenschaft</span>
              <span className="font-mono" style={{ fontSize: 11, opacity: 0.64 }}>
                {nurBelegt ? "belegte in dieser Auswahl" : "alle im Datenmodell"}
              </span>
            </div>

            {/* Spaltenkopf */}
            <div
              style={{
                position: "absolute",
                top: 0,
                left: KOPFSPALTE,
                right: 0,
                height: KOPFZEILE,
                zIndex: 3,
                overflow: "hidden",
                background: "#0C2C58",
                borderBottom: "1px solid rgb(255 255 255 / 0.2)",
              }}
            >
              <div ref={kopfzeile} style={{ position: "absolute", top: 0, left: 0, height: "100%" }}>
                {spalten.slice(vonSpalte, bisSpalte).map((a, i) => (
                  <div
                    key={a}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: (vonSpalte + i) * breite,
                      width: breite,
                      height: KOPFZEILE,
                      padding: "9px 12px 0",
                      borderRight: "1px solid rgb(255 255 255 / 0.13)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 5,
                      overflow: "hidden",
                      boxSizing: "border-box",
                    }}
                  >
                    <span
                      className="font-mono"
                      style={{
                        fontSize: "var(--t-mono)",
                        color: "#fff",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {a}
                    </span>
                    {sprache === "alle" && sprachen.length > 1 && (
                      <div style={{ display: "flex", height: 17, margin: "auto -12px 0" }}>
                        {sprachen.map((s, n) => (
                          <span
                            key={s}
                            className="mikro"
                            style={{
                              flex: 1,
                              padding: "0 11px",
                              borderLeft: n === 0 ? "0" : "1px solid rgb(255 255 255 / 0.08)",
                              borderTop: "1px solid rgb(255 255 255 / 0.13)",
                              background: n === 0 ? "transparent" : "rgb(255 255 255 / 0.025)",
                              opacity: 0.8,
                            }}
                          >
                            {s.toUpperCase()}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Zeilenkopf */}
            <div
              style={{
                position: "absolute",
                top: KOPFZEILE,
                left: 0,
                width: KOPFSPALTE,
                bottom: 0,
                zIndex: 2,
                overflow: "hidden",
                background: "rgb(12 44 88 / 0.92)",
                borderRight: "1px solid var(--glas-rand)",
                boxShadow: "14px 0 22px -18px rgb(2 10 26 / 0.95)",
              }}
            >
              <div ref={kopfspalte} style={{ position: "absolute", top: 0, left: 0, right: 0 }}>
                {Array.from({ length: bisZeile - vonZeile }, (_, n) => {
                  const j = vonZeile + n;
                  const istEbene = j < ebenenZeilen.length;
                  const ebene = ebenenZeilen[j];
                  const e = eigenschaftsZeilen[j - ebenenZeilen.length];
                  const letzteEbene = istEbene && j === ebenenZeilen.length - 1;
                  return (
                    <div
                      key={j}
                      style={{
                        position: "absolute",
                        left: 0,
                        right: 0,
                        top: j * ZEILENHOEHE,
                        height: ZEILENHOEHE,
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "0 12px",
                        boxSizing: "border-box",
                        borderBottom: letzteEbene
                          ? "2px solid rgb(255 255 255 / 0.28)"
                          : "1px solid rgb(255 255 255 / 0.05)",
                        background: istEbene
                          ? "rgb(0 165 135 / 0.14)"
                          : j % 2 === 1
                            ? "rgb(255 255 255 / 0.018)"
                            : "transparent",
                      }}
                    >
                      <span
                        className="mikro"
                        style={{
                          width: 38,
                          flex: "none",
                          color: istEbene
                            ? "var(--c-akzent-hell)"
                            : e?.typ === "document"
                              ? "var(--c-dokument-text)"
                              : "var(--c-schrift-still)",
                        }}
                      >
                        {istEbene ? `LVL ${String(j + 1)}` : e?.typ === "document" ? "DOC" : "PROP"}
                      </span>
                      <span
                        className="font-mono"
                        style={{
                          flex: 1,
                          fontSize: "var(--t-mono)",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          color: istEbene || (e?.belegt ?? 0) > 0 ? "#fff" : "rgb(255 255 255 / 0.5)",
                        }}
                        title={istEbene ? ebene?.name : e?.propertyId}
                      >
                        {istEbene ? ebene?.name : e?.propertyId}
                      </span>
                      {e?.mlp === true && (
                        <span className="font-mono" style={{ fontSize: 10, opacity: 0.64 }}>
                          {sprachen.map((s) => s.toUpperCase()).join(" ")}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Scrollfläche */}
            <div
              ref={scroller}
              onScroll={beimScrollen}
              style={{
                position: "absolute",
                top: KOPFZEILE,
                left: KOPFSPALTE,
                right: 0,
                bottom: 0,
                overflow: "auto",
              }}
            >
              <div
                style={{
                  position: "relative",
                  width: (spalten.length + 1) * breite,
                  height: zeilenGesamt * ZEILENHOEHE,
                }}
              >
                {Array.from({ length: bisZeile - vonZeile }, (_, n) => {
                  const j = vonZeile + n;
                  const istEbene = j < ebenenZeilen.length;
                  const e = eigenschaftsZeilen[j - ebenenZeilen.length];
                  const letzteEbene = istEbene && j === ebenenZeilen.length - 1;
                  return (
                    <div
                      key={j}
                      style={{
                        position: "absolute",
                        left: 0,
                        top: j * ZEILENHOEHE,
                        height: ZEILENHOEHE,
                        width: spalten.length * breite,
                        borderBottom: letzteEbene
                          ? "2px solid rgb(255 255 255 / 0.28)"
                          : "1px solid rgb(255 255 255 / 0.05)",
                        background: istEbene
                          ? "rgb(0 165 135 / 0.14)"
                          : j % 2 === 1
                            ? "rgb(255 255 255 / 0.018)"
                            : "transparent",
                        boxSizing: "border-box",
                      }}
                    >
                      {spalten.slice(vonSpalte, bisSpalte).map((a, i) => {
                        const links = (vonSpalte + i) * breite;
                        if (istEbene) {
                          const pfad = bestand?.items.find((x) => x.itemId === a)?.hierarchiePfad ?? [];
                          return (
                            <Zelle key={a} links={links} breite={breite}>
                              <span
                                className="font-mono"
                                style={{
                                  fontSize: "var(--t-mono)",
                                  whiteSpace: "nowrap",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {pfad[j] ?? ""}
                              </span>
                            </Zelle>
                          );
                        }
                        if (e === undefined) return null;
                        const teile = sprache === "alle" && e.mlp ? sprachen : [e.mlp ? sprache : ""];
                        return (
                          <Zelle key={a} links={links} breite={breite}>
                            {teile.map((s, ti) => (
                              <Teilfeld
                                key={s === "" ? "-" : s}
                                erster={ti === 0}
                                schluessel={schluesselVon(e.propertyId, a, s)}
                                wert={werteNach.get(schluesselVon(e.propertyId, a, s))}
                                rueckfall={
                                  e.mlp && !werteNach.has(schluesselVon(e.propertyId, a, s))
                                    ? sprachen.find((andere) =>
                                        werteNach.has(schluesselVon(e.propertyId, a, andere)),
                                      )
                                    : undefined
                                }
                                rueckfallWert={(andere: string) =>
                                  werteNach.get(schluesselVon(e.propertyId, a, andere))?.wert ?? ""
                                }
                                sprache={s}
                                istDokument={e.typ === "document"}
                                entwurf={entwurf[schluesselVon(e.propertyId, a, s)]}
                                inBearbeitung={bearbeitung === schluesselVon(e.propertyId, a, s)}
                                starte={() => {
                                  setBearbeitung(schluesselVon(e.propertyId, a, s));
                                }}
                                beende={() => {
                                  setBearbeitung(null);
                                }}
                                setzen={(w) => {
                                  setzeEntwurf(schluesselVon(e.propertyId, a, s), w);
                                }}
                                fokusWaechter={fokus}
                              />
                            ))}
                          </Zelle>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </Glaskarte>
        </>
      )}

      {waehlerOffen && bestand !== null && (
        <Assetwaehler
          alle={bestand.items}
          gewaehlt={spalten}
          suche={assetSuche}
          setSuche={setAssetSuche}
          setzen={setAuswahl}
          schliessen={() => {
            setWaehlerOffen(false);
          }}
        />
      )}

      {frage !== null && (
        <Bestaetigung
          anker={frage.anker}
          titel={frage.titel}
          text={frage.text}
          ja={() => {
            frage.ja();
            setFrage(null);
          }}
          abbrechen={() => {
            setFrage(null);
          }}
        />
      )}
    </div>
  );
}

function belegungInProzent(
  eigenschaften: number,
  spalten: number,
  werte: Map<string, BestandWert>,
): number {
  const gesamt = eigenschaften * Math.max(spalten, 1);
  if (gesamt === 0) return 0;
  return Math.round((werte.size / gesamt) * 100);
}

function Zelle({
  links,
  breite,
  children,
}: {
  links: number;
  breite: number;
  children: React.ReactNode;
}) {
  return (
    <div
      style={{
        position: "absolute",
        top: 0,
        left: links,
        width: breite,
        height: ZEILENHOEHE - 1,
        borderRight: "1px solid rgb(255 255 255 / 0.055)",
        display: "flex",
        alignItems: "stretch",
        boxSizing: "border-box",
      }}
    >
      {children}
    </div>
  );
}

function Teilfeld({
  erster,
  wert,
  rueckfall,
  rueckfallWert,
  sprache,
  istDokument,
  entwurf,
  inBearbeitung,
  starte,
  beende,
  setzen,
  schluessel,
  fokusWaechter,
}: {
  erster: boolean;
  schluessel: string;
  wert: BestandWert | undefined;
  rueckfall?: string;
  rueckfallWert: (s: string) => string;
  sprache: string;
  istDokument: boolean;
  entwurf: string | undefined;
  inBearbeitung: boolean;
  starte: () => void;
  beende: () => void;
  setzen: (w: string) => void;
  fokusWaechter: React.RefObject<string | null>;
}) {
  const text = entwurf ?? wert?.wert ?? (rueckfall === undefined ? "" : rueckfallWert(rueckfall));
  const istRueckfall = entwurf === undefined && wert === undefined && rueckfall !== undefined;

  return (
    <div
      onClick={istDokument ? undefined : starte}
      title={
        istRueckfall
          ? `Wert fehlt in ${sprache.toUpperCase()}, gezeigt wird ${rueckfall.toUpperCase()}`
          : undefined
      }
      style={{
        flex: 1,
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "0 13px",
        cursor: istDokument ? "default" : "text",
        borderLeft: erster ? "0" : "1px solid rgb(255 255 255 / 0.08)",
        background:
          entwurf !== undefined
            ? "rgb(0 165 135 / 0.09)"
            : inBearbeitung
              ? "rgb(0 165 135 / 0.16)"
              : erster
                ? "transparent"
                : "rgb(255 255 255 / 0.025)",
        boxShadow:
          entwurf !== undefined
            ? "inset 2px 0 0 0 var(--c-akzent)"
            : inBearbeitung
              ? "inset 0 0 0 1px var(--c-akzent)"
              : "none",
        minWidth: 0,
      }}
    >
      {inBearbeitung && !istDokument ? (
        <input
          ref={(el) => {
            /*
             * Fokus mit Wächter. Ohne ihn setzt jeder Rendervorgang den Fokus neu, und der
             * Cursor springt bei jedem Tastendruck ans Ende.
             */
            if (el !== null && fokusWaechter.current !== schluessel) {
              fokusWaechter.current = schluessel;
              el.focus({ preventScroll: true });
              el.setSelectionRange(el.value.length, el.value.length);
            }
          }}
          value={text}
          onChange={(e) => {
            setzen(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "Escape") {
              fokusWaechter.current = null;
              beende();
            }
          }}
          onBlur={() => {
            fokusWaechter.current = null;
            beende();
          }}
          className="font-mono outline-none"
          style={{
            width: "100%",
            border: 0,
            background: "transparent",
            color: "#fff",
            fontSize: "var(--t-mono)",
          }}
        />
      ) : istDokument ? (
        wert?.dateiName == null ? (
          <span style={{ display: "flex", alignItems: "center", gap: 8, opacity: 0.45 }}>
            <span
              aria-hidden
              style={{
                width: 22,
                height: 16,
                borderRadius: 2,
                border: "1px dashed rgb(255 255 255 / 0.35)",
              }}
            />
            <span style={{ fontSize: "var(--t-ui)" }}>Dokument wählen</span>
          </span>
        ) : (
          <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <span
              style={{
                minWidth: 30,
                height: 16,
                padding: "0 4px",
                borderRadius: 2,
                border: "1px solid rgb(255 255 255 / 0.3)",
                fontSize: 9,
                letterSpacing: ".06em",
                display: "grid",
                placeItems: "center",
                color: "rgb(255 255 255 / 0.8)",
              }}
            >
              {(wert.dateiName.split(".").pop() ?? "").toUpperCase().slice(0, 4)}
            </span>
            <span
              className="font-mono"
              style={{
                fontSize: "var(--t-mono)",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {wert.dateiName}
            </span>
          </span>
        )
      ) : (
        <span
          className="font-mono"
          style={{
            fontSize: "var(--t-mono)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            color: text === "" ? "rgb(255 255 255 / 0.5)" : "#fff",
            // Kursiv heißt: dieser Wert steht in einer anderen Sprache.
            fontStyle: istRueckfall ? "italic" : "normal",
          }}
        >
          {text}
        </span>
      )}
      <span style={{ flex: 1 }} />
      {entwurf !== undefined && (
        <span
          aria-hidden
          title="ungespeicherte Änderung"
          style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--c-akzent)" }}
        />
      )}
    </div>
  );
}

function Assetwaehler({
  alle,
  gewaehlt,
  suche,
  setSuche,
  setzen,
  schliessen,
}: {
  alle: { itemId: string; hierarchiePfad: string[]; werte: number }[];
  gewaehlt: string[];
  suche: string;
  setSuche: (s: string) => void;
  setzen: (a: string[]) => void;
  schliessen: () => void;
}) {
  const suchtext = suche.trim().toLowerCase();
  const gefiltert = alle.filter(
    (a) =>
      suchtext === "" ||
      a.itemId.toLowerCase().includes(suchtext) ||
      a.hierarchiePfad.join(" ").toLowerCase().includes(suchtext),
  );
  const gezeigt = gefiltert.slice(0, 60);

  return (
    <div
      onClick={schliessen}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 7,
        background: "rgb(7 31 69 / 0.45)",
        display: "grid",
        placeItems: "center",
        padding: 48,
      }}
    >
      <div
        onClick={(e) => {
          e.stopPropagation();
        }}
        style={{
          width: 660,
          maxWidth: "100%",
          height: "76vh",
          display: "flex",
          flexDirection: "column",
          borderRadius: 10,
          background: "var(--c-dialog)",
          border: "1px solid rgb(255 255 255 / 0.22)",
          boxShadow: "0 30px 90px rgb(4 14 32 / 0.6)",
          overflow: "hidden",
        }}
      >
        <div style={{ padding: "22px 24px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
          <span className="mikro">Sichtbare Spalten</span>
          <span className="font-mark" style={{ fontSize: 26, fontWeight: 500, letterSpacing: "-.014em" }}>
            Assets wählen
          </span>
          <span
            style={{
              fontSize: "var(--t-body)",
              lineHeight: 1.55,
              color: "var(--c-schrift-still)",
              textWrap: "pretty",
            }}
          >
            Sichtbar ist immer eine Auswahl, nie der ganze Bestand. Die Reihenfolge der Spalten
            folgt der Hierarchie.
          </span>
        </div>

        <div style={{ padding: "0 24px 12px", display: "flex", gap: 10, alignItems: "center" }}>
          <Suchfeld
            wert={suche}
            setzen={setSuche}
            platzhalter="Item-ID oder Hierarchie"
            breite={{ flex: 1 }}
          />
          <span className="font-mono" style={{ fontSize: 11, opacity: 0.68 }}>
            {gefiltert.length} von {alle.length}
          </span>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflow: "auto", padding: "0 24px" }}>
          {gezeigt.map((a) => {
            const drin = gewaehlt.includes(a.itemId);
            return (
              <button
                key={a.itemId}
                onClick={() => {
                  setzen(
                    drin ? gewaehlt.filter((x) => x !== a.itemId) : [...gewaehlt, a.itemId],
                  );
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "9px 12px",
                  borderRadius: 6,
                  marginBottom: 2,
                  width: "100%",
                  border: 0,
                  textAlign: "left",
                  background: drin ? "rgb(0 165 135 / 0.14)" : "transparent",
                }}
              >
                <span
                  aria-hidden
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: 3,
                    border: `1px solid ${drin ? "rgb(0 165 135 / 0.7)" : "rgb(255 255 255 / 0.3)"}`,
                    background: drin ? "var(--c-akzent)" : "transparent",
                  }}
                />
                <span className="font-mono" style={{ fontSize: "var(--t-mono)", width: 190, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {a.itemId}
                </span>
                <span style={{ fontSize: "var(--t-body)", opacity: 0.64, flex: 1 }}>
                  {a.hierarchiePfad.at(-1) ?? ""}
                </span>
                <span className="font-mono" style={{ fontSize: 11, opacity: 0.68 }}>
                  {a.werte} Werte
                </span>
              </button>
            );
          })}
          {gefiltert.length > 60 && (
            <p style={{ padding: 12, fontSize: "var(--t-body)", opacity: 0.64, textAlign: "center" }}>
              weitere {gefiltert.length - 60} Assets, Suche verengt die Liste
            </p>
          )}
        </div>

        <div style={{ padding: "16px 24px 20px", display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Knopf
            onClick={() => {
              setzen(alle.slice(0, 12).map((a) => a.itemId));
            }}
            style={{ color: "#fff" }}
          >
            Erste zwölf
          </Knopf>
          <Knopf
            onClick={() => {
              setzen([]);
            }}
            style={{ color: "#fff" }}
          >
            Auswahl leeren
          </Knopf>
          <div style={{ flex: 1 }} />
          <Knopf art="haupt" onClick={schliessen}>
            Übernehmen
          </Knopf>
        </div>
      </div>
    </div>
  );
}
