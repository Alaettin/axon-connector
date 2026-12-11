import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useOutletContext } from "react-router";
import { api, apiUpload, ApiError } from "@/api/client";
import {
  Bereichskopf,
  Bestaetigung,
  Glaskarte,
  Kippschalter,
  Knopf,
  Kreuz,
  Ladeanzeige,
  Leerzustand,
  Suchfeld,
  ankerVon,
} from "@/bausteine/Bausteine";
import { groesseLesbar } from "@/lib/utils";
import type { BereichKontext } from "@/daten/kontext";
import type { DateiEintrag } from "@/daten/typen";

/**
 * Der Bereich Dokumente: Liste links, Dateiblatt rechts.
 *
 * Rechts stehen genau die vier Dinge, die der Entwurf zeigt: Vorschau, Dateiname, MIME-Typ
 * und Größe (`Dokumente.dc.html:131-152`).
 *
 * **Der Abholweg stand hier bis zum 12.08.2026 und ist bewusst weg.** Er war eine reine
 * Beschreibung: drei Karten, keine davon anklickbar, die erklärten, welcher Weg für diese
 * Datei zulässig wäre. Verbindlich ist die Regel ohnehin an einer anderen Stelle, nämlich in
 * `services/pruefungen.ts` (`pruefeWeg`), und gesetzt wird der Weg je Zuordnung im Raster.
 * Eine zweite, unverbindliche Fassung derselben Regel ist keine Hilfe, sondern eine, die
 * irgendwann von der ersten abweicht.
 */

type Zuordnung = { itemId: string; propertyId: string; sprache: string };

/**
 * Wo eine Datei zugeordnet ist, eigens gefragt.
 *
 * Bis zum 11.12.2026 stand die Liste aus `bestand.werte`, und dafür lud der Rahmen jeden Wert
 * jedes Assets. Jetzt ein schmaler Aufruf je gewählter Datei. Er läuft neu, wenn die Dateiliste
 * nachgeladen wurde, denn dann kann sich auch eine Zuordnung geändert haben.
 *
 * Eine ältere Antwort darf eine neuere nicht überschreiben: wer schnell durch die Liste klickt,
 * sähe sonst die Zuordnungen der vorletzten Datei unter dem Namen der letzten.
 */
function useZuordnungen(
  konnektorId: string,
  dateiId: string | undefined,
  dateiliste: unknown,
): Zuordnung[] | null {
  const [stand, setStand] = useState<{ dateiId: string; liste: Zuordnung[] } | null>(null);
  useEffect(() => {
    if (dateiId === undefined) return;
    let gueltig = true;
    api<{ zuordnungen: Zuordnung[] }>(
      `/api/konnektoren/${konnektorId}/dateien/${encodeURIComponent(dateiId)}/zuordnungen`,
    )
      .then((antwort) => {
        if (gueltig) setStand({ dateiId, liste: antwort.zuordnungen });
      })
      .catch(() => {
        // Die Liste ist eine Auskunft neben der Datei. Fehlt sie, bleibt der Leerzustand,
        // und die Kennzahl der Zuordnungen in der Dateiliste stimmt trotzdem.
        if (gueltig) setStand({ dateiId, liste: [] });
      });
    return () => {
      gueltig = false;
    };
  }, [konnektorId, dateiId, dateiliste]);
  /*
   * Nur die Antwort zur gewählten Datei zählt, nie die einer vorher gewählten. `null` heißt
   * „noch nicht da" und ist etwas anderes als eine leere Liste: sonst behauptete der
   * Leerzustand „nirgends zugeordnet", bis die Antwort kommt.
   */
  if (dateiId === undefined) return [];
  return stand !== null && stand.dateiId === dateiId ? stand.liste : null;
}

