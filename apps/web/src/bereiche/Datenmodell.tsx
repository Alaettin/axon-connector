import { useMemo, useRef, useState } from "react";
import { useOutletContext } from "react-router";
import {
  Aenderungszaehler,
  Bereichskopf,
  Bestaetigung,
  Glaskarte,
  Knopf,
  Kippschalter,
  Leerzustand,
  Segmentgruppe,
  Suchfeld,
  Werkzeugleiste,
  ankerVon,
} from "@/bausteine/Bausteine";
import type { BereichKontext } from "@/daten/kontext";
import type { Aenderung, BestandEigenschaft } from "@/daten/typen";

/**
 * Das Datenmodell: eine Zeile je Eigenschaft, sieben Spalten.
 *
 * **Keine Virtualisierung**, anders als beim Raster. Es ist eine Gittertabelle mit
 * `min-width: max-content` und `minmax`-Spalten, und genau das bricht eine Virtualisierung.
 *
 * Hier gibt jeder Spec-Begriff seinen eigenen Ort: `description`, `filters`, `semanticIds`
 * und der MLP-Schalter. Beim Vorgänger stehen sie nirgends oder stecken im Zellnamen.
 */

const RASTER =
  "240px 176px minmax(200px,1fr) 112px 92px minmax(250px,1.1fr) minmax(230px,1fr)";
const KENNUNG_REIN = /[^A-Za-z0-9_-]/g;

type Typfilter = "alle" | "prop" | "dok";

interface Entwurf {
  name?: string;
  beschreibung?: string;
  typ?: "property" | "document";
  mlp?: boolean;
  filter?: Record<string, string[]>;
  semanticIds?: string[];
  kennung?: string;
}

