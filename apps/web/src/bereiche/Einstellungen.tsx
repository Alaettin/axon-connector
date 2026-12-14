import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useOutletContext } from "react-router";
import { api, apiUpload, ApiError } from "@/api/client";
import {
  Austauschknopf,
  Bereichskopf,
  Bestaetigung,
  Glaskarte,
  Kippschalter,
  Knopf,
  KopierKnopf,
  Kreuz,
  Hinweiszeichen,
  PFEIL_HERAUS,
  PFEIL_HEREIN,
  Segmentgruppe,
  ankerVon,
} from "@/bausteine/Bausteine";
import { Excelvorschau, useExcelweg } from "@/components/Excelweg";
import { groesseLesbar } from "@/lib/utils";
import { useAnsicht } from "@/store/ansicht";
import type { BereichKontext } from "@/daten/kontext";
import type { Einstellungen as Schalter } from "@/daten/typen";

/**
 * Einstellungen: Basis-Adresse, Sprachen, Schnittstelle, Fehlersuche, Import und Export,
 * Entfernen.
 *
 * Seit dem 11.12.2026 liegt hier die gesamte Ein- und Ausgabe (ZIP und Excel); die Knöpfe im
 * Raster und im Datenmodell sind entfallen. Jede Karte trägt höchstens einen kurzen Satz,
 * Erklärungen stehen hinter dem Hinweiszeichen. Entfallen sind außerdem die Kundenanleitung
 * und die Wahl zwischen Zahl und Zeichenkette bei `PropertyType` (der Guide sagt Zahlen).
 */
