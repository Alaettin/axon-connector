import { useEffect, useRef, useState } from "react";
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
  Segmentgruppe,
  ankerVon,
} from "@/bausteine/Bausteine";
import { groesseLesbar } from "@/lib/utils";
import { useAnsicht } from "@/store/ansicht";
import type { BereichKontext } from "@/daten/kontext";
import type { Beanstandung, Einstellungen as Schalter, ExcelVorschau } from "@/daten/typen";

/**
 * Einstellungen: Zugang, Schalter, Excel, Paket.
 *
 * Der Entwurf hat drei Karten (API Key, Export, Import). Dazu kommen hier die sieben
 * Schalter, die der Server führt, und der Excel-Weg mit seiner Vorschau: **ohne sie fällt
 * eine verrutschte Hierarchie erst beim Kunden auf**, und genau das ist der Fortschritt
 * gegenüber dem Vorgänger.
 */
export function Einstellungen() {
  const { t } = useTranslation();
  const { konnektor, bestand, neuLaden } = useOutletContext<BereichKontext>();
  const navigate = useNavigate();

  const sprache = useAnsicht((z) => z.sprache);
  const [schalter, setSchalter] = useState<Schalter | null>(null);
  const [schluesselSichtbar, setSchluesselSichtbar] = useState(false);
  const [frage, setFrage] = useState<{ anker: { x: number; y: number } } | null>(null);
  const [loeschFrage, setLoeschFrage] = useState<{ anker: { x: number; y: number } } | null>(null);
  const [vorschau, setVorschau] = useState<{ datei: File; ergebnis: ExcelVorschau } | null>(null);
  const [paketDatei, setPaketDatei] = useState<File | null>(null);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const excelFeld = useRef<HTMLInputElement>(null);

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

  async function excelVorschau(datei: File) {
    setFehler(null);
    setMeldung(null);
    const form = new FormData();
    form.append("datei", datei);
    try {
      const ergebnis = await apiUpload<ExcelVorschau>(
        `/api/konnektoren/${konnektor.id}/excel/vorschau`,
        form,
      );
      setVorschau({ datei, ergebnis });
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : t("einstellungen.fehlerLesen"));
    }
  }

  async function excelUebernehmen() {
    if (vorschau === null) return;
    setLaeuft(true);
    setFehler(null);
    const form = new FormData();
    form.append("datei", vorschau.datei);
    try {
      await apiUpload(`/api/konnektoren/${konnektor.id}/excel`, form);
      setVorschau(null);
      setMeldung(t("einstellungen.tabelleUebernommen"));
      await neuLaden(true);
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : t("einstellungen.fehlerUebernahme"));
    } finally {
      setLaeuft(false);
    }
  }

  const blockierend = (vorschau?.ergebnis.beanstandungen ?? []).filter((b) => b.art === "fehler");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, padding: "22px 22px 14px", overflow: "auto", flex: 1 }}>
      <Bereichskopf titel={t("einstellungen.titel")} />

      {fehler !== null && <span role="alert" style={{ color: "var(--c-fehler-text)" }}>{fehler}</span>}
      {meldung !== null && <span style={{ color: "var(--c-akzent-hell)" }}>{meldung}</span>}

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
                  background: "rgb(255 255 255 / 0.05)",
                  fontSize: "var(--t-body)",
                  letterSpacing: ".02em",
                  wordBreak: "break-all",
                }}
              >
                {/*
                  Voreingestellt maskiert. Der Entwurf zeigt den Schlüssel immer im Klartext,
                  und er steht auf einem Bildschirm, den man auch einmal jemandem zeigt.
                */}
                {schluesselSichtbar
                  ? konnektor.basisAdresse
                  : konnektor.basisAdresse.replace(konnektor.schluessel, "•".repeat(8))}
              </span>
              <Knopf
                onClick={() => {
                  setSchluesselSichtbar(!schluesselSichtbar);
                }}
              >
                {t(schluesselSichtbar ? "einstellungen.verbergen" : "einstellungen.anzeigen")}
              </Knopf>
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

        <Kundenanleitung
          adresse={konnektor.basisAdresse}
          eigenschaften={bestand?.eigenschaften.length ?? null}
        />

        {schalter !== null && (
          <Karte
            titel={t("einstellungen.verhaltenTitel")}
            satz={t("einstellungen.verhaltenSatz")}
          >
            <div style={{ padding: "16px 20px 18px", display: "flex", flexDirection: "column", gap: 16 }}>
              <Zeile
                titel={t("einstellungen.propertyTypeTitel")}
                folge={t("einstellungen.propertyTypeFolge")}
              >
                <Segmentgruppe
                  gewaehlt={schalter.propertyTypeFormat}
                  setzen={(w) => void setzeSchalter({ propertyTypeFormat: w })}
                  werte={[
                    { schluessel: "zahl" as const, text: t("einstellungen.propertyTypeZahl") },
                    { schluessel: "zeichenkette" as const, text: t("einstellungen.propertyTypeText") },
                  ]}
                />
              </Zeile>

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

              <Zeile
                titel={t("einstellungen.idsTitel")}
                folge={t("einstellungen.idsFolge")}
              >
                <Kippschalter
                  an={schalter.idsBereitstellen}
                  setzen={(a) => void setzeSchalter({ idsBereitstellen: a })}
                  text={schalter.idsBereitstellen ? "erreichbar" : "abgeschaltet"}
                />
              </Zeile>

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
          titel={t("einstellungen.excelTitel")}
          satz={t("einstellungen.excelSatz")}
        >
          <div style={{ padding: "16px 20px 18px", display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <Knopf art="haupt" onClick={() => excelFeld.current?.click()}>
                {t("einstellungen.excelEinlesen")}
              </Knopf>
              <Knopf
                onClick={() => {
                  window.location.assign(`/api/konnektoren/${konnektor.id}/excel`);
                }}
                style={{ color: "#fff" }}
              >
                {t("einstellungen.excelExport")}
              </Knopf>
              <input
                ref={excelFeld}
                type="file"
                accept=".xlsx"
                hidden
                onChange={(e) => {
                  const d = e.target.files?.[0];
                  if (d !== undefined) void excelVorschau(d);
                  e.target.value = "";
                }}
              />
            </div>

            {vorschau !== null && (
              <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: 14, borderRadius: "var(--radius-feld)", border: "1px solid var(--glas-rand)", background: "rgb(255 255 255 / 0.03)" }}>
                <span className="mikro">Was gelesen wurde, Blatt „{vorschau.ergebnis.ueberblick.blatt}"</span>
                <div style={{ display: "flex", gap: 22, flexWrap: "wrap" }}>
                  <Zahl wert={vorschau.ergebnis.ueberblick.ebenen} text={t("einstellungen.ebenen")} />
                  <Zahl wert={vorschau.ergebnis.ueberblick.assets} text={t("einstellungen.assets")} />
                  <Zahl wert={vorschau.ergebnis.ueberblick.eigenschaften} text={t("einstellungen.eigenschaften")} />
                  <Zahl wert={vorschau.ergebnis.ueberblick.werte} text={t("einstellungen.werte")} />
                  <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                    <span className="font-mono" style={{ fontSize: 18 }}>
                      {vorschau.ergebnis.ueberblick.sprachen.map((s) => s.toUpperCase()).join(" ") || "—"}
                    </span>
                    <span className="mikro">{t("einstellungen.sprachen")}</span>
                  </div>
                </div>

                {vorschau.ergebnis.beanstandungen.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <span className="mikro">{t("einstellungen.beanstandungen")}</span>
                    {vorschau.ergebnis.beanstandungen.map((b, i) => (
                      <Beanstandungszeile key={i} b={b} />
                    ))}
                  </div>
                )}

                <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                  <Knopf
                    art="haupt"
                    disabled={blockierend.length > 0 || laeuft}
                    onClick={() => void excelUebernehmen()}
                  >
                    {t(laeuft ? "einstellungen.uebernimmt" : "allgemein.uebernehmen")}
                  </Knopf>
                  <Knopf
                    onClick={() => {
                      setVorschau(null);
                    }}
                    style={{ color: "#fff" }}
                  >
                    {t("allgemein.verwerfen")}
                  </Knopf>
                  <span style={{ fontSize: "var(--t-ui)", color: "var(--c-warn-text)" }}>
                    {blockierend.length > 0
                      ? t("einstellungen.fehlerBlockieren")
                      : t("einstellungen.ersetztBestand")}
                  </span>
                </div>
              </div>
            )}
          </div>
        </Karte>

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
                border: `1px dashed ${paketDatei === null ? "rgb(255 255 255 / 0.24)" : "rgb(0 165 135 / 0.7)"}`,
                background: paketDatei === null ? "rgb(255 255 255 / 0.03)" : "rgb(0 165 135 / 0.1)",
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
                <span style={{ fontSize: "var(--t-body)", color: paketDatei === null ? "rgb(255 255 255 / 0.72)" : "#fff" }}>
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
                  style={{ color: "#fff" }}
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
        <Karte
          titel={t("einstellungen.entfernenTitel")}
          satz={t("einstellungen.entfernenSatz")}
        >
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
                border: "1px solid rgb(226 59 78 / 0.5)",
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
              setSchluesselSichtbar(true);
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
      <div style={{ padding: "15px 20px 14px", borderBottom: "1px solid rgb(255 255 255 / 0.12)", display: "flex", alignItems: "baseline", gap: 14, flexWrap: "wrap" }}>
        <span className="mikro" style={{ color: "var(--c-akzent-hell)" }}>{titel}</span>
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

/**
 * Was der Kunde tun muss, mit den echten Werten dieses Konnektors.
 *
 * Der Eintrag in der DTI-Instanz ist der einzige Schritt außerhalb dieser Anwendung und
 * damit der einzige, an dem von hier aus niemand helfen kann. Deshalb steht die Anleitung
 * neben dem Zugang und nicht in einer Datei, die jemand pflegen müsste: hier sind die Werte
 * immer die aktuellen, und ein neuer Schlüssel ändert die Anleitung mit.
 *
 * Kein siebter Eintrag in der Seitenleiste. Die sechs Bereiche stehen.
 */
function Kundenanleitung({
  adresse,
  eigenschaften,
}: {
  adresse: string;
  eigenschaften: number | null;
}) {
  const { t } = useTranslation();
  /*
   * `curl -i` statt `curl`: `/health` antwortet ohne Rumpf, ein blankes `curl` zeigt also
   * gar nichts, und "nichts" ist auf einer fremden Kommandozeile nicht von "hängt" zu
   * unterscheiden. Mit `-i` steht die Statuszeile da.
   */
  const gesundheit = `curl -i ${adresse}/health`;
  const modell = `curl ${adresse}/model`;

  return (
    <Karte
      titel={t("einstellungen.anleitungTitel")}
      satz={t("einstellungen.anleitungSatz")}
    >
      <div style={{ padding: "16px 20px 18px", display: "flex", flexDirection: "column", gap: 16 }}>
        <Schritt nummer={1} titel={t("einstellungen.anleitung1Titel")}>
          <p style={{ margin: 0 }}>
            {t("einstellungen.anleitung1Text")}
          </p>
          <Befehl text={adresse} />
        </Schritt>

        <Schritt nummer={2} titel={t("einstellungen.anleitung2Titel")}>
          <p style={{ margin: 0 }}>
            {t("einstellungen.anleitung2Text", {
              anzahl:
                eigenschaften === null
                  ? t("einstellungen.anleitung2Unbekannt")
                  : t("einstellungen.anleitung2Zahl", { count: eigenschaften }),
            })}
          </p>
          <Befehl text={gesundheit} />
          <Befehl text={modell} />
        </Schritt>

        <Schritt nummer={3} titel={t("einstellungen.anleitung3Titel")}>
          <p style={{ margin: 0 }}>
            {t("einstellungen.anleitung3Text")}
          </p>
        </Schritt>
      </div>
    </Karte>
  );
}

function Schritt({
  nummer,
  titel,
  children,
}: {
  nummer: number;
  titel: string;
  children: React.ReactNode;
}) {
  return (
    <div style={{ display: "flex", gap: 12 }}>
      <span
        className="font-mono"
        aria-hidden
        style={{
          flexShrink: 0,
          width: 22,
          height: 22,
          borderRadius: "50%",
          border: "1px solid var(--glas-rand)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 11,
          color: "var(--c-akzent-hell)",
          marginTop: 1,
        }}
      >
        {nummer}
      </span>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0, flex: 1 }}>
        <span style={{ fontSize: "var(--t-body)", fontWeight: 500 }}>{titel}</span>
        <div
          style={{
            fontSize: "var(--t-ui)",
            lineHeight: 1.55,
            color: "var(--c-schrift-still)",
            maxWidth: "72ch",
            textWrap: "pretty",
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

/** Eine Zeile zum Kopieren. Umbruch an jeder Stelle, denn die Adresse ist lang. */
function Befehl({ text }: { text: string }) {
  const { t } = useTranslation();
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      <span
        className="font-mono"
        style={{
          flex: 1,
          minWidth: 0,
          padding: "8px 11px",
          borderRadius: "var(--radius-feld)",
          border: "1px solid var(--glas-rand)",
          background: "rgb(255 255 255 / 0.05)",
          fontSize: 11.5,
          color: "var(--c-schrift)",
          wordBreak: "break-all",
        }}
      >
        {text}
      </span>
      <KopierKnopf text={text} titel={t("einstellungen.befehlKopieren")} />
    </div>
  );
}

function Zahl({ wert, text }: { wert: number; text: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <span className="font-mono" style={{ fontSize: 18 }}>{wert}</span>
      <span className="mikro">{text}</span>
    </div>
  );
}

function Beanstandungszeile({ b }: { b: Beanstandung }) {
  const istFehler = b.art === "fehler";
  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 8,
        padding: "8px 10px",
        borderRadius: 4,
        background: istFehler ? "rgb(226 59 78 / 0.12)" : "rgb(247 112 57 / 0.12)",
        border: `1px solid ${istFehler ? "rgb(226 59 78 / 0.45)" : "rgb(247 112 57 / 0.45)"}`,
      }}
    >
      <span
        aria-hidden
        style={{ width: 6, height: 6, borderRadius: "50%", marginTop: 5, flex: "none", background: istFehler ? "var(--c-fehler)" : "var(--c-warn)" }}
      />
      <span style={{ fontSize: "var(--t-ui)", lineHeight: 1.45 }}>
        {b.zeile !== undefined && (
          <span className="font-mono" style={{ opacity: 0.7, marginRight: 6 }}>
            Zeile {b.zeile}
          </span>
        )}
        {b.text}
      </span>
    </div>
  );
}