export function Dokumente() {
  const { t } = useTranslation();
  const { konnektor, dateien: geladen0, neuLaden } = useOutletContext<BereichKontext>();
  const dateien = geladen0 ?? [];
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  const [suche, setSuche] = useState("");
  const [nurOhne, setNurOhne] = useState(false);
  const [frage, setFrage] = useState<{ anker: { x: number; y: number }; datei: DateiEintrag } | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  /*
   * `null` heißt „noch nicht gefragt". Ohne diesen dritten Zustand ist eine leere Liste vor
   * der ersten Antwort von einem wirklich leeren Bestand nicht zu unterscheiden, und der
   * Leerzustand behauptet dann etwas Falsches über etwas, das gleich dasteht.
   */
  const geladen = geladen0 !== null;
  const [gross, setGross] = useState<DateiEintrag | null>(null);
  const feld = useRef<HTMLInputElement>(null);

  /**
   * Dateien hochladen und die letzte davon anzeigen.
   *
   * **Die neue Datei wird ausgewählt.** Ohne das blieb `gewaehlt` auf der vorher angeklickten
   * stehen, das Dateiblatt rechts zeigte weiter die alte, und weil die Liste nach Namen
   * sortiert ist, rutschte die neue Zeile irgendwo in eine gescrollte Liste. Für den Nutzer
   * sah das aus, als sei nichts passiert; erst ein zweiter Klick zeigte die Datei.
   *
   * Die Filter werden dabei zurückgesetzt, wenn sie die neue Datei ausblenden würden. Eine
   * Datei hochzuladen und sie danach wegen einer Sucheingabe von vorhin nicht zu sehen, ist
   * derselbe Fehler noch einmal.
   */
  async function hochladen(liste: File[]) {
    setFehler(null);
    const gescheitert: string[] = [];
    let zuletzt: string | null = null;
    for (const datei of liste) {
      const form = new FormData();
      form.append("datei", datei);
      try {
        const angelegt = await apiUpload<{ id: string }>(
          `/api/konnektoren/${konnektor.id}/dateien`,
          form,
        );
        zuletzt = angelegt.id;
      } catch (ursache) {
        // Gesammelt, nicht überschrieben: bei fünf Dateien gewann sonst der letzte Fehler.
        gescheitert.push(
          `${datei.name} (${ursache instanceof ApiError ? ursache.text : t("dokumente.fehlerHochladen")})`,
        );
      }
    }
    if (gescheitert.length > 0) {
      setFehler(t("dokumente.fehlerHochladenListe", { dateien: gescheitert.join(", ") }));
    }
    if (zuletzt !== null) {
      setGewaehlt(zuletzt);
      setSuche("");
      setNurOhne(false);
    }
    await neuLaden(true);
  }

  const gefiltert = dateien.filter(
    (d) =>
      (suche.trim() === "" || d.name.toLowerCase().includes(suche.trim().toLowerCase())) &&
      (!nurOhne || d.zuordnungen === 0),
  );
  const aktiv = dateien.find((d) => d.id === gewaehlt) ?? gefiltert[0];
  /*
   * **Gezählt wird, was fehlt, nicht was da ist.** Eine hochgeladene Datei ohne Zuordnung
   * liefert die DTI nirgends aus: sie liegt auf dem Volume und tut nichts. Die Zahl der
   * zugeordneten Dateien beantwortet die Frage nicht, ob noch etwas offen ist, die Gegenzahl
   * schon. Solange nichts offen ist, steht die beruhigende Zahl da.
   */
  const ohneZuordnung = dateien.filter((d) => d.zuordnungen === 0).length;

  /*
   * Die Endung schlägt den Header. Beim Hochladen meldet der Browser für CAD-Dateien nichts,
   * und ein Speicher liefert dann `application/octet-stream`; eine Endungstabelle dahinter
   * liefe ins Leere. Der Server leitet bereits so ab, hier wird es nur gezeigt.
   */
  const endung = aktiv === undefined ? "" : `.${aktiv.name.split(".").pop() ?? ""}`;
  const zuordnungen = useZuordnungen(konnektor.id, aktiv?.id, geladen0);
  const istBild = aktiv !== undefined && aktiv.mimeType.startsWith("image/") && !aktiv.mimeType.startsWith("image/vnd.");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, padding: "22px 22px 14px", minHeight: 0, flex: 1 }}>
      <Bereichskopf
        titel={t("dokumente.titel")}
        kennzahlen={[
          { wert: String(dateien.length), label: t("dokumente.dateien") },
          ohneZuordnung > 0
            ? {
                wert: String(ohneZuordnung),
                label: t("dokumente.ohneZuordnung"),
                farbe: "var(--c-warn)",
              }
            : {
                wert: String(dateien.length - ohneZuordnung),
                label: t("dokumente.zugeordnet"),
                farbe: "var(--c-akzent)",
              },
        ]}
      />

      {fehler !== null && (
        <span role="alert" style={{ color: "var(--c-fehler-text)", fontSize: "var(--t-ui)" }}>{fehler}</span>
      )}

      {!geladen ? (
        <Glaskarte style={{ flex: 1 }}>
          <Ladeanzeige text={t("dokumente.laedt")} />
        </Glaskarte>
      ) : dateien.length === 0 ? (
        <Glaskarte style={{ flex: 1 }}>
          <Leerzustand
            titel={t("dokumente.leerTitel")}
            text={t("dokumente.leerText")}
            aktion={
              <Knopf art="haupt" onClick={() => feld.current?.click()}>
                {t("dokumente.dateienWaehlen")}
              </Knopf>
            }
          />
          <input
            ref={feld}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              /*
               * Erst die Dateien herausnehmen, dann zurücksetzen. `value = ""` leert die
               * `FileList` **an Ort und Stelle**; eine Referenz darauf, die vorher genommen
               * wurde, ist danach leer, und der Upload geht nicht einmal hinaus. Das
               * Zuruecksetzen selbst muss sein, sonst feuert dieselbe Datei beim zweiten Mal
               * kein Ereignis.
               */
              const gewaehlte = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (gewaehlte.length > 0) void hochladen(gewaehlte);
            }}
          />
        </Glaskarte>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "320px minmax(560px,1fr)", gap: 14, flex: 1, minHeight: 0 }}>
          <Glaskarte style={{ display: "flex", flexDirection: "column", overflow: "hidden", minHeight: 0 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "11px 12px", borderBottom: "1px solid var(--glas-rand)" }}>
              <Suchfeld wert={suche} setzen={setSuche} platzhalter={t("dokumente.suchen")} breite={{ flex: 1, minWidth: 120 }} />
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "6px 10px",
                  borderRadius: "var(--radius-knopf)",
                  border: "1px solid var(--glas-rand)",
                  color: "var(--c-schrift-still)",
                  cursor: "pointer",
                  fontSize: "var(--t-ui)",
                }}
              >
                <span style={{ fontSize: 13, fontWeight: 600 }}>+</span> {t("dokumente.datei")}
                <input
                  type="file"
                  multiple
                  hidden
                  onChange={(e) => {
                    // Siehe den Kommentar am Wähler des Leerzustands.
                    const gewaehlte = Array.from(e.target.files ?? []);
                    e.target.value = "";
                    if (gewaehlte.length > 0) void hochladen(gewaehlte);
                  }}
                />
              </label>
              {/*
                Bei zweihundert Dateien ist eine Markierung an der Zeile nicht auffindbar: man
                müsste die ganze Liste durchsehen, um zu wissen, ob noch etwas offen ist.
              */}
              <Kippschalter an={nurOhne} setzen={setNurOhne} text={t("dokumente.nurOhneZuordnung")} />
            </div>

            <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
              {gefiltert.map((d) => (
                <div
                  key={d.id}
                  onClick={() => {
                    setGewaehlt(d.id);
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 11,
                    padding: "10px 12px",
                    borderBottom: "1px solid rgb(255 255 255 / 0.05)",
                    cursor: "pointer",
                    background: d.id === aktiv?.id ? "rgb(0 165 135 / 0.16)" : "transparent",
                    boxShadow: d.id === aktiv?.id ? "inset 2px 0 0 0 var(--c-akzent)" : "none",
                  }}
                >
                  {/*
                    Der Punkt steht **vor** dem Namen und nicht als Zusatz dahinter: er trägt
                    die Aussage der Zeile, nicht eine Verzierung.
                  */}
                  {d.zuordnungen === 0 && (
                    <span
                      aria-hidden
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: "50%",
                        flex: "none",
                        marginLeft: -4,
                        background: "var(--c-warn)",
                      }}
                    />
                  )}
                  <span style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}>
                    <span className="font-mono" style={{ fontSize: "var(--t-mono)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {d.name}
                    </span>
                    <span className="mikro" style={d.zuordnungen === 0 ? { color: "var(--c-warn-text)" } : undefined}>
                      {d.zuordnungen === 0 ? t("dokumente.ohneZuordnung") : d.mimeType}
                    </span>
                  </span>
                  <span className="font-mono" style={{ fontSize: 10, opacity: 0.64 }}>
                    {groesseLesbar(d.groesse)}
                  </span>
                  <Kreuz
                    titel={t("dokumente.entfernenTitel")}
                    onClick={(el) => {
                      setFrage({ anker: ankerVon(el, 320, 190), datei: d });
                    }}
                  />
                </div>
              ))}
            </div>
          </Glaskarte>

          <Glaskarte style={{ minHeight: 0, overflow: "auto" }}>
            {aktiv === undefined ? (
              <Leerzustand
                titel={t("dokumente.keineGewaehlt")}
                text={t("dokumente.keineGewaehltText")}
              />
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 20, padding: "20px 22px 24px" }}>
                <div style={{ display: "flex", alignItems: "flex-start", flexWrap: "wrap", gap: 20 }}>
                  <div
                    style={{
                      width: 300,
                      height: 220,
                      borderRadius: "var(--radius-feld)",
                      border: "1px solid rgb(255 255 255 / 0.24)",
                      overflow: "hidden",
                      display: "grid",
                      placeItems: "center",
                      background: istBild
                        ? "rgb(0 0 0 / 0.2)"
                        : "repeating-linear-gradient(135deg, rgb(255 255 255 / 0.16) 0 3px, transparent 3px 6px)",
                    }}
                  >
                    {istBild && (
                      /*
                       * Der Entwurf zeigt hier immer nur die Schraffur, auch bei Bildern.
                       * Eine Vorschau, die nie etwas vorzeigt, ist keine.
                       *
                       * 300 x 220 reichen, um eine Datei wiederzuerkennen, nicht um zu
                       * prüfen, ob das richtige Bild zugeordnet ist. Deshalb der Klick auf
                       * die große Ansicht; die Lupe erscheint beim Überfahren, damit die
                       * Vorschau selbst ruhig bleibt.
                       */
                      <Vorschau
                        quelle={`/api/konnektoren/${konnektor.id}/dateien/${aktiv.id}`}
                        name={aktiv.name}
                        titel={t("dokumente.gross")}
                        oeffnen={() => {
                          setGross(aktiv);
                        }}
                      />
                    )}
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: 1, minWidth: 240 }}>
                    <Angabe label={t("dokumente.dateiname")} wert={aktiv.name} mono />
                    <Angabe label={t("dokumente.mimeTyp", { endung })} wert={aktiv.mimeType} mono />
                    <Angabe label={t("dokumente.groesse")} wert={groesseLesbar(aktiv.groesse)} mono />

                    {/*
                      Herunterladen als Verweis und nicht als Knopf mit `fetch`: der Browser
                      kennt seinen Downloadordner, und `download` nimmt den Dateinamen aus
                      dem Bestand statt der Kennung aus der Adresse.
                    */}
                    <a
                      href={`/api/konnektoren/${konnektor.id}/dateien/${aktiv.id}`}
                      download={aktiv.name}
                      style={{
                        alignSelf: "flex-start",
                        marginTop: 4,
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "8px 13px",
                        borderRadius: "var(--radius-knopf)",
                        border: "1px solid var(--glas-rand)",
                        background: "rgb(255 255 255 / 0.04)",
                        color: "var(--c-schrift-still)",
                        fontSize: "var(--t-ui)",
                        textDecoration: "none",
                      }}
                    >
                      <svg
                        aria-hidden
                        viewBox="0 0 14 14"
                        width="13"
                        height="13"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M7 1.6v7.2M4.2 6l2.8 2.8L9.8 6M1.8 11.2h10.4" />
                      </svg>
                      {t("dokumente.herunterladen")}
                    </a>
                  </div>
                </div>

                {/*
                  Wohin diese Datei zugeordnet ist.
                  Die Kennzahl oben sagt nur **wie viele**; wer eine Datei ersetzen oder
                  entfernen will, muss wissen **wo**. Die Zeilen kommen aus einem eigenen,
                  schmalen Aufruf, siehe `useZuordnungen`.
                */}
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <span className="mikro">{t("dokumente.zuordnungen")}</span>
                  {zuordnungen === null ? (
                    <span
                      style={{ fontSize: "var(--t-ui)", lineHeight: 1.5, color: "var(--c-schrift-still)" }}
                    >
                      {t("dokumente.zuordnungenLaedt")}
                    </span>
                  ) : zuordnungen.length === 0 ? (
                    <span
                      style={{
                        fontSize: "var(--t-ui)",
                        lineHeight: 1.5,
                        color: "var(--c-schrift-still)",
                        maxWidth: "70ch",
                        textWrap: "pretty",
                      }}
                    >
                      {t("dokumente.zuordnungenLeer")}
                    </span>
                  ) : (
                    <div
                      style={{
                        borderRadius: "var(--radius-feld)",
                        border: "1px solid var(--glas-rand)",
                        overflow: "hidden",
                      }}
                    >
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "minmax(180px,1fr) minmax(180px,1fr) 88px",
                          background: "rgb(255 255 255 / 0.04)",
                          borderBottom: "1px solid var(--glas-rand)",
                        }}
                      >
                        <span className="mikro" style={{ padding: "9px 12px" }}>
                          {t("dokumente.spalteAsset")}
                        </span>
                        <span className="mikro" style={{ padding: "9px 12px" }}>
                          {t("dokumente.spalteDatenpunkt")}
                        </span>
                        <span className="mikro" style={{ padding: "9px 12px" }}>
                          {t("dokumente.spalteSprache")}
                        </span>
                      </div>
                      {zuordnungen.map((z) => (
                        <div
                          key={`${z.itemId}|${z.propertyId}|${z.sprache}`}
                          style={{
                            display: "grid",
                            gridTemplateColumns: "minmax(180px,1fr) minmax(180px,1fr) 88px",
                            borderBottom: "1px solid rgb(255 255 255 / 0.05)",
                          }}
                        >
                          <span
                            className="font-mono"
                            style={{ padding: "9px 12px", fontSize: "var(--t-mono)", wordBreak: "break-all" }}
                          >
                            {z.itemId}
                          </span>
                          <span
                            className="font-mono"
                            style={{ padding: "9px 12px", fontSize: "var(--t-mono)", wordBreak: "break-all" }}
                          >
                            {z.propertyId}
                          </span>
                          <span
                            className="font-mono"
                            style={{ padding: "9px 12px", fontSize: "var(--t-mono)", opacity: 0.7 }}
                          >
                            {z.sprache === "" ? t("dokumente.ohneSprache") : z.sprache.toUpperCase()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

              </div>
            )}
          </Glaskarte>
        </div>
      )}

      {gross !== null && (
        <Grossansicht
          quelle={`/api/konnektoren/${konnektor.id}/dateien/${gross.id}`}
          name={gross.name}
          schliessenTitel={t("dokumente.schliessen")}
          schliessen={() => {
            setGross(null);
          }}
        />
      )}

      {frage !== null && (
        <Bestaetigung
          anker={frage.anker}
          titel={t("dokumente.entfernenTitel")}
          text={t("dokumente.entfernenText", { name: frage.datei.name })}
          ja={() => {
            void (async () => {
              await api(`/api/konnektoren/${konnektor.id}/dateien/${frage.datei.id}`, {
                method: "DELETE",
              });
              setFrage(null);
              setGewaehlt(null);
              await neuLaden(true);
            })();
          }}
          abbrechen={() => {
            setFrage(null);
          }}
        />
      )}
    </div>
  );
}

