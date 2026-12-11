import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useOutletContext } from "react-router";
import { api, apiUpload, ApiError } from "@/api/client";
import {
  Bereichskopf,
  Bestaetigung,
  Glaskarte,
  Kippschalter,
  Knopf,
  KopierKnopf,
  Kreuz,
  Segmentgruppe,
  ankerVon,
} from "@/bausteine/Bausteine";
import { groesseLesbar } from "@/lib/utils";
import { useAnsicht } from "@/store/ansicht";
import type { BereichKontext } from "@/daten/kontext";
import type { Einstellungen as Schalter } from "@/daten/typen";

/**
 * Einstellungen: Basis-Adresse, Verhalten der Schnittstelle, Fehlersuche, Sicherung,
 * Entfernen.
 *
 * **Der Excel-Weg steht seit dem 13.08.2026 nicht mehr hier**, sondern auf „Assets und Werte",
 * wo mit der Tabelle gearbeitet wird. Er stand hier nur, weil die Vorschau mit ihren
 * Beanstandungen einen Ort brauchte; die ist jetzt ein Dialog auf dem Arbeitsbildschirm.
 * Ebenfalls entfallen: die Kundenanleitung (sie wiederholte die Adresse und den Monitoring-
 * Bereich) und die Wahl zwischen Zahl und Zeichenkette bei `PropertyType` (der Guide sagt
 * Zahlen, also gibt es nichts zu wählen).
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

      <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 820, paddingBottom: 8 }}>
        <Karte titel={t("einstellungen.zugangTitel")}>
          <div style={{ padding: "16px 20px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
            <span style={{ fontSize: "var(--t-ui)", lineHeight: 1.5, color: "var(--c-schrift-still)", textWrap: "pretty" }}>
              {t("einstellungen.zugangSatz")}
            </span>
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
              <span className="font-mono" style={{ fontSize: 11, opacity: 0.64 }}>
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
          <Karte titel={t("einstellungen.sprachenTitel")} satz={t("einstellungen.sprachenSatz")}>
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

        <Karte
          titel={t("einstellungen.paketTitel")}
          satz={t("einstellungen.paketSatz")}
        >
          <div style={{ padding: "16px 20px 18px", display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <Knopf
                art="haupt"
                onClick={() => {
                  window.location.assign(`/api/konnektoren/${konnektor.id}/paket`);
                }}
              >
                {t("einstellungen.exportieren")}
              </Knopf>
              <span className="font-mono" style={{ fontSize: 11, opacity: 0.68 }}>
                {konnektor.name}-{new Date().toISOString().slice(0, 10)}.zip
              </span>
            </div>

            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 14,
                padding: 18,
                borderRadius: 7,
                border: `1px dashed ${paketDatei === null ? "rgb(27 29 38 / 0.132)" : "rgb(0 165 135 / 0.7)"}`,
                background: paketDatei === null ? "rgb(27 29 38 / 0.027)" : "rgb(0 165 135 / 0.1)",
                cursor: "pointer",
                transition: "border-color 140ms, background 140ms",
              }}
              onDragOver={(e) => {
                e.preventDefault();
              }}
              onDrop={(e) => {
                // Der Entwurf nennt das Ziehen in seinem Text, hat aber keinen Behandler.
                e.preventDefault();
                const d = e.dataTransfer.files[0];
                if (d !== undefined) setPaketDatei(d);
              }}
            >
              <span style={{ display: "flex", flexDirection: "column", gap: 3, flex: 1, minWidth: 0 }}>
                <span style={{ fontSize: "var(--t-body)", color: paketDatei === null ? "var(--c-schrift-still)" : "var(--c-schrift)" }}>
                  {paketDatei?.name ?? t("einstellungen.zipWaehlen")}
                </span>
                {paketDatei !== null && (
                  <span style={{ fontSize: "var(--t-ui)", opacity: 0.64 }}>
                    {groesseLesbar(paketDatei.size)}
                  </span>
                )}
              </span>
              <input
                type="file"
                accept=".zip"
                hidden
                onChange={(e) => {
                  setPaketDatei(e.target.files?.[0] ?? null);
                }}
              />
            </label>

            {paketDatei !== null && (
              <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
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
                <Knopf
                  onClick={() => {
                    setPaketDatei(null);
                  }}
                  style={{ color: "var(--c-schrift)" }}
                >
                  {t("allgemein.verwerfen")}
                </Knopf>
                <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "var(--t-ui)", color: "var(--c-warn-text)" }}>
                  <span aria-hidden style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--c-warn)" }} />
                  {t("einstellungen.neuerKonnektorHinweis")}
                </span>
              </div>
            )}
          </div>
        </Karte>

        {/*
          Ganz unten und als letzte Karte: was den ganzen Konnektor betrifft, gehört nicht
          zwischen Schalter, die einzelne Felder umstellen. Bis zum 12.08.2026 ließ sich ein
          Konnektor nur aus der Übersicht entfernen; wer in den Einstellungen stand und ihn
          loswerden wollte, musste erst wieder hinaus.
        */}
        <Karte titel={t("einstellungen.entfernenTitel")}>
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

      {loeschFrage !== null && (
        <Bestaetigung
          anker={loeschFrage.anker}
          breite={380}
          dunkeln
          art="gefahr"
          knopf={t("einstellungen.entfernenEndgueltig")}
          titel={t("einstellungen.entfernenFrageTitel", { name: konnektor.name })}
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

function Karte({ titel, satz, children }: { titel: string; satz?: string; children: React.ReactNode }) {
  return (
    <Glaskarte style={{ overflow: "hidden" }}>
      <div style={{ padding: "15px 20px 14px", borderBottom: "1px solid rgb(27 29 38 / 0.066)", display: "flex", alignItems: "baseline", gap: 14, flexWrap: "wrap" }}>
        <span className="mikro" style={{ color: "var(--c-schrift)", fontWeight: 700 }}>{titel}</span>
        {satz !== undefined && (
          <span style={{ fontSize: "var(--t-ui)", opacity: 0.68, lineHeight: 1.5, textWrap: "pretty", flex: 1, minWidth: 240 }}>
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

/** Ein Schalter mit einem Satz **Folgen**, nicht nur mit einem Namen. */
function Zeile({ titel, folge, children }: { titel: string; folge: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
      <span style={{ fontSize: "var(--t-body)", fontWeight: 500 }}>{titel}</span>
      <span style={{ fontSize: "var(--t-ui)", lineHeight: 1.5, color: "var(--c-schrift-still)", maxWidth: "72ch", textWrap: "pretty" }}>
        {folge}
      </span>
      <div style={{ marginTop: 3 }}>{children}</div>
    </div>
  );
}