export function Datenmodell() {
  const { bestand, laedt, neuLaden, senden } = useOutletContext<BereichKontext>();

  const [suche, setSuche] = useState("");
  const [typfilter, setTypfilter] = useState<Typfilter>("alle");
  const [nurBelegt, setNurBelegt] = useState(false);
  const [entwuerfe, setEntwuerfe] = useState<Record<string, Entwurf>>({});
  const [weg, setWeg] = useState<Record<string, true>>({});
  const [neue, setNeue] = useState<{ propertyId: string }[]>([]);
  const [kennungEdit, setKennungEdit] = useState<string | null>(null);
  const [warnung, setWarnung] = useState<{ x: number; y: number; zeichen: string[] } | null>(null);
  const [frage, setFrage] = useState<{
    anker: { x: number; y: number };
    titel: string;
    text: string;
    ja: () => void;
  } | null>(null);
  const [speichert, setSpeichert] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const kennungFokus = useRef<string | null>(null);
  const warnUhr = useRef<ReturnType<typeof setTimeout> | null>(null);

  const alle = useMemo(
    () => [
      ...(bestand?.eigenschaften ?? []),
      ...neue.map(
        (n): BestandEigenschaft => ({
          propertyId: n.propertyId,
          name: "",
          beschreibung: "",
          typ: "property",
          mlp: false,
          filter: {},
          semanticIds: [],
          belegt: 0,
        }),
      ),
    ],
    [bestand, neue],
  );

  const gefiltert = useMemo(() => {
    const s = suche.trim().toLowerCase();
    return alle.filter((e) => {
      if (weg[e.propertyId] === true) return false;
      const typ = entwuerfe[e.propertyId]?.typ ?? (e.typ === "document" ? "document" : "property");
      if (typfilter === "prop" && typ === "document") return false;
      if (typfilter === "dok" && typ !== "document") return false;
      if (nurBelegt && e.belegt === 0) return false;
      if (s === "") return true;
      const kennung = entwuerfe[e.propertyId]?.kennung ?? e.propertyId;
      const name = entwuerfe[e.propertyId]?.name ?? e.name;
      return (
        kennung.toLowerCase().includes(s) ||
        name.toLowerCase().includes(s) ||
        (entwuerfe[e.propertyId]?.semanticIds ?? e.semanticIds).some((x) =>
          x.toLowerCase().includes(s),
        )
      );
    });
  }, [alle, entwuerfe, weg, typfilter, nurBelegt, suche]);

  const offen =
    Object.keys(entwuerfe).length + Object.keys(weg).length + neue.length;

  function aendere(propertyId: string, teil: Entwurf) {
    setEntwuerfe((e) => ({ ...e, [propertyId]: { ...e[propertyId], ...teil } }));
  }

  async function speichern() {
    setFehler(null);
    setSpeichert(true);
    try {
      const liste: Aenderung[] = [];
      for (const n of neue) liste.push({ art: "eigenschaft-neu", propertyId: n.propertyId });
      for (const [propertyId, e] of Object.entries(entwuerfe)) {
        if (e.kennung !== undefined && e.kennung !== propertyId) {
          liste.push({ art: "eigenschaft-um", vorher: propertyId, nachher: e.kennung });
        }
        const ziel = e.kennung ?? propertyId;
        const { kennung: _weg, ...rest } = e;
        if (Object.keys(rest).length > 0) {
          liste.push({ art: "eigenschaft-aendern", propertyId: ziel, ...rest });
        }
      }
      for (const propertyId of Object.keys(weg)) liste.push({ art: "eigenschaft-weg", propertyId });

      await senden(liste);
      setEntwuerfe({});
      setWeg({});
      setNeue([]);
      setKennungEdit(null);
      await neuLaden(true);
    } catch (ursache) {
      setFehler(ursache instanceof Error ? ursache.message : "Speichern ist gescheitert.");
    } finally {
      setSpeichert(false);
    }
  }

  function tippeKennung(propertyId: string, roh: string, el: HTMLElement) {
    const sauber = roh.replace(KENNUNG_REIN, "").slice(0, 1000);
    if (sauber !== roh) {
      // Verbotene Zeichen werden entfernt **und** benannt. Ein Feld, das stillschweigend
      // frisst, was man tippt, wirkt kaputt.
      const zeichen = [...new Set([...roh].filter((z) => KENNUNG_REIN.test(z)))];
      const anker = ankerVon(el, 280);
      setWarnung({ ...anker, zeichen });
      if (warnUhr.current !== null) clearTimeout(warnUhr.current);
      warnUhr.current = setTimeout(() => {
        setWarnung(null);
      }, 2600);
    }
    aendere(propertyId, { kennung: sauber });
  }

  if (laedt && bestand === null) {
    return <div style={{ padding: 22, color: "var(--c-schrift-stiller)" }}>Datenmodell wird geladen.</div>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, padding: "22px 22px 14px", minHeight: 0, flex: 1 }}>
      <Bereichskopf
        titel="Datenmodell"
        kennzahlen={[
          { wert: String(alle.length), label: "Eigenschaften" },
          {
            wert: String(alle.filter((e) => (entwuerfe[e.propertyId]?.typ ?? e.typ) === "document").length),
            label: "davon Dokumente",
          },
        ]}
      />

      {alle.length === 0 ? (
        <Glaskarte style={{ flex: 1 }}>
          <Leerzustand
            titel="Noch kein Datenmodell"
            text={
              "Ein Datenpunkt ist alles, was die DTI später abfragen kann: ein Herstellername, " +
              "eine Seriennummer, ein Datenblatt. Beginne mit einem, oder importiere eine " +
              "Excel-Datei, dann entsteht das Modell aus ihren Zeilen."
            }
            aktion={
              <Knopf
                art="haupt"
                onClick={() => {
                  const name = `NeuerDatenpunkt${String(neue.length + 1)}`;
                  setNeue([...neue, { propertyId: name }]);
                  setKennungEdit(name);
                }}
              >
                Datenpunkt anlegen
              </Knopf>
            }
          />
        </Glaskarte>
      ) : (
        <>
          <Werkzeugleiste>
            <Segmentgruppe
              label="Typ"
              gewaehlt={typfilter}
              setzen={setTypfilter}
              werte={[
                { schluessel: "alle", text: "alle" },
                { schluessel: "prop", text: "PROP" },
                { schluessel: "dok", text: "DOC" },
              ]}
            />
            {/*
              Der Schalter ist im Entwurf in der Logik vorhanden, aber an kein Bedienelement
              gebunden. Ohne Auslöser wirkt er nie, also bekommt er einen.
            */}
            <Kippschalter an={nurBelegt} setzen={setNurBelegt} text="nur belegte" />
            <Suchfeld
              wert={suche}
              setzen={setSuche}
              platzhalter="ID, Name oder Semantic ID suchen"
              breite={{ flex: 1, minWidth: 170, maxWidth: 280 }}
            />
            <div style={{ flex: 1 }} />
            <Aenderungszaehler anzahl={offen} speichern={() => void speichern()} laeuft={speichert} />
          </Werkzeugleiste>

          {fehler !== null && (
            <span role="alert" style={{ color: "var(--c-fehler-text)", fontSize: "var(--t-ui)" }}>
              {fehler} Die Änderungen stehen noch offen.
            </span>
          )}

          <Glaskarte style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
              <div style={{ minWidth: "max-content" }}>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: RASTER,
                    position: "sticky",
                    top: 0,
                    zIndex: 2,
                    background: "var(--c-dialog)",
                    borderBottom: "1px solid var(--glas-rand)",
                  }}
                >
                  {["ID", "Name", "Beschreibung", "Typ", "MLP", "Semantic ID", "Filter"].map((t) => (
                    <span
                      key={t}
                      className="mikro"
                      style={{
                        padding: "11px 14px",
                        opacity: 0.82,
                        borderRight: "1px solid rgb(255 255 255 / 0.055)",
                      }}
                    >
                      {t}
                    </span>
                  ))}
                </div>

                {gefiltert.map((e) => {
                  const ent = entwuerfe[e.propertyId] ?? {};
                  const kennung = ent.kennung ?? e.propertyId;
                  const umbenannt = ent.kennung !== undefined && ent.kennung !== e.propertyId;
                  const typ = ent.typ ?? (e.typ === "document" ? "document" : "property");
                  const mlp = ent.mlp ?? e.mlp;
                  const semantik = ent.semanticIds ?? e.semanticIds;
                  const filter = ent.filter ?? e.filter;
                  const kennungFehler =
                    kennung.length === 0
                      ? "ID muss vergeben werden"
                      : kennung.length > 1000
                        ? "Höchstens 1000 Zeichen"
                        : alle.some((x) => x.propertyId !== e.propertyId && (entwuerfe[x.propertyId]?.kennung ?? x.propertyId) === kennung)
                          ? "ID bereits vergeben"
                          : null;

                  return (
                    <div
                      key={e.propertyId}
                      style={{
                        display: "grid",
                        gridTemplateColumns: RASTER,
                        alignItems: "stretch",
                        borderBottom: "1px solid rgb(255 255 255 / 0.05)",
                        background: umbenannt ? "rgb(247 112 57 / 0.07)" : "transparent",
                      }}
                    >
                      {/* ID */}
                      <div style={{ padding: "11px 14px", display: "flex", flexDirection: "column", gap: 5, borderRight: "1px solid rgb(255 255 255 / 0.055)" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          {kennungEdit === e.propertyId ? (
                            <input
                              ref={(el) => {
                                if (el !== null && kennungFokus.current !== e.propertyId) {
                                  kennungFokus.current = e.propertyId;
                                  el.focus({ preventScroll: true });
                                  el.setSelectionRange(el.value.length, el.value.length);
                                }
                              }}
                              value={kennung}
                              onChange={(ev) => {
                                tippeKennung(e.propertyId, ev.target.value, ev.target);
                              }}
                              onKeyDown={(ev) => {
                                if (ev.key === "Enter" && kennungFehler === null) {
                                  kennungFokus.current = null;
                                  setKennungEdit(null);
                                }
                                if (ev.key === "Escape") {
                                  setEntwuerfe((x) => {
                                    const { [e.propertyId]: alt, ...rest } = x;
                                    const { kennung: _k, ...ohne } = alt ?? {};
                                    return Object.keys(ohne).length > 0
                                      ? { ...rest, [e.propertyId]: ohne }
                                      : rest;
                                  });
                                  kennungFokus.current = null;
                                  setKennungEdit(null);
                                }
                              }}
                              onBlur={() => {
                                // Bei Fehler hält das Feld den Nutzer fest, statt einen
                                // ungültigen Zustand zu übernehmen.
                                if (kennungFehler === null) {
                                  kennungFokus.current = null;
                                  setKennungEdit(null);
                                }
                              }}
                              className="font-mono outline-none"
                              style={{
                                width: "100%",
                                padding: "4px 6px",
                                borderRadius: 3,
                                border: 0,
                                color: "#fff",
                                fontSize: "var(--t-mono)",
                                background: kennungFehler === null ? "rgb(247 112 57 / 0.16)" : "rgb(226 59 78 / 0.2)",
                                boxShadow: `inset 0 0 0 1px ${kennungFehler === null ? "rgb(247 112 57 / 0.7)" : "rgb(226 59 78 / 0.85)"}`,
                              }}
                            />
                          ) : (
                            <span
                              onClick={() => {
                                setKennungEdit(e.propertyId);
                              }}
                              className="font-mono"
                              style={{ fontSize: "var(--t-mono)", wordBreak: "break-all", cursor: "text", flex: 1 }}
                            >
                              {kennung}
                            </span>
                          )}
                          <button
                            onClick={(ev) => {
                              setFrage({
                                anker: ankerVon(ev.currentTarget, 320, 190),
                                titel: "Datenpunkt entfernen",
                                text: `${kennung} wird aus dem Datenmodell entfernt, mit allen Werten in den Assets.`,
                                ja: () => {
                                  setWeg((w) => ({ ...w, [e.propertyId]: true }));
                                },
                              });
                            }}
                            title="Zeile entfernen"
                            className="font-mono"
                            style={{ padding: "2px 5px", borderRadius: 3, border: 0, background: "transparent", color: "rgb(255 255 255 / 0.26)", fontSize: 12 }}
                          >
                            ×
                          </button>
                        </div>

                        {umbenannt && kennungFehler === null && (
                          /*
                           * Es gibt keinen Änderungsverlauf. Diese Warnung ist die einzige
                           * Stelle, an der jemand erfährt, dass auf der DTI-Seite gleich
                           * still ein Feld verschwindet. Sie darf nicht wegfallen.
                           */
                          <div
                            style={{
                              display: "flex",
                              alignItems: "flex-start",
                              gap: 6,
                              padding: "7px 8px",
                              borderRadius: 4,
                              background: "rgb(247 112 57 / 0.14)",
                              border: "1px solid rgb(247 112 57 / 0.5)",
                            }}
                          >
                            <span aria-hidden style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--c-warn)", marginTop: 4, flex: "none" }} />
                            <span style={{ fontSize: "var(--t-ui)", lineHeight: 1.4 }}>
                              Umbenannt von {e.propertyId}. Die DTI hat ihre Zuordnungsregeln auf
                              den alten Datenpunkt gebaut und findet die Eigenschaft nach dem
                              Speichern nicht mehr.
                            </span>
                          </div>
                        )}
                        {kennungFehler !== null && (
                          <span style={{ fontSize: "var(--t-ui)", lineHeight: 1.4, color: "var(--c-fehler-text)" }}>
                            {kennungFehler}
                          </span>
                        )}
                      </div>

                      <Feld
                        wert={ent.name ?? e.name}
                        setzen={(w) => {
                          aendere(e.propertyId, { name: w });
                        }}
                        platzhalter="Name eintragen"
                        gefuellt={(ent.name ?? e.name) !== ""}
                      />
                      <Feld
                        wert={ent.beschreibung ?? e.beschreibung}
                        setzen={(w) => {
                          aendere(e.propertyId, { beschreibung: w });
                        }}
                        platzhalter="Beschreibung eintragen"
                        gefuellt={(ent.beschreibung ?? e.beschreibung) !== ""}
                      />

                      {/* Typ */}
                      <div style={{ padding: "11px 14px", display: "flex", alignItems: "flex-start" }}>
                        <div style={{ display: "inline-flex", gap: 2, padding: 2, borderRadius: 5, border: "1px solid rgb(255 255 255 / 0.15)", background: "rgb(255 255 255 / 0.04)" }}>
                          {(["property", "document"] as const).map((t) => (
                            <button
                              key={t}
                              onClick={() => {
                                aendere(e.propertyId, { typ: t });
                              }}
                              className="mikro"
                              style={{
                                padding: "5px 8px",
                                borderRadius: 3,
                                border: 0,
                                background:
                                  typ !== t
                                    ? "transparent"
                                    : t === "document"
                                      ? "var(--c-dokument)"
                                      : "rgb(255 255 255 / 0.9)",
                                color: typ !== t ? "var(--c-schrift-still)" : t === "document" ? "#fff" : "#071F45",
                              }}
                            >
                              {t === "document" ? "DOC" : "PROP"}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* MLP */}
                      <div style={{ padding: "11px 14px", display: "flex", alignItems: "flex-start" }}>
                        <button
                          onClick={() => {
                            aendere(e.propertyId, { mlp: !mlp });
                          }}
                          title={mlp ? "MultiLanguageProperty, Werte je Sprache" : "Ein Wert, keiner Sprache zugeordnet"}
                          style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 6px", border: 0, borderRadius: 4, background: "transparent", color: mlp ? "#fff" : "var(--c-schrift-still)" }}
                        >
                          <span aria-hidden style={{ position: "relative", width: 26, height: 15, borderRadius: 8, background: mlp ? "var(--c-akzent)" : "rgb(255 255 255 / 0.2)", transition: "background 180ms" }}>
                            <span style={{ position: "absolute", top: 2, left: mlp ? 13 : 2, width: 11, height: 11, borderRadius: "50%", background: "#fff", transition: "left 180ms cubic-bezier(.2,.7,.3,1)" }} />
                          </span>
                          <span className="font-mono" style={{ fontSize: 11 }}>{mlp ? "ja" : "nein"}</span>
                        </button>
                      </div>

                      <Marken
                        werte={semantik}
                        setzen={(w) => {
                          aendere(e.propertyId, { semanticIds: w });
                        }}
                        platzhalter="0173-1#02-AAO677#002"
                      />

                      <Filter
                        filter={filter}
                        setzen={(f) => {
                          aendere(e.propertyId, { filter: f });
                        }}
                      />
                    </div>
                  );
                })}

                <div style={{ display: "flex", alignItems: "center", padding: "10px 14px" }}>
                  <Knopf
                    onClick={() => {
                      const name = `NeuerDatenpunkt${String(alle.length + 1)}`;
                      setNeue([...neue, { propertyId: name }]);
                      setKennungEdit(name);
                    }}
                  >
                    + Datenpunkt
                  </Knopf>
                </div>
              </div>
            </div>
          </Glaskarte>
        </>
      )}

      {warnung !== null && (
        <div
          style={{
            position: "fixed",
            top: warnung.y,
            left: warnung.x,
            zIndex: 9,
            width: 280,
            borderRadius: 6,
            background: "var(--c-dialog)",
            border: "1px solid rgb(247 112 57 / 0.6)",
            boxShadow: "0 12px 32px rgb(4 14 32 / 0.5)",
            padding: "9px 11px",
            display: "flex",
            flexDirection: "column",
            gap: 4,
            pointerEvents: "none",
          }}
        >
          <span className="mikro" style={{ color: "var(--c-warn)", display: "flex", alignItems: "center", gap: 6 }}>
            <span aria-hidden style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--c-warn)" }} />
            Zeichen nicht erlaubt
            <span className="font-mono" style={{ color: "#fff", letterSpacing: 0, textTransform: "none" }}>
              {warnung.zeichen.join(" ")}
            </span>
          </span>
          <span style={{ fontSize: "var(--t-ui)", lineHeight: 1.45, color: "var(--c-schrift-still)" }}>
            Erlaubt sind Buchstaben, Ziffern, Unterstrich und Minus.
          </span>
        </div>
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

function Feld({
  wert,
  setzen,
  platzhalter,
  gefuellt,
}: {
  wert: string;
  setzen: (w: string) => void;
  platzhalter: string;
  gefuellt: boolean;
}) {
  return (
    <div style={{ padding: "11px 14px", borderRight: "1px solid rgb(255 255 255 / 0.055)" }}>
      <input
        value={wert}
        onChange={(e) => {
          setzen(e.target.value);
        }}
        placeholder={platzhalter}
        className="outline-none"
        style={{
          width: "100%",
          padding: "4px 6px",
          margin: "-4px -6px",
          borderRadius: 3,
          border: 0,
          background: gefuellt ? "rgb(0 165 135 / 0.12)" : "transparent",
          color: "#fff",
          fontSize: "var(--t-body)",
        }}
      />
    </div>
  );
}

/** Semantische Kennungen als Marken, nicht als JSON-Feld. */
function Marken({
  werte,
  setzen,
  platzhalter,
}: {
  werte: string[];
  setzen: (w: string[]) => void;
  platzhalter: string;
}) {
  const [neu, setNeu] = useState("");
  return (
    <div style={{ padding: "11px 14px", display: "flex", flexDirection: "column", gap: 6, borderRight: "1px solid rgb(255 255 255 / 0.055)" }}>
      {werte.map((w) => (
        <span
          key={w}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 7,
            padding: "3px 5px 3px 8px",
            borderRadius: 4,
            background: "rgb(255 255 255 / 0.07)",
            border: "1px solid rgb(255 255 255 / 0.14)",
            maxWidth: "100%",
          }}
        >
          <span className="font-mono" style={{ fontSize: 11, wordBreak: "break-all" }}>{w}</span>
          <button
            onClick={() => {
              setzen(werte.filter((x) => x !== w));
            }}
            className="font-mono"
            style={{ padding: "1px 3px", borderRadius: 2, border: 0, background: "transparent", color: "rgb(255 255 255 / 0.4)", fontSize: 11 }}
          >
            ×
          </button>
        </span>
      ))}
      <input
        value={neu}
        onChange={(e) => {
          setNeu(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          const w = neu.trim();
          if (w !== "" && !werte.includes(w)) setzen([...werte, w]);
          setNeu("");
        }}
        placeholder={platzhalter}
        className="font-mono outline-none"
        style={{
          width: "100%",
          padding: "4px 8px",
          borderRadius: 4,
          background: "rgb(255 255 255 / 0.05)",
          border: "1px dashed rgb(255 255 255 / 0.24)",
          color: "#fff",
          fontSize: 11,
        }}
      />
    </div>
  );
}

/** Filter als Schlüsselmarken mit Wertmarken darunter, ausdrücklich **nicht** als JSON. */
function Filter({
  filter,
  setzen,
}: {
  filter: Record<string, string[]>;
  setzen: (f: Record<string, string[]>) => void;
}) {
  const [neuerSchluessel, setNeuerSchluessel] = useState<string | null>(null);
  const [neuerWert, setNeuerWert] = useState<{ schluessel: string; text: string } | null>(null);

  return (
    <div style={{ padding: "11px 14px", display: "flex", flexDirection: "column", gap: 9 }}>
      {Object.entries(filter).map(([schluessel, werte]) => (
        <div key={schluessel} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "2px 4px 2px 7px", borderRadius: 3, background: "rgb(0 165 135 / 0.18)", border: "1px solid rgb(0 165 135 / 0.55)", alignSelf: "flex-start" }}>
            <span className="mikro" style={{ color: "var(--c-akzent-hell)" }}>{schluessel}</span>
            <button
              onClick={() => {
                const { [schluessel]: _weg, ...rest } = filter;
                setzen(rest);
              }}
              title="Schlüssel entfernen"
              className="font-mono"
              style={{ padding: 0, border: 0, background: "transparent", color: "rgb(255 255 255 / 0.35)", fontSize: 10 }}
            >
              ×
            </button>
          </span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {werte.map((w) => (
              <span key={w} style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "2px 4px 2px 7px", borderRadius: 3, background: "var(--c-filterwert)", border: "1px solid var(--c-filterwert-rand)" }}>
                <span className="font-mono" style={{ fontSize: 11 }}>{w}</span>
                <button
                  onClick={() => {
                    setzen({ ...filter, [schluessel]: werte.filter((x) => x !== w) });
                  }}
                  className="font-mono"
                  style={{ padding: 0, border: 0, background: "transparent", color: "rgb(255 255 255 / 0.32)", fontSize: 10 }}
                >
                  ×
                </button>
              </span>
            ))}
            {neuerWert?.schluessel === schluessel ? (
              <input
                autoFocus
                value={neuerWert.text}
                onChange={(e) => {
                  setNeuerWert({ schluessel, text: e.target.value });
                }}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  const w = neuerWert.text.trim();
                  if (w !== "" && !werte.includes(w)) setzen({ ...filter, [schluessel]: [...werte, w] });
                  setNeuerWert(null);
                }}
                onBlur={() => {
                  setNeuerWert(null);
                }}
                placeholder="Wert, Enter"
                className="font-mono outline-none"
                style={{ width: 96, padding: "3px 7px", borderRadius: 3, border: 0, background: "var(--c-filterwert)", boxShadow: "inset 0 0 0 1px rgb(226 183 228 / 0.7)", color: "#fff", fontSize: 11 }}
              />
            ) : (
              <button
                onClick={() => {
                  setNeuerWert({ schluessel, text: "" });
                }}
                className="mikro"
                style={{ padding: "3px 7px", borderRadius: 3, border: "1px solid rgb(226 183 228 / 0.4)", background: "transparent", color: "rgb(226 183 228 / 0.8)" }}
              >
                Wert
              </button>
            )}
          </div>
        </div>
      ))}

      {neuerSchluessel === null ? (
        <button
          onClick={() => {
            setNeuerSchluessel("");
          }}
          className="mikro"
          style={{ alignSelf: "flex-start", padding: "4px 8px", borderRadius: 3, border: "1px solid rgb(0 165 135 / 0.5)", background: "transparent", color: "var(--c-akzent-hell)" }}
        >
          Schlüssel
        </button>
      ) : (
        <input
          autoFocus
          value={neuerSchluessel}
          onChange={(e) => {
            setNeuerSchluessel(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            const s = neuerSchluessel.trim();
            if (s !== "" && filter[s] === undefined) setzen({ ...filter, [s]: [] });
            setNeuerSchluessel(null);
          }}
          onBlur={() => {
            setNeuerSchluessel(null);
          }}
          placeholder="Schlüssel, Enter"
          className="font-mono outline-none"
          style={{ width: 126, padding: "4px 8px", borderRadius: 3, border: 0, background: "rgb(0 165 135 / 0.16)", boxShadow: "inset 0 0 0 1px rgb(0 165 135 / 0.7)", color: "#fff", fontSize: 11 }}
        />
      )}
    </div>
  );
}