function Angabe({ label, wert, mono = false }: { label: string; wert: string; mono?: boolean }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <span className="mikro" style={{ overflowWrap: "anywhere" }}>{label}</span>
      <span className={mono ? "font-mono" : undefined} style={{ fontSize: mono ? 14 : "var(--t-body)" }}>
        {wert}
      </span>
    </div>
  );
}

/**
 * Die Bildvorschau: ruhig, bis die Maus darüber liegt, dann eine Lupe.
 *
 * Die Lupe erscheint erst beim Überfahren, weil sie sonst dauerhaft im Bild läge, und das
 * Bild ist hier die Hauptsache. Ein Klick öffnet die große Ansicht.
 */
function Vorschau({
  quelle,
  name,
  titel,
  oeffnen,
}: {
  quelle: string;
  name: string;
  titel: string;
  oeffnen: () => void;
}) {
  const [ueber, setUeber] = useState(false);
  return (
    <button
      onClick={oeffnen}
      onMouseEnter={() => {
        setUeber(true);
      }}
      onMouseLeave={() => {
        setUeber(false);
      }}
      title={titel}
      aria-label={titel}
      style={{
        position: "relative",
        display: "grid",
        placeItems: "center",
        width: "100%",
        height: "100%",
        padding: 0,
        border: 0,
        background: "transparent",
        cursor: "zoom-in",
      }}
    >
      <img src={quelle} alt={name} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
      <span
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          display: "grid",
          placeItems: "center",
          background: ueber ? "rgb(4 14 32 / 0.45)" : "transparent",
          opacity: ueber ? 1 : 0,
          transition: "opacity 130ms, background 130ms",
        }}
      >
        <span
          style={{
            display: "grid",
            placeItems: "center",
            width: 40,
            height: 40,
            borderRadius: "50%",
            background: "rgb(7 31 69 / 0.8)",
            border: "1px solid rgb(255 255 255 / 0.35)",
          }}
        >
          <svg
            viewBox="0 0 18 18"
            width="18"
            height="18"
            fill="none"
            stroke="#fff"
            strokeWidth="1.5"
            strokeLinecap="round"
          >
            <circle cx="7.6" cy="7.6" r="5.2" />
            <path d="M11.4 11.4 15.6 15.6M5.4 7.6h4.4M7.6 5.4v4.4" />
          </svg>
        </span>
      </span>
    </button>
  );
}

