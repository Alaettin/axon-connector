import { useEffect, useRef, useState } from "react";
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
  const { konnektor, bestand, neuLaden } = useOutletContext<BereichKontext>();
  const navigate = useNavigate();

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
        setFehler(ursache instanceof ApiError ? ursache.text : "Die Einstellungen fehlen.");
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
      setFehler(ursache instanceof ApiError ? ursache.text : "Speichern ist gescheitert.");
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
      setFehler(ursache instanceof ApiError ? ursache.text : "Die Datei ließ sich nicht lesen.");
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
      setMeldung("Die Tabelle ist übernommen.");
      await neuLaden(true);
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : "Die Übernahme ist gescheitert.");
    } finally {
      setLaeuft(false);
    }
  }

  const blockierend = (vorschau?.ergebnis.beanstandungen ?? []).filter((b) => b.art === "fehler");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, padding: "22px 22px 14px", overflow: "auto", flex: 1 }}>
      <Bereichskopf titel="Einstellungen" />

      {fehler !== null && <span role="alert" style={{ color: "var(--c-fehler-text)" }}>{fehler}</span>}
      {meldung !== null && <span style={{ color: "var(--c-akzent-hell)" }}>{meldung}</span>}

      <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 820, paddingBottom: 8 }}>
        <Karte titel="Basis-Adresse und Zugang">
          <div style={{ padding: "16px 20px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
            <span style={{ fontSize: "var(--t-ui)", lineHeight: 1.5, color: "var(--c-schrift-still)", textWrap: "pretty" }}>
              Diese Adresse wird in der DTI-Instanz eingetragen. Sie enthält den Schlüssel und
              ist damit zugleich der Zugang: wer sie weitergibt, gibt den Zugriff mit.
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
                {schluesselSichtbar ? "Verbergen" : "Anzeigen"}
              </Knopf>
              <KopierKnopf text={konnektor.basisAdresse} titel="Adresse kopieren" />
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
                Neuen Schlüssel erzeugen
              </button>
              <span className="font-mono" style={{ fontSize: 11, opacity: 0.64 }}>
                zuletzt geändert am{" "}
                {new Date(konnektor.geaendertAm).toLocaleDateString("de-DE", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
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
            titel="Verhalten der Schnittstelle"
            satz="Jeder Schalter ändert, was die DTI zurückbekommt. Die Vorgaben sind so gesetzt, dass ein neuer Konnektor ohne Zutun funktioniert."
          >
            <div style={{ padding: "16px 20px 18px", display: "flex", flexDirection: "column", gap: 16 }}>
              <Zeile
                titel="Format von PropertyType"
                folge="Die OpenAPI führt Zeichenketten, der Guide und der bestehende Excel Connector senden Zahlen. Die Zahl ist die Vorgabe, weil sie bei der DTI nachweislich angenommen wird."
              >
                <Segmentgruppe
                  gewaehlt={schalter.propertyTypeFormat}
                  setzen={(w) => void setzeSchalter({ propertyTypeFormat: w })}
                  werte={[
                    { schluessel: "zahl" as const, text: "0 und 1" },
                    { schluessel: "zeichenkette" as const, text: "Property, Document" },
                  ]}
                />
              </Zeile>

              <Zeile
                titel="Verhalten, wenn keine Sprache passt"
                folge="Auslassen heißt: die Eigenschaft fehlt in der Antwort. Der Rückfall auf Englisch zeigt im Viewer eine Sprache, die niemand angefragt hat."
              >
                <Segmentgruppe
                  gewaehlt={schalter.sprachRueckfall}
                  setzen={(w) => void setzeSchalter({ sprachRueckfall: w })}
                  werte={[
                    { schluessel: "auslassen" as const, text: "auslassen" },
                    { schluessel: "en" as const, text: "auf en zurückfallen" },
                  ]}
                />
              </Zeile>

              <Zeile
                titel="GET /product/ids bereitstellen"
                folge="Der Endpunkt ist laut Spec freiwillig. Abgeschaltet gibt er 404 und die vollständige Liste der Assets bleibt unter Verschluss."
              >
                <Kippschalter
                  an={schalter.idsBereitstellen}
                  setzen={(a) => void setzeSchalter({ idsBereitstellen: a })}
                  text={schalter.idsBereitstellen ? "erreichbar" : "abgeschaltet"}
                />
              </Zeile>

              <Zeile
                titel="Felder in den Antworten"
                folge="mimeType und filename sind laut Spec freiwillig. Wer sie abschaltet, spart Bytes und nimmt der Gegenseite die Information, wie die Datei heißt."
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
          titel="Excel"
          satz="Das Blattformat des Excel Connectors, unverändert: Zeile 1 die Asset-IDs ab Spalte C, darunter der Hierarchieblock, dann die Datenpunkte."
        >
          <div style={{ padding: "16px 20px 18px", display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <Knopf art="haupt" onClick={() => excelFeld.current?.click()}>
                Excel einlesen
              </Knopf>
              <Knopf
                onClick={() => {
                  window.location.assign(`/api/konnektoren/${konnektor.id}/excel`);
                }}
                style={{ color: "#fff" }}
              >
                Excel-Export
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
                  <Zahl wert={vorschau.ergebnis.ueberblick.ebenen} text="Hierarchieebenen" />
                  <Zahl wert={vorschau.ergebnis.ueberblick.assets} text="Assets" />
                  <Zahl wert={vorschau.ergebnis.ueberblick.eigenschaften} text="Eigenschaften" />
                  <Zahl wert={vorschau.ergebnis.ueberblick.werte} text="Werte" />
                  <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                    <span className="font-mono" style={{ fontSize: 18 }}>
                      {vorschau.ergebnis.ueberblick.sprachen.map((s) => s.toUpperCase()).join(" ") || "—"}
                    </span>
                    <span className="mikro">Sprachen</span>
                  </div>
                </div>

                {vorschau.ergebnis.beanstandungen.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <span className="mikro">Beanstandungen</span>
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
                    {laeuft ? "wird übernommen" : "Übernehmen"}
                  </Knopf>
                  <Knopf
                    onClick={() => {
                      setVorschau(null);
                    }}
                    style={{ color: "#fff" }}
                  >
                    Verwerfen
                  </Knopf>
                  <span style={{ fontSize: "var(--t-ui)", color: "var(--c-warn-text)" }}>
                    {blockierend.length > 0
                      ? "Solange Fehler stehen, wird nichts übernommen."
                      : "Ersetzt den bisherigen Bestand dieses Konnektors."}
                  </span>
                </div>
              </div>
            )}
          </div>
        </Karte>

        <Karte
          titel="Paket"
          satz="Sichert den Stand des Konnektors als ZIP: Daten, Dokumente und Einstellungen. Es gibt keine automatische Sicherung, das hier ist der Ersatz."
        >
          <div style={{ padding: "16px 20px 18px", display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <Knopf
                art="haupt"
                onClick={() => {
                  window.location.assign(`/api/konnektoren/${konnektor.id}/paket`);
                }}
              >
                Exportieren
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
                  {paketDatei?.name ?? "ZIP-Datei wählen oder hierher ziehen"}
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
                        setFehler(ursache instanceof ApiError ? ursache.text : "Der Import ist gescheitert.");
                      }
                    })();
                  }}
                >
                  Als neuen Konnektor einlesen
                </Knopf>
                <Knopf
                  onClick={() => {
                    setPaketDatei(null);
                  }}
                  style={{ color: "#fff" }}
                >
                  Verwerfen
                </Knopf>
                <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "var(--t-ui)", color: "var(--c-warn-text)" }}>
                  <span aria-hidden style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--c-warn)" }} />
                  Es entsteht ein neuer Konnektor, der bestehende bleibt unberührt.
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
          titel="Konnektor entfernen"
          satz="Der letzte Schritt, und der einzige ohne Rückweg."
        >
          <div style={{ padding: "16px 20px 18px", display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: "var(--t-ui)", lineHeight: 1.5, color: "var(--c-schrift-still)", flex: 1, minWidth: 280, textWrap: "pretty" }}>
              Datenmodell, Assets, Werte und alle hochgeladenen Dokumente werden gelöscht. Vorher
              lohnt ein Paket: es sichert genau diesen Stand.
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
              Konnektor entfernen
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
          knopf="Endgültig entfernen"
          titel={`„${konnektor.name}" entfernen`}
          text={
            "Datenmodell, Assets, Werte und alle Dokumente werden gelöscht. Die Basis-Adresse " +
            "antwortet danach mit 401, auch wenn sie in einer DTI-Instanz noch eingetragen ist. " +
            "Das lässt sich nicht rückgängig machen."
          }
          ja={() => {
            void (async () => {
              try {
                await api(`/api/konnektoren/${konnektor.id}`, { method: "DELETE" });
                void navigate("/konnektoren", { replace: true });
              } catch (ursache) {
                setLoeschFrage(null);
                setFehler(
                  ursache instanceof ApiError ? ursache.text : "Löschen ist gescheitert.",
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
          knopf="Erzeugen"
          titel="Neuen Schlüssel erzeugen"
          text="Der bisherige Schlüssel wird sofort ungültig. Die DTI kann die Schnittstelle erst wieder abfragen, wenn sie den neuen Schlüssel hat."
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
  /*
   * `curl -i` statt `curl`: `/health` antwortet ohne Rumpf, ein blankes `curl` zeigt also
   * gar nichts, und "nichts" ist auf einer fremden Kommandozeile nicht von "hängt" zu
   * unterscheiden. Mit `-i` steht die Statuszeile da.
   */
  const gesundheit = `curl -i ${adresse}/health`;
  const modell = `curl ${adresse}/model`;

  return (
    <Karte
      titel="Was der Kunde eintragen muss"
      satz="Zum Weitergeben. Alle Werte stehen schon eingesetzt, nichts ist ein Platzhalter."
    >
      <div style={{ padding: "16px 20px 18px", display: "flex", flexDirection: "column", gap: 16 }}>
        <Schritt nummer={1} titel="Die Basis-Adresse in der DTI-Instanz eintragen">
          <p style={{ margin: 0 }}>
            In der DTI wird ein Connector vom Typ „Custom" angelegt und dort genau diese
            Adresse als Basis eingetragen. Ein Benutzername oder ein Passwort wird nicht
            gebraucht: der Schlüssel steckt in der Adresse und ist zugleich der Zugang. Wer
            die Adresse weitergibt, gibt den Zugriff mit.
          </p>
          <Befehl text={adresse} />
        </Schritt>

        <Schritt nummer={2} titel="Vom eigenen Rechner aus prüfen, bevor etwas weitergeht">
          <p style={{ margin: 0 }}>
            Beide Befehle laufen in jeder Kommandozeile. Der erste muss{" "}
            <code className="font-mono">HTTP/1.1 200</code> zeigen und sonst nichts, der zweite
            das Datenmodell dieses Konnektors mit{" "}
            {eigenschaften === null ? "den geführten Eigenschaften" : (
              <>
                <b>{eigenschaften}</b> {eigenschaften === 1 ? "Eigenschaft" : "Eigenschaften"}
              </>
            )}
            .
          </p>
          <Befehl text={gesundheit} />
          <Befehl text={modell} />
        </Schritt>

        <Schritt nummer={3} titel="Wenn nichts ankommt">
          <p style={{ margin: 0 }}>
            Im Bereich Monitoring erscheint <b>jeder</b> Abruf von außen, samt Status und
            Grund, auch die abgewiesenen. Steht dort nach einem Versuch nichts, hat die
            Anfrage diesen Dienst nie erreicht: dann liegt es an der Adresse, am Netz oder an
            einem Rand davor, nicht am Konnektor. Steht dort ein Abruf mit einem Fehlercode,
            nennt die Spalte Grund den Auslöser.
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
      <KopierKnopf text={text} titel="Befehl kopieren" />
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