export function Einstellungen() {
  const { t } = useTranslation();
  const { konnektor, neuLaden } = useOutletContext<BereichKontext>();
  const navigate = useNavigate();

  const sprache = useAnsicht((z) => z.sprache);
  const [schalter, setSchalter] = useState<Schalter | null>(null);
  const [frage, setFrage] = useState<{ anker: { x: number; y: number } } | null>(null);
  const [loeschFrage, setLoeschFrage] = useState<{ anker: { x: number; y: number } } | null>(null);
  const [paketDatei, setPaketDatei] = useState<File | null>(null);
  const zipFeld = useRef<HTMLInputElement>(null);
  const excel = useExcelweg(konnektor.id, () => neuLaden(true));
  const [fehler, setFehler] = useState<string | null>(null);

  useEffect(() => {
    if (konnektor.id === "") return;
    void (async () => {
      try {
        setSchalter(await api<Schalter>(`/api/konnektoren/${konnektor.id}/einstellungen`));
      } catch (ursache) {
        setFehler(ursache instanceof ApiError ? ursache.text : t("einstellungen.fehlerSchalter"));
      }
    })();
  }, [konnektor.id]);

  async function setzeSchalter(teil: Partial<Schalter>) {
    setFehler(null);
    try {
      setSchalter(
        await api<Schalter>(`/api/konnektoren/${konnektor.id}/einstellungen`, {
          method: "PUT",
          body: teil,
        }),
      );
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : t("fehler.speichern"));
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, overflow: "auto", flex: 1, paddingBottom: 8 }}>
      <Bereichskopf titel={t("einstellungen.titel")} />

      {fehler !== null && <span role="alert" style={{ color: "var(--c-fehler-text)" }}>{fehler}</span>}

      <div style={{ display: "flex", flexDirection: "column", gap: 14, paddingBottom: 8 }}>
        <Namenskarte
          name={konnektor.anzeigename}
          speichern={async (neu) => {
            await api(`/api/konnektoren/${konnektor.id}`, { method: "PUT", body: { name: neu } });
            await neuLaden(true);
          }}
        />

        <Karte
          titel={t("einstellungen.zugangTitel")}
          satz={t("einstellungen.zugangSatz")}
          hinweis={t("einstellungen.zugangHinweis")}
        >
          <div style={{ padding: "16px 20px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <span
                className="font-mono"
                style={{
                  flex: 1,
                  minWidth: 260,
                  padding: "10px 12px",
                  borderRadius: "var(--radius-feld)",
                  border: "1px solid var(--glas-rand)",
                  background: "rgb(27 29 38 / 0.045)",
                  fontSize: "var(--t-body)",
                  letterSpacing: ".02em",
                  wordBreak: "break-all",
                }}
              >
                {/*
                  Vollständig und unmaskiert. Bis zum 13.08.2026 stand der Schlüssel hinter
                  Punkten und einem Knopf „Anzeigen": das schützt niemanden (die Adresse steht
                  in derselben Anwendung im API-Bereich im Klartext) und kostet einen Griff
                  genau dann, wenn man sie braucht, nämlich beim Eintragen.
                */}
                {konnektor.basisAdresse}
              </span>
              <KopierKnopf text={konnektor.basisAdresse} titel={t("einstellungen.adresseKopieren")} />
            </div>
            <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
              <button
                onClick={(e) => {
                  setFrage({ anker: ankerVon(e.currentTarget, 360, 210) });
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 9,
                  padding: "8px 13px",
                  borderRadius: "var(--radius-knopf)",
                  border: "1px solid var(--glas-rand)",
                  background: "transparent",
                  color: "var(--c-schrift-still)",
                  fontSize: "var(--t-ui)",
                }}
              >
                {t("einstellungen.neuerSchluessel")}
              </button>
              <span style={{ fontSize: "var(--t-ui)", color: "var(--c-schrift-stiller)" }}>
                {t("einstellungen.geaendertAm", {
              datum: new Date(konnektor.geaendertAm).toLocaleDateString(
                sprache === "en" ? "en-GB" : "de-DE",
                { day: "numeric", month: "long", year: "numeric" },
              ),
            })}
              </span>
            </div>
          </div>
        </Karte>

        {/*
          Die Sprachen stehen **vor** dem Sprachrückfall: erst gibt es Sprachen, dann eine
          Regel, was ohne Treffer geschieht. Und sie sind der Ort, an dem der erste Wert einer
          MultiLanguageProperty überhaupt möglich wird, siehe den Satz in der Karte.
        */}
        {schalter !== null && (
          <Karte
            titel={t("einstellungen.sprachenTitel")}
            satz={t("einstellungen.sprachenSatz")}
            hinweis={t("einstellungen.sprachenHinweis")}
          >
            <div style={{ padding: "16px 20px 18px" }}>
              <Sprachliste
                sprachen={schalter.sprachen}
                setzen={(liste) => void setzeSchalter({ sprachen: liste })}
              />
            </div>
          </Karte>
        )}

        {/*
          Was hier steht, ändert die Antworten an die DTI. Was **nicht** mehr hier steht:
          `PropertyType` (der Guide sagt Zahlen, also gibt es nichts zu wählen) und
          `GET /product/ids` (der Endpunkt ist immer erreichbar). Beide Felder führt der
          Server weiter mit ihrer Vorgabe, sie sind nur keine Frage an den Benutzer mehr.
        */}
        {schalter !== null && (
          <Karte titel={t("einstellungen.verhaltenTitel")}>
            <div style={{ padding: "16px 20px 18px", display: "flex", flexDirection: "column", gap: 16 }}>
              <Zeile
                titel={t("einstellungen.sprachTitel")}
                folge={t("einstellungen.sprachFolge")}
                hinweis={t("einstellungen.sprachHinweis")}
              >
                <Segmentgruppe
                  gewaehlt={schalter.sprachRueckfall}
                  setzen={(w) => void setzeSchalter({ sprachRueckfall: w })}
                  werte={[
                    { schluessel: "auslassen" as const, text: t("einstellungen.sprachAuslassen") },
                    { schluessel: "en" as const, text: t("einstellungen.sprachEn") },
                  ]}
                />
              </Zeile>
            </div>
          </Karte>
        )}

        {/*
          Die vier Feldschalter sind keine Betriebseinstellung: sie dienen dazu, eine Antwort
          auf das Nötigste zu bringen, wenn die Gegenseite an einem Feld hängenbleibt. Zwischen
          Sprachrückfall und Sicherung standen sie wie eine Wahl, die jemand treffen müsste.
        */}
        {schalter !== null && (
          <Karte titel={t("einstellungen.fehlersucheTitel")}>
            <div style={{ padding: "16px 20px 18px" }}>
              <Zeile
                titel={t("einstellungen.felderTitel")}
                folge={t("einstellungen.felderFolge")}
                hinweis={t("einstellungen.felderHinweis")}
              >
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {(
                    [
                      ["valuesMimeType", "values: mimeType"],
                      ["valuesFilename", "values: filename"],
                      ["documentsMimeType", "documents: mimeType"],
                      ["documentsFilename", "documents: filename"],
                    ] as const
                  ).map(([schluessel, text]) => (
                    <Kippschalter
                      key={schluessel}
                      an={schalter[schluessel]}
                      setzen={(a) => void setzeSchalter({ [schluessel]: a } as Partial<Schalter>)}
                      text={text}
                    />
                  ))}
                </div>
              </Zeile>
            </div>
          </Karte>
        )}

        {/*
          Ein- und Ausgabe des ganzen Konnektors an einer Stelle (11.12.2026). Vorher standen
          die Excel-Knöpfe im Raster und im Datenmodell, die Sicherung hier.
        */}
        <Karte titel={t("einstellungen.datenTitel")}>
          <div className="daten-zeilen">
            <div className="daten-zeile">
              <span className="daten-text">
                <span className="daten-titel">
                  {t("einstellungen.paketTitel")}
                  <Hinweiszeichen text={t("einstellungen.paketHinweis")} />
                </span>
                <span className="daten-satz">{t("einstellungen.paketSatz")}</span>
              </span>
              <span style={{ display: "flex", gap: 6, flex: "none" }}>
                <Austauschknopf
                  text={t("einstellungen.zipHerunterladen")}
                  pfad={PFEIL_HERAUS}
                  onClick={() => {
                    window.location.assign(`/api/konnektoren/${konnektor.id}/paket`);
                  }}
                />
                <Austauschknopf
                  text={t("einstellungen.zipEinlesen")}
                  pfad={PFEIL_HEREIN}
                  onClick={() => zipFeld.current?.click()}
                />
                <input
                  ref={zipFeld}
                  type="file"
                  accept=".zip"
                  hidden
                  onChange={(e) => {
                    setPaketDatei(e.target.files?.[0] ?? null);
                    e.target.value = "";
                  }}
                />
              </span>
            </div>

            {paketDatei !== null && (
              <div className="daten-bestaetigung">
                <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                  <span className="font-mono" style={{ fontSize: "var(--t-mono)", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {paketDatei.name} · {groesseLesbar(paketDatei.size)}
                  </span>
                  <span style={{ fontSize: "var(--t-ui)", color: "var(--c-schrift-still)" }}>
                    {t("einstellungen.neuerKonnektorHinweis")}
                  </span>
                </span>
                <Knopf
                  onClick={() => {
                    setPaketDatei(null);
                  }}
                  style={{ color: "var(--c-schrift)" }}
                >
                  {t("allgemein.abbrechen")}
                </Knopf>
                <Knopf
                  art="haupt"
                  onClick={() => {
                    void (async () => {
                      const form = new FormData();
                      form.append("datei", paketDatei);
                      try {
                        const bericht = await apiUpload<{ konnektorId: string; name: string }>(
                          "/api/konnektoren/paket",
                          form,
                        );
                        setPaketDatei(null);
                        void navigate(`/k/${bericht.konnektorId}/assets`);
                      } catch (ursache) {
                        setFehler(ursache instanceof ApiError ? ursache.text : t("einstellungen.fehlerImport"));
                      }
                    })();
                  }}
                >
                  {t("einstellungen.alsNeuenEinlesen")}
                </Knopf>
              </div>
            )}

            <div className="daten-zeile">
              <span className="daten-text">
                <span className="daten-titel">
                  {t("einstellungen.excelTitel")}
                  <Hinweiszeichen text={t("einstellungen.excelHinweis")} />
                </span>
                <span className="daten-satz">{t("einstellungen.excelSatz")}</span>
              </span>
              {excel.knoepfe}
            </div>
          </div>
        </Karte>

        <Verlaufskarte konnektorId={konnektor.id} konnektor={konnektor} schalter={schalter} />

        {/*
          Ganz unten und als letzte Karte: was den ganzen Konnektor betrifft, gehört nicht
          zwischen Schalter, die einzelne Felder umstellen.
        */}
        <Karte titel={t("einstellungen.entfernenTitel")} hinweis={t("einstellungen.entfernenHinweis")}>
          <div style={{ padding: "16px 20px 18px", display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: "var(--t-ui)", lineHeight: 1.5, color: "var(--c-schrift-still)", flex: 1, minWidth: 280, textWrap: "pretty" }}>
              {t("einstellungen.entfernenErklaerung")}
            </span>
            <button
              onClick={(e) => {
                setLoeschFrage({ anker: ankerVon(e.currentTarget, 360, 230) });
              }}
              style={{
                padding: "8px 14px",
                borderRadius: "var(--radius-knopf)",
                border: "1px solid rgb(194 78 30 / 0.5)",
                background: "transparent",
                color: "var(--c-fehler-text)",
                fontSize: "var(--t-ui)",
                cursor: "pointer",
                flex: "none",
              }}
            >
              {t("einstellungen.entfernenKnopf")}
            </button>
          </div>
        </Karte>
      </div>

      {(excel.gelesen !== null || excel.fehler !== null) && <Excelvorschau weg={excel} />}

      {loeschFrage !== null && (
        <Bestaetigung
          anker={loeschFrage.anker}
          breite={380}
          dunkeln
          art="gefahr"
          knopf={t("einstellungen.entfernenEndgueltig")}
          titel={t("einstellungen.entfernenFrageTitel", { name: konnektor.anzeigename })}
          text={t("einstellungen.entfernenFrageText")}
          ja={() => {
            void (async () => {
              try {
                await api(`/api/konnektoren/${konnektor.id}`, { method: "DELETE" });
                void navigate("/konnektoren", { replace: true });
              } catch (ursache) {
                setLoeschFrage(null);
                setFehler(
                  ursache instanceof ApiError ? ursache.text : t("fehler.loeschen"),
                );
              }
            })();
          }}
          abbrechen={() => {
            setLoeschFrage(null);
          }}
        />
      )}

      {frage !== null && (
        <Bestaetigung
          anker={frage.anker}
          breite={360}
          dunkeln
          art="warn"
          knopf={t("einstellungen.erzeugen")}
          titel={t("einstellungen.schluesselFrageTitel")}
          text={t("einstellungen.schluesselFrageText")}
          ja={() => {
            void (async () => {
              await api(`/api/konnektoren/${konnektor.id}/schluessel`, { method: "POST" });
              setFrage(null);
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

/** Der Anzeigename, umbenennbar. Die Adresse hängt am Kürzel und ändert sich nicht. */
function Namenskarte({ name, speichern }: { name: string; speichern: (neu: string) => Promise<void> }) {
  const { t } = useTranslation();
  const [wert, setWert] = useState(name);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  useEffect(() => {
    setWert(name);
  }, [name]);
  const geaendert = wert.trim() !== "" && wert.trim() !== name;

  async function absenden(e: React.FormEvent) {
    e.preventDefault();
    if (!geaendert) return;
    setFehler(null);
    setLaeuft(true);
    try {
      await speichern(wert.trim());
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : t("fehler.speichern"));
    } finally {
      setLaeuft(false);
    }
  }

  return (
    <Karte titel={t("einstellungen.nameTitel")} satz={t("einstellungen.nameSatz")}>
      <form onSubmit={(e) => void absenden(e)} style={{ padding: "16px 20px 18px", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <input
          value={wert}
          maxLength={80}
          aria-label={t("einstellungen.nameTitel")}
          onChange={(e) => {
            setWert(e.target.value);
          }}
          className="feld"
          style={{ flex: 1, minWidth: 240 }}
        />
        <Knopf art="haupt" typ="submit" disabled={!geaendert || laeuft}>
          {t("allgemein.speichern")}
        </Knopf>
        {fehler !== null && (
          <span role="alert" style={{ flexBasis: "100%", color: "var(--c-fehler-text)", fontSize: "var(--t-ui)" }}>
            {fehler}
          </span>
        )}
      </form>
    </Karte>
  );
}

interface Verlaufseintrag {
  readonly zeitpunkt: number;
  readonly wer: string;
  readonly art: string;
  readonly angaben: Record<string, unknown>;
}

/**
 * Wer wann was geändert hat, jüngstes zuerst.
 *
 * `konnektor` und `schalter` sind nur Auslöser: ändert sich einer, wird nachgeladen, damit die
 * eben gemachte Änderung oben im Verlauf steht.
 */
function Verlaufskarte({
  konnektorId,
  konnektor,
  schalter,
}: {
  konnektorId: string;
  konnektor: unknown;
  schalter: unknown;
}) {
  const { t, i18n } = useTranslation();
  const [eintraege, setEintraege] = useState<Verlaufseintrag[] | null>(null);
  const [alle, setAlle] = useState(false);

  useEffect(() => {
    let aktuell = true;
    api<{ eintraege: Verlaufseintrag[] }>(`/api/konnektoren/${konnektorId}/verlauf`)
      .then((a) => {
        if (aktuell) setEintraege(a.eintraege);
      })
      .catch(() => {
        if (aktuell) setEintraege([]);
      });
    return () => {
      aktuell = false;
    };
  }, [konnektorId, konnektor, schalter]);

  const sichtbar = eintraege === null ? [] : alle ? eintraege : eintraege.slice(0, 8);

  return (
    <Karte titel={t("verlauf.titel")} satz={t("verlauf.satz")}>
      {eintraege !== null && eintraege.length === 0 && (
        <div style={{ padding: "14px 20px", fontSize: "var(--t-ui)", color: "var(--c-schrift-still)" }}>
          {t("verlauf.leer")}
        </div>
      )}
      {sichtbar.map((e, i) => (
        <div
          key={`${String(e.zeitpunkt)}-${String(i)}`}
          className="daten-zeile"
          style={{ display: "flex", alignItems: "baseline", gap: 16 }}
        >
          <span style={{ flex: 1, minWidth: 0 }}>
            {t(`verlauf.${e.art}`, { ...e.angaben, count: Number(e.angaben["anzahl"] ?? 0) })}
          </span>
          <span style={{ fontSize: "var(--t-ui)", color: "var(--c-schrift-still)", whiteSpace: "nowrap" }}>
            {e.wer === "" ? t("verlauf.unbekannt") : e.wer}
          </span>
          <span
            style={{ fontSize: "var(--t-ui)", color: "var(--c-schrift-stiller)", whiteSpace: "nowrap", minWidth: 132, textAlign: "right" }}
          >
            {new Date(e.zeitpunkt).toLocaleString(i18n.language, {
              day: "numeric",
              month: "short",
              year: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
        </div>
      ))}
      {eintraege !== null && eintraege.length > 8 && !alle && (
        <div style={{ padding: "10px 20px 14px" }}>
          <Knopf
            art="still"
            onClick={() => {
              setAlle(true);
            }}
          >
            {t("verlauf.mehr", { anzahl: eintraege.length })}
          </Knopf>
        </div>
      )}
    </Karte>
  );
}

function Karte({
  titel,
  satz,
  hinweis,
  children,
}: {
  titel: string;
  satz?: string;
  hinweis?: string;
  children: React.ReactNode;
}) {
  return (
    <Glaskarte style={{ overflow: "hidden" }}>
      <div style={{ padding: "16px 20px 14px", borderBottom: "1px solid var(--glas-rand)", display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          <h2 style={{ margin: 0, fontSize: "var(--t-body)", fontWeight: 600, color: "var(--c-schrift)" }}>{titel}</h2>
          {hinweis !== undefined && <Hinweiszeichen text={hinweis} />}
        </span>
        {satz !== undefined && (
          <span style={{ fontSize: "var(--t-ui)", color: "var(--c-schrift-still)", lineHeight: 1.5, textWrap: "pretty" }}>
            {satz}
          </span>
        )}
      </div>
      {children}
    </Glaskarte>
  );
}

/**
 * Die gepflegten Sprachen als Marken, mit einem Feld zum Hinzufügen.
 *
 * Geprüft wird gegen dasselbe Muster wie im Dienst (`LOCALE`), damit ein Tippfehler hier
 * auffällt und nicht als stillschweigend verworfener Eintrag zurückkommt. Der Dienst prüft
 * trotzdem noch einmal: eine Prüfung in der Oberfläche ist Bequemlichkeit, keine Zusage.
 */
function Sprachliste({
  sprachen,
  setzen,
}: {
  sprachen: string[];
  setzen: (liste: string[]) => void;
}) {
  const { t } = useTranslation();
  const [eingabe, setEingabe] = useState("");
  const [hinweis, setHinweis] = useState<string | null>(null);

  function hinzufuegen() {
    const wert = eingabe.trim();
    if (wert === "") return;
    if (!/^[A-Za-z]{2}(-[A-Za-z]{2})?$/.test(wert)) {
      setHinweis(t("einstellungen.sprachenForm"));
      return;
    }
    if (sprachen.some((s) => s.toLowerCase() === wert.toLowerCase())) {
      setHinweis(t("einstellungen.sprachenDoppelt"));
      return;
    }
    setHinweis(null);
    setEingabe("");
    setzen([...sprachen, wert]);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {sprachen.length === 0 ? (
        <span style={{ fontSize: "var(--t-ui)", color: "var(--c-schrift-still)" }}>
          {t("einstellungen.sprachenLeer")}
        </span>
      ) : (
        <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
          {sprachen.map((s) => (
            <span
              key={s}
              className="font-mono"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 3,
                padding: "4px 4px 4px 9px",
                borderRadius: 4,
                fontSize: "var(--t-ui)",
                background: "rgb(27 29 38 / 0.063)",
                border: "1px solid rgb(27 29 38 / 0.055)",
              }}
            >
              {s.toUpperCase()}
              <Kreuz
                gross={false}
                titel={t("einstellungen.sprachenWeg", { sprache: s.toUpperCase() })}
                onClick={() => {
                  setzen(sprachen.filter((x) => x !== s));
                }}
              />
            </span>
          ))}
        </div>
      )}

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <input
          value={eingabe}
          onChange={(e) => {
            setEingabe(e.target.value);
            setHinweis(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              hinzufuegen();
            }
          }}
          placeholder={t("einstellungen.sprachenPlatzhalter")}
          aria-label={t("einstellungen.sprachenFeld")}
          className="font-mono"
          style={{
            width: 110,
            padding: "7px 10px",
            borderRadius: 5,
            fontSize: "var(--t-ui)",
            color: "var(--c-schrift)",
            background: "rgb(27 29 38 / 0.045)",
            border: "1px solid rgb(27 29 38 / 0.072)",
            outline: "none",
          }}
        />
        {/* `type="button"`: in einem Formular wäre ein Knopf ohne Typ ein Absendeknopf. */}
        <Knopf onClick={hinzufuegen}>{t("einstellungen.sprachenHinzu")}</Knopf>
        {hinweis !== null && (
          <span role="alert" style={{ fontSize: "var(--t-ui)", color: "var(--c-fehler-text)" }}>
            {hinweis}
          </span>
        )}
      </div>
    </div>
  );
}

/** Ein Schalter mit einem kurzen Satz; die Folgen im Einzelnen hinter dem Hinweiszeichen. */
function Zeile({
  titel,
  folge,
  hinweis,
  children,
}: {
  titel: string;
  folge: string;
  hinweis: string;
  children: React.ReactNode;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: "var(--t-body)", fontWeight: 500 }}>
        <span>{titel}</span>
        <Hinweiszeichen text={hinweis} />
      </span>
      <span style={{ fontSize: "var(--t-ui)", lineHeight: 1.5, color: "var(--c-schrift-still)", maxWidth: "72ch", textWrap: "pretty" }}>
        {folge}
      </span>
      <div style={{ marginTop: 3 }}>{children}</div>
    </div>
  );
}