/**
 * Die große Ansicht eines Bildes.
 *
 * Sie füllt das Fenster, statt in einem Kasten fester Größe zu sitzen: der Zweck ist, ein
 * Detail zu erkennen, und dafür zählt jeder Pixel. Escape und ein Klick daneben schließen;
 * ein Fenster, das nur ein Kreuz wieder loswird, hält die Tastatur auf.
 */
function Grossansicht({
  quelle,
  name,
  schliessenTitel,
  schliessen,
}: {
  quelle: string;
  name: string;
  schliessenTitel: string;
  schliessen: () => void;
}) {
  const [ueber, setUeber] = useState(false);

  useEffect(() => {
    const beiTaste = (e: KeyboardEvent) => {
      if (e.key === "Escape") schliessen();
    };
    window.addEventListener("keydown", beiTaste);
    return () => {
      window.removeEventListener("keydown", beiTaste);
    };
  }, [schliessen]);

  return (
    <div
      onClick={schliessen}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 11,
        background: "rgb(4 14 32 / 0.86)",
        display: "grid",
        placeItems: "center",
        padding: 48,
      }}
    >
      <img
        onClick={(e) => {
          e.stopPropagation();
        }}
        src={quelle}
        alt={name}
        style={{
          maxWidth: "100%",
          maxHeight: "100%",
          objectFit: "contain",
          borderRadius: 6,
          boxShadow: "0 30px 90px rgb(2 10 26 / 0.7)",
        }}
      />
      <span
        className="font-mono"
        style={{
          position: "fixed",
          left: 0,
          right: 0,
          bottom: 40,
          textAlign: "center",
          fontSize: "var(--t-mono)",
          color: "rgb(255 255 255 / 0.7)",
        }}
      >
        {name}
      </span>
      <button
        onClick={schliessen}
        onMouseEnter={() => {
          setUeber(true);
        }}
        onMouseLeave={() => {
          setUeber(false);
        }}
        title={schliessenTitel}
        aria-label={schliessenTitel}
        style={{
          position: "fixed",
          top: 22,
          right: 26,
          width: 34,
          height: 34,
          display: "grid",
          placeItems: "center",
          borderRadius: 6,
          border: `1px solid ${ueber ? "rgb(255 255 255 / 0.45)" : "rgb(255 255 255 / 0.2)"}`,
          background: ueber ? "rgb(255 255 255 / 0.12)" : "transparent",
          color: ueber ? "#fff" : "rgb(255 255 255 / 0.6)",
          fontSize: 17,
          lineHeight: 1,
          cursor: "pointer",
          transition: "background 130ms, color 130ms, border-color 130ms",
        }}
      >
        ×
      </button>
    </div>
  );
}
