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
import { Menue } from "@/bausteine/Ziehen";
import { groesseLesbar } from "@/lib/utils";
import type { BereichKontext } from "@/daten/kontext";
import type { DateiEintrag } from "@/daten/typen";

/**
 * Der Bereich Dokumente: Kacheln mit Vorschau, rechts das Dateiblatt der gewählten Datei.
 *
 * Seit dem 11.12.2026 Kacheln statt einer Namensliste: Bilder erkennt man am Bild, alles andere
 * am Dateityp. Dateien lassen sich auf die ganze Seite ziehen; jede bekommt beim Hochladen eine
 * eigene Kachel mit ihrem Stand, ein Fehler steht an der Datei, die ihn hat.
 *
 * **Kein Abholweg hier** (seit dem 12.08.2026): verbindlich ist die Regel in
 * `services/pruefungen.ts` (`pruefeWeg`), gesetzt wird der Weg je Zuordnung im Raster.
 */

type Zuordnung = { itemId: string; propertyId: string; sprache: string };

/**
 * Wo eine Datei zugeordnet ist, eigens gefragt.
 *
 * Ein schmaler Aufruf je gewählter Datei statt aller Werte aller Assets. Er läuft neu, wenn die
 * Dateiliste nachgeladen wurde, denn dann kann sich auch eine Zuordnung geändert haben.
 *
 * Eine ältere Antwort darf eine neuere nicht überschreiben: wer schnell durch die Kacheln
 * klickt, sähe sonst die Zuordnungen der vorletzten Datei unter dem Namen der letzten.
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
        // und die Zahl der Zuordnungen an der Kachel stimmt trotzdem.
        if (gueltig) setStand({ dateiId, liste: [] });
      });
    return () => {
      gueltig = false;
    };
  }, [konnektorId, dateiId, dateiliste]);
  /*
   * Nur die Antwort zur gewählten Datei zählt. `null` heißt „noch nicht da" und ist etwas
   * anderes als eine leere Liste: sonst behauptete der Leerzustand „nirgends zugeordnet", bis
   * die Antwort kommt.
   */
  if (dateiId === undefined) return [];
  return stand !== null && stand.dateiId === dateiId ? stand.liste : null;
}

/** Eine Datei auf dem Weg nach oben. Sie verschwindet, sobald die Dateiliste sie kennt. */
interface Hochladung {
  schluessel: string;
  name: string;
  stand: "laeuft" | "fertig" | "fehler";
  fehler?: string;
}

/**
 * Was der Browser selbst als Bild zeigen kann. `image/tiff` oder `image/vnd.dwg` gelten als
 * Bild, ein `<img>` zeigt davon aber nichts; dort steht das Dateisymbol.
 */
const ZEIGBAR = /^image\/(png|jpeg|gif|webp|svg\+xml|avif|bmp)$/;

/** Die Gruppe einer Datei nach ihrer Endung, für Farbe und Beschriftung des Symbols. */
function dateiart(name: string): { kuerzel: string; farbe: string } {
  const endung = name.includes(".") ? (name.split(".").pop() ?? "").toLowerCase() : "";
  const kuerzel = endung === "" ? "?" : endung.slice(0, 4).toUpperCase();
  if (endung === "pdf") return { kuerzel, farbe: "#c24e1e" };
  if (["dwg", "dxf", "step", "stp", "igs", "iges", "stl", "eplan", "edz"].includes(endung))
    return { kuerzel, farbe: "var(--c-core)" };
  if (["zip", "7z", "rar", "gz", "tar", "aasx"].includes(endung))
    return { kuerzel, farbe: "var(--c-dokument)" };
  if (["xlsx", "xls", "csv"].includes(endung)) return { kuerzel, farbe: "var(--c-akzent-hell)" };
  return { kuerzel, farbe: "var(--c-schrift-stiller)" };
}

function Dateisymbol({ name, gross = false }: { name: string; gross?: boolean }) {
  const { kuerzel, farbe } = dateiart(name);
  const b = gross ? 72 : 46;
  return (
    <span aria-hidden className="dateisymbol" style={{ width: b, height: b * 1.25 }}>
      <svg viewBox="0 0 40 50" width={b} height={b * 1.25} fill="none">
        <path d="M5 1.5h21l9 9v38H5z" fill="#fff" stroke="var(--c-rand-feld)" strokeWidth="1.5" />
        <path d="M26 1.5v9h9" stroke="var(--c-rand-feld)" strokeWidth="1.5" />
      </svg>
      <span className="dateisymbol-marke" style={{ background: farbe, fontSize: gross ? 12 : 9.5 }}>
        {kuerzel}
      </span>
    </span>
  );
}

function herunterladen(quelle: string, name: string) {
  // Ein Verweis mit `download`: der Browser kennt seinen Downloadordner, und der Dateiname
  // kommt aus dem Bestand statt aus der Kennung in der Adresse.
  const a = document.createElement("a");
  a.href = quelle;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function Dokumente() {
  const { t } = useTranslation();
  const { konnektor, dateien: geladen0, neuLaden } = useOutletContext<BereichKontext>();
  const dateien = geladen0 ?? [];
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  const [suche, setSuche] = useState("");
  const [nurOhne, setNurOhne] = useState(false);
  const [frage, setFrage] = useState<{ anker: { x: number; y: number }; datei: DateiEintrag } | null>(null);
  const [hochladungen, setHochladungen] = useState<Hochladung[]>([]);
  const [ziehtDateien, setZiehtDateien] = useState(false);
  /*
   * `dragenter` und `dragleave` feuern an jedem Kindelement. Gezählt wird die Tiefe, sonst
   * flackert die Ablageschicht bei jeder Kachel, über die die Maus fährt.
   */
  const tiefe = useRef(0);
  /*
   * `null` heißt „noch nicht gefragt". Ohne diesen dritten Zustand ist eine leere Liste vor
   * der ersten Antwort von einem wirklich leeren Bestand nicht zu unterscheiden.
   */
  const geladen = geladen0 !== null;
  const [gross, setGross] = useState<DateiEintrag | null>(null);
  const feld = useRef<HTMLInputElement>(null);
  const quelle = (d: DateiEintrag) => `/api/konnektoren/${konnektor.id}/dateien/${d.id}`;

  /*
   * Eine Datei, die neben der Seite losgelassen wird (Kopfzeile, Reiter), öffnet der Browser
   * sonst an Stelle der Anwendung, und ungespeicherte Arbeit ist weg.
   */
  useEffect(() => {
    const abfangen = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files") === true) e.preventDefault();
    };
    window.addEventListener("dragover", abfangen);
    window.addEventListener("drop", abfangen);
    return () => {
      window.removeEventListener("dragover", abfangen);
      window.removeEventListener("drop", abfangen);
    };
  }, []);

  /**
   * Dateien hochladen, eine nach der anderen, und die letzte gelungene anzeigen.
   *
   * **Die neue Datei wird ausgewählt**, und Filter, die sie ausblenden würden, werden
   * zurückgesetzt: eine Datei hochzuladen und sie danach nicht zu sehen, sieht aus, als sei
   * nichts passiert.
   */
  async function hochladen(liste: File[]) {
    const neu = liste.map((datei, i) => ({
      datei,
      schluessel: `${String(Date.now())}-${String(i)}-${datei.name}`,
    }));
    setHochladungen((h) => [
      ...h.filter((x) => x.stand !== "fertig"),
      ...neu.map(({ datei, schluessel }) => ({ schluessel, name: datei.name, stand: "laeuft" as const })),
    ]);
    let zuletzt: string | null = null;
    for (const { datei, schluessel } of neu) {
      const form = new FormData();
      form.append("datei", datei);
      try {
        const angelegt = await apiUpload<{ id: string }>(`/api/konnektoren/${konnektor.id}/dateien`, form);
        zuletzt = angelegt.id;
        setHochladungen((h) => h.map((x) => (x.schluessel === schluessel ? { ...x, stand: "fertig" } : x)));
      } catch (ursache) {
        const fehler = ursache instanceof ApiError ? ursache.text : t("dokumente.fehlerHochladen");
        setHochladungen((h) => h.map((x) => (x.schluessel === schluessel ? { ...x, stand: "fehler", fehler } : x)));
      }
    }
    if (zuletzt !== null) {
      setGewaehlt(zuletzt);
      setSuche("");
      setNurOhne(false);
    }
    await neuLaden(true);
    // Erst jetzt kennt die Dateiliste die neuen Dateien; vorher verschwände die Kachel kurz.
    setHochladungen((h) => h.filter((x) => x.stand !== "fertig"));
  }

  const hatDateien = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");

  const gefiltert = dateien.filter(
    (d) =>
      (suche.trim() === "" || d.name.toLowerCase().includes(suche.trim().toLowerCase())) &&
      (!nurOhne || d.zuordnungen === 0),
  );
  const aktiv = dateien.find((d) => d.id === gewaehlt);
  /*
   * **Gezählt wird, was fehlt, nicht was da ist.** Eine Datei ohne Zuordnung liefert die DTI
   * nirgends aus. Solange nichts offen ist, steht die beruhigende Zahl da.
   */
  const ohneZuordnung = dateien.filter((d) => d.zuordnungen === 0).length;
  const zuordnungen = useZuordnungen(konnektor.id, aktiv?.id, geladen0);

  const waehler = (
    <input
      ref={feld}
      type="file"
      multiple
      hidden
      onChange={(e) => {
        /*
         * Erst die Dateien herausnehmen, dann zurücksetzen. `value = ""` leert die `FileList`
         * an Ort und Stelle. Das Zurücksetzen muss sein, sonst feuert dieselbe Datei beim
         * zweiten Mal kein Ereignis.
         */
        const gewaehlte = Array.from(e.target.files ?? []);
        e.target.value = "";
        if (gewaehlte.length > 0) void hochladen(gewaehlte);
      }}
    />
  );

  return (
    <div
      className="dokumente"
      onDragEnter={(e) => {
        if (!hatDateien(e)) return;
        e.preventDefault();
        tiefe.current += 1;
        setZiehtDateien(true);
      }}
      onDragOver={(e) => {
        if (!hatDateien(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(e) => {
        if (!hatDateien(e)) return;
        tiefe.current = Math.max(0, tiefe.current - 1);
        if (tiefe.current === 0) setZiehtDateien(false);
      }}
      onDrop={(e) => {
        if (!hatDateien(e)) return;
        e.preventDefault();
        tiefe.current = 0;
        setZiehtDateien(false);
        const abgelegt = Array.from(e.dataTransfer.files);
        if (abgelegt.length > 0) void hochladen(abgelegt);
      }}
    >
      <Bereichskopf
        titel={t("dokumente.titel")}
        kennzahlen={
          dateien.length === 0
            ? []
            : [
                { wert: String(dateien.length), label: t("dokumente.dateien") },
                ohneZuordnung > 0
                  ? { wert: String(ohneZuordnung), label: t("dokumente.ohneZuordnung"), farbe: "var(--c-warn)" }
                  : { wert: String(dateien.length), label: t("dokumente.zugeordnet"), farbe: "var(--c-akzent)" },
              ]
        }
        rechts={
          dateien.length === 0 ? undefined : (
            <Knopf art="haupt" onClick={() => feld.current?.click()}>
              {t("dokumente.hochladen")}
            </Knopf>
          )
        }
      />
      {waehler}

      {!geladen ? (
        <Glaskarte style={{ flex: 1 }}>
          <Ladeanzeige text={t("dokumente.laedt")} />
        </Glaskarte>
      ) : dateien.length === 0 && hochladungen.length === 0 ? (
        // Der Leerzustand ist selbst die Ablagefläche.
        <div className="ablage-flaeche">
          <Leerzustand
            titel={t("dokumente.leerTitel")}
            text={t("dokumente.leerText")}
            aktion={
              <Knopf art="haupt" onClick={() => feld.current?.click()}>
                {t("dokumente.dateienWaehlen")}
              </Knopf>
            }
          />
        </div>
      ) : (
        <>
          <div className="dokumente-werkzeuge">
            <Suchfeld wert={suche} setzen={setSuche} platzhalter={t("dokumente.suchen")} breite={{ width: 260 }} />
            <Kippschalter an={nurOhne} setzen={setNurOhne} text={t("dokumente.nurOhneZuordnung")} />
          </div>

          <div className="dokumente-inhalt" data-mit-blatt={aktiv === undefined ? undefined : ""}>
            <div className="kacheln-rahmen">
              {gefiltert.length === 0 && hochladungen.length === 0 ? (
                <span className="dokumente-keintreffer">{t("dokumente.keinTreffer")}</span>
              ) : (
                <div className="kacheln">
                  {hochladungen.map((h) => (
                    <div key={h.schluessel} className="kachel" data-stand={h.stand}>
                      <div className="kachel-bild">
                        <Dateisymbol name={h.name} />
                      </div>
                      <div className="kachel-fuss">
                        <span className="kachel-name font-mono" title={h.name}>{h.name}</span>
                        <span className="kachel-angabe" role={h.stand === "fehler" ? "alert" : undefined}>
                          {h.stand === "laeuft"
                            ? t("dokumente.laedtHoch")
                            : h.stand === "fertig"
                              ? t("dokumente.hochgeladen")
                              : h.fehler}
                        </span>
                      </div>
                      {h.stand === "fehler" && (
                        <span className="kachel-menue">
                          <Kreuz
                            gross={false}
                            titel={t("dokumente.meldungSchliessen")}
                            onClick={() => {
                              setHochladungen((alle) => alle.filter((x) => x.schluessel !== h.schluessel));
                            }}
                          />
                        </span>
                      )}
                    </div>
                  ))}

                  {gefiltert.map((d) => (
                    <div
                      key={d.id}
                      className="kachel"
                      role="button"
                      tabIndex={0}
                      aria-pressed={d.id === aktiv?.id}
                      onClick={() => {
                        setGewaehlt(d.id === aktiv?.id ? null : d.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setGewaehlt(d.id === aktiv?.id ? null : d.id);
                        }
                      }}
                    >
                      <div className="kachel-bild">
                        {ZEIGBAR.test(d.mimeType) ? (
                          <img src={quelle(d)} alt="" loading="lazy" />
                        ) : (
                          <Dateisymbol name={d.name} />
                        )}
                      </div>
                      <div className="kachel-fuss">
                        <span className="kachel-name font-mono" title={d.name}>{d.name}</span>
                        <span className="kachel-angabe">
                          {groesseLesbar(d.groesse)}
                          <span aria-hidden> · </span>
                          {d.zuordnungen === 0 ? (
                            <span className="kachel-offen">{t("dokumente.ohneZuordnung")}</span>
                          ) : (
                            t("dokumente.zuordnungenAnzahl", { count: d.zuordnungen })
                          )}
                        </span>
                      </div>
                      {/*
                        Die Menüpunkte liegen in einem Portal, ihre Ereignisse laufen aber durch
                        den React-Baum bis zur Kachel. Ohne diese Sperre wählte jeder Menüklick
                        die Kachel mit.
                      */}
                      <span
                        className="kachel-menue"
                        onClick={(e) => {
                          e.stopPropagation();
                        }}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                        }}
                      >
                        <Menue
                          titel={t("dokumente.aktionen", { name: d.name })}
                          punkte={[
                            {
                              text: t("dokumente.herunterladen"),
                              tun: () => {
                                herunterladen(quelle(d), d.name);
                              },
                            },
                            {
                              text: t("dokumente.entfernen"),
                              gefahr: true,
                              tun: (knopf) => {
                                setFrage({ anker: ankerVon(knopf, 320, 190), datei: d });
                              },
                            },
                          ]}
                        />
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {aktiv !== undefined && (
              <Dateiblatt
                datei={aktiv}
                quelle={quelle(aktiv)}
                zuordnungen={zuordnungen}
                schliessen={() => {
                  setGewaehlt(null);
                }}
                gross={() => {
                  setGross(aktiv);
                }}
                entfernen={(knopf) => {
                  setFrage({ anker: ankerVon(knopf, 320, 190), datei: aktiv });
                }}
              />
            )}
          </div>
        </>
      )}

      {ziehtDateien && (
        <div className="ablage-schicht" aria-hidden>
          <span className="ablage-schicht-titel">{t("dokumente.ablegen")}</span>
          <span className="ablage-schicht-satz">{t("dokumente.ablegenSatz")}</span>
        </div>
      )}

      {gross !== null && (
        <Grossansicht
          quelle={quelle(gross)}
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
              if (gewaehlt === frage.datei.id) setGewaehlt(null);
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

/**
 * Das Dateiblatt: Vorschau, Angaben, Herunterladen und Entfernen, und **wo** die Datei
 * zugeordnet ist. Die Zahl an der Kachel sagt nur wie viele; wer eine Datei ersetzen oder
 * entfernen will, muss wissen wo.
 */
function Dateiblatt({
  datei,
  quelle,
  zuordnungen,
  schliessen,
  gross,
  entfernen,
}: {
  datei: DateiEintrag;
  quelle: string;
  zuordnungen: Zuordnung[] | null;
  schliessen: () => void;
  gross: () => void;
  entfernen: (knopf: HTMLElement) => void;
}) {
  const { t } = useTranslation();
  const zeigbar = ZEIGBAR.test(datei.mimeType);

  return (
    <aside aria-label={t("dokumente.dateiblatt")} className="dateiblatt" data-glas>
      <div className="dateiblatt-kopf">
        <span className="font-mono dateiblatt-name">{datei.name}</span>
        <Kreuz titel={t("dokumente.blattSchliessen")} onClick={schliessen} />
      </div>

      <div className="dateiblatt-bild">
        {zeigbar ? (
          <Vorschau quelle={quelle} name={datei.name} titel={t("dokumente.gross")} oeffnen={gross} />
        ) : (
          <Dateisymbol name={datei.name} gross />
        )}
      </div>

      <div className="dateiblatt-angaben">
        <Angabe label={t("dokumente.mimeTyp")} wert={datei.mimeType} />
        <Angabe label={t("dokumente.groesse")} wert={groesseLesbar(datei.groesse)} />
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Knopf
          onClick={() => {
            herunterladen(quelle, datei.name);
          }}
        >
          {t("dokumente.herunterladen")}
        </Knopf>
        <button
          type="button"
          className="knopf-gefahr"
          onClick={(e) => {
            entfernen(e.currentTarget);
          }}
        >
          {t("dokumente.entfernen")}
        </button>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span className="mikro">{t("dokumente.zuordnungen")}</span>
        {zuordnungen === null ? (
          <span className="dateiblatt-satz">{t("dokumente.zuordnungenLaedt")}</span>
        ) : zuordnungen.length === 0 ? (
          <span className="dateiblatt-satz">{t("dokumente.zuordnungenLeer")}</span>
        ) : (
          <ul className="zuordnungen">
            {zuordnungen.map((z) => (
              <li key={`${z.itemId}|${z.propertyId}|${z.sprache}`}>
                <span className="font-mono zuordnung-asset">{z.itemId}</span>
                <span className="zuordnung-zeile">
                  <span className="font-mono zuordnung-punkt">{z.propertyId}</span>
                  <span className="font-mono zuordnung-sprache">
                    {z.sprache === "" ? t("dokumente.ohneSprache") : z.sprache.toUpperCase()}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}

function Angabe({ label, wert }: { label: string; wert: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
      <span className="mikro">{label}</span>
      <span className="font-mono" style={{ fontSize: "var(--t-mono)", overflowWrap: "anywhere" }}>
        {wert}
      </span>
    </div>
  );
}

/**
 * Die Bildvorschau: ruhig, bis die Maus darüber liegt, dann eine Lupe. Ein Klick öffnet die
 * große Ansicht.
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
          background: ueber ? "rgb(27 29 38 / 0.32)" : "transparent",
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
          }}
        >
          <svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round">
            <circle cx="7.6" cy="7.6" r="5.2" />
            <path d="M11.4 11.4 15.6 15.6M5.4 7.6h4.4M7.6 5.4v4.4" />
          </svg>
        </span>
      </span>
    </button>
  );
}

/**
 * Die große Ansicht eines Bildes. Sie füllt das Fenster, denn der Zweck ist, ein Detail zu
 * erkennen. Escape und ein Klick daneben schließen.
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
    <div className="grossansicht" onClick={schliessen}>
      <img
        onClick={(e) => {
          e.stopPropagation();
        }}
        src={quelle}
        alt={name}
      />
      <span className="font-mono grossansicht-name">{name}</span>
      <button type="button" className="grossansicht-zu" onClick={schliessen} title={schliessenTitel} aria-label={schliessenTitel}>
        ×
      </button>
    </div>
  );
}
