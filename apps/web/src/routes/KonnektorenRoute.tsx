import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { api, apiUpload, ApiError } from "@/api/client";
import {
  Bereichskopf,
  Bestaetigung,
  Dialog,
  Glaskarte,
  Knopf,
  KopierKnopf,
  Ladeanzeige,
  Leerzustand,
  Segmentgruppe,
  Suchfeld,
  ankerVon,
} from "@/bausteine/Bausteine";
import { Menue } from "@/bausteine/Ziehen";
import { Kopfzeile } from "@/components/Kopfzeile";
import { kuerzelAus } from "@/lib/kuerzel";
import { useSeitentitel } from "@/lib/seitentitel";
import { groesseLesbar } from "@/lib/utils";
import { useAuth } from "@/store/auth";

interface Konnektor {
  readonly id: string;
  /** Das Kürzel in der Adresse. */
  readonly name: string;
  /** Der Name, den Menschen lesen; frei wählbar, ändert die Adresse nicht. */
  readonly anzeigename: string;
  readonly assets: number;
  readonly schluessel: string;
  readonly basisAdresse: string;
  /** Wem er gehört; ohne die Angabe sähen ein eigener und ein geteilter Konnektor gleich aus. */
  readonly arbeitsbereich?: { id: string; name: string; organisation: boolean };
}

interface Papierkorbeintrag {
  readonly id: string;
  readonly anzeigename: string;
  readonly endgueltigAm: number;
}

interface Kontingente {
  readonly konnektoren: { belegt: number; grenze: number };
  readonly ablageBytes: { belegt: number; grenze: number };
  readonly assets: { belegt: number; grenze: number };
}

/** Die Konnektorliste, der erste Bildschirm nach der Anmeldung. */
export function KonnektorenRoute() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  useSeitentitel(t("liste.titel"));
  const [liste, setListe] = useState<Konnektor[]>([]);
  const [papierkorb, setPapierkorb] = useState<Papierkorbeintrag[]>([]);
  const [korbOffen, setKorbOffen] = useState(false);
  /** Je Arbeitsbereich eigene: jeder Mandant hat eigene Grenzen. */
  const [kontingente, setKontingente] = useState<Record<string, Kontingente>>({});
  const arbeitsbereiche = useAuth((z) => z.arbeitsbereiche);
  const [suche, setSuche] = useState("");
  const [fehler, setFehler] = useState<string | null>(null);
  const [laedtErstmals, setLaedtErstmals] = useState(true);
  const [neuOffen, setNeuOffen] = useState(false);
  const [frage, setFrage] = useState<{ k: Konnektor; anker: { x: number; y: number } } | null>(
    null,
  );
  const zipFeld = useRef<HTMLInputElement>(null);

  const neuLaden = useCallback(async () => {
    try {
      const antwort = await api<{
        konnektoren: Konnektor[];
        papierkorb: Papierkorbeintrag[];
        kontingente: Record<string, Kontingente>;
      }>("/api/konnektoren");
      setListe(antwort.konnektoren);
      setPapierkorb(antwort.papierkorb);
      setKontingente(antwort.kontingente);
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : t("liste.listeFehler"));
    } finally {
      setLaedtErstmals(false);
    }
  }, []);

  useEffect(() => {
    void neuLaden();
  }, [neuLaden]);

  const gefiltert = useMemo(() => {
    const s = suche.trim().toLowerCase();
    return s === "" ? liste : liste.filter((k) => k.anzeigename.toLowerCase().includes(s));
  }, [liste, suche]);

  // Die Kennzahlen zeigen den persönlichen Bereich. Eine Summe über alle wäre eine Zahl über
  // Grenzen, die nichts miteinander zu tun haben.
  const persoenlich = arbeitsbereiche[0]?.id ?? "";
  const stand = kontingente[persoenlich] ?? null;
  const voll = stand !== null && stand.konnektoren.belegt >= stand.konnektoren.grenze;

  async function beispielAnlegen() {
    setFehler(null);
    try {
      const neu = await api<Konnektor>("/api/konnektoren/beispiel", {
        method: "POST",
        body: { name: t("liste.beispielName") },
      });
      void navigate(`/k/${neu.id}/assets`);
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : t("fehler.anlegen"));
    }
  }

  async function zipEinlesen(datei: File) {
    setFehler(null);
    const form = new FormData();
    form.append("datei", datei);
    try {
      const bericht = await apiUpload<{ konnektorId: string }>("/api/konnektoren/paket", form);
      void navigate(`/k/${bericht.konnektorId}/assets`);
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : t("einstellungen.fehlerImport"));
    }
  }

  async function entfernen(k: Konnektor) {
    setFehler(null);
    setFrage(null);
    try {
      await api(`/api/konnektoren/${k.id}`, { method: "DELETE" });
      await neuLaden();
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : t("fehler.loeschen"));
    }
  }

  return (
    <div
      className="relative z-3"
      style={{
        height: "100vh",
        display: "grid",
        gridTemplateRows: "auto 1fr",
        boxSizing: "border-box",
      }}
    >
      <header>
        <Kopfzeile />
      </header>

      <main style={{ overflow: "auto", padding: "24px 24px 20px", minWidth: 0 }}>
        {/* Eine Liste aus drei Zeilen füllt keine 1920 px; darüber verliert der Blick die Zeile. */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 14,
            width: "100%",
            maxWidth: 1180,
          }}
        >
          <Bereichskopf
            titel={t("liste.titel")}
            kennzahlen={
              stand === null
                ? []
                : [
                    {
                      wert: `${String(stand.konnektoren.belegt)} / ${String(stand.konnektoren.grenze)}`,
                      label: t("liste.konnektoren"),
                      farbe: voll ? "var(--c-warn)" : undefined,
                    },
                    {
                      wert: groesseLesbar(stand.ablageBytes.belegt),
                      label: t("liste.ablage", { grenze: groesseLesbar(stand.ablageBytes.grenze) }),
                    },
                  ]
            }
          />

          {fehler !== null && (
            <span role="alert" style={{ color: "var(--c-fehler-text)" }}>
              {fehler}
            </span>
          )}

          <Glaskarte style={{ display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
                padding: "11px 12px",
                borderBottom: "1px solid rgb(27 29 38 / 0.088)",
              }}
            >
              <Suchfeld
                wert={suche}
                setzen={setSuche}
                platzhalter={t("liste.suchen")}
                breite={{ width: 260, flex: "none" }}
              />
              <div style={{ flex: 1 }} />
              {papierkorb.length > 0 && (
                <Knopf
                  art="still"
                  onClick={() => {
                    setKorbOffen(true);
                  }}
                >
                  {t("liste.papierkorb", { anzahl: papierkorb.length })}
                </Knopf>
              )}
              <Knopf onClick={() => zipFeld.current?.click()} titel={t("liste.zipHinweis")}>
                {t("liste.zipEinlesen")}
              </Knopf>
              <Knopf
                art="haupt"
                disabled={voll}
                titel={voll ? t("liste.voll") : undefined}
                onClick={() => {
                  setNeuOffen(true);
                }}
              >
                {t("liste.neu")}
              </Knopf>
              <input
                ref={zipFeld}
                type="file"
                accept=".zip"
                hidden
                onChange={(e) => {
                  // Die Datei vor dem Zurücksetzen sichern, `value = ""` leert die Liste.
                  const datei = e.target.files?.[0];
                  e.target.value = "";
                  if (datei !== undefined) void zipEinlesen(datei);
                }}
              />
            </div>

            {laedtErstmals ? (
              <Ladeanzeige text={t("liste.laedt")} />
            ) : liste.length === 0 ? (
              <Leerzustand
                titel={t("liste.leerTitel")}
                text={t("liste.leerText")}
                aktion={
                  <span style={{ display: "flex", gap: 8 }}>
                    <Knopf
                      art="haupt"
                      disabled={voll}
                      onClick={() => {
                        setNeuOffen(true);
                      }}
                    >
                      {t("liste.neu")}
                    </Knopf>
                    <Knopf disabled={voll} onClick={() => void beispielAnlegen()}>
                      {t("liste.beispiel")}
                    </Knopf>
                  </span>
                }
              />
            ) : gefiltert.length === 0 ? (
              <Leerzustand titel={t("liste.keinTreffer")} text={t("liste.keinTrefferText")} />
            ) : (
              gefiltert.map((k) => (
                <Zeile
                  key={k.id}
                  k={k}
                  oeffnen={() => void navigate(`/k/${k.id}/assets`)}
                  fragen={(el) => {
                    setFrage({ k, anker: ankerVon(el, 340, 200) });
                  }}
                />
              ))
            )}
          </Glaskarte>
        </div>
      </main>

      {neuOffen && (
        <NeuDialog
          kontingente={kontingente}
          schliessen={() => {
            setNeuOffen(false);
          }}
          beispiel={() => {
            setNeuOffen(false);
            void beispielAnlegen();
          }}
          angelegt={(id) => {
            setNeuOffen(false);
            void navigate(`/k/${id}/assets`);
          }}
        />
      )}

      {korbOffen && (
        <PapierkorbDialog
          eintraege={papierkorb}
          schliessen={() => {
            setKorbOffen(false);
          }}
          geaendert={() => void neuLaden()}
        />
      )}

      {frage !== null && (
        <Bestaetigung
          anker={frage.anker}
          titel={t("liste.entfernenTitel", { name: frage.k.anzeigename })}
          text={t("liste.entfernenText")}
          ja={() => void entfernen(frage.k)}
          abbrechen={() => {
            setFrage(null);
          }}
        />
      )}
    </div>
  );
}

/** Der Papierkorb: zurückholen oder sofort endgültig löschen. */
function PapierkorbDialog({
  eintraege,
  schliessen,
  geaendert,
}: {
  eintraege: Papierkorbeintrag[];
  schliessen: () => void;
  geaendert: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [frage, setFrage] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);

  async function tue(pfad: string, method: "POST" | "DELETE") {
    setFehler(null);
    try {
      await api(pfad, { method });
      setFrage(null);
      // Der letzte Eintrag ist weg: der Dialog geht zu, statt beim nächsten Entfernen
      // ungefragt wieder aufzutauchen.
      if (eintraege.length === 1) schliessen();
      geaendert();
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : t("fehler.speichern"));
    }
  }

  return (
    <Dialog
      titel={t("liste.papierkorbTitel")}
      breite={560}
      schliessen={schliessen}
      fuss={<Knopf onClick={schliessen}>{t("allgemein.schliessen")}</Knopf>}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <span style={{ fontSize: "var(--t-ui)", color: "var(--c-schrift-still)" }}>
          {t("liste.papierkorbSatz")}
        </span>
        <div style={{ display: "flex", flexDirection: "column" }}>
          {eintraege.map((e) => (
            <div
              key={e.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "10px 0",
                borderTop: "1px solid rgb(27 29 38 / 0.07)",
              }}
            >
              <span
                style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}
              >
                <span style={{ fontWeight: 500 }}>{e.anzeigename}</span>
                <span style={{ fontSize: "var(--t-ui)", color: "var(--c-schrift-stiller)" }}>
                  {t("liste.papierkorbBis", {
                    datum: new Date(e.endgueltigAm).toLocaleDateString(i18n.language, {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    }),
                  })}
                </span>
              </span>
              <Knopf
                art="gefahr"
                onClick={() => {
                  if (frage === e.id) void tue(`/api/konnektoren/${e.id}?endgueltig=1`, "DELETE");
                  else setFrage(e.id);
                }}
              >
                {frage === e.id ? t("liste.endgueltigFrage") : t("liste.endgueltig")}
              </Knopf>
              <Knopf onClick={() => void tue(`/api/konnektoren/${e.id}/wiederherstellen`, "POST")}>
                {t("liste.wiederherstellen")}
              </Knopf>
            </div>
          ))}
        </div>
        {fehler !== null && (
          <span role="alert" style={{ fontSize: "var(--t-ui)", color: "var(--c-fehler-text)" }}>
            {fehler}
          </span>
        )}
      </div>
    </Dialog>
  );
}

/**
 * Anlegen: Name, bei mehr als einem Arbeitsbereich die Wahl des Bereichs, und die Adresse, die
 * aus dem Namen entsteht.
 *
 * Vorausgewählt ist der persönliche Bereich: ein Konnektor, der aus Versehen der ganzen
 * Organisation gehört, ist der unangenehmere der beiden Fehler.
 */
function NeuDialog({
  kontingente,
  schliessen,
  angelegt,
  beispiel,
}: {
  kontingente: Record<string, Kontingente>;
  schliessen: () => void;
  angelegt: (id: string) => void;
  beispiel: () => void;
}) {
  const { t } = useTranslation();
  const arbeitsbereiche = useAuth((z) => z.arbeitsbereiche);
  const [name, setName] = useState("");
  const [ziel, setZiel] = useState(arbeitsbereiche[0]?.id ?? "");
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  const stand = kontingente[ziel];
  const voll = stand !== undefined && stand.konnektoren.belegt >= stand.konnektoren.grenze;
  const moeglich = name.trim() !== "" && !laeuft && !voll;

  async function anlegen() {
    if (!moeglich) return;
    setFehler(null);
    setLaeuft(true);
    try {
      const neu = await api<{ id: string }>("/api/konnektoren", {
        method: "POST",
        body: { name: name.trim(), arbeitsbereich: ziel },
      });
      angelegt(neu.id);
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : t("fehler.anlegen"));
      setLaeuft(false);
    }
  }

  return (
    <Dialog
      titel={t("liste.neuTitel")}
      breite={480}
      schliessen={schliessen}
      fuss={
        <>
          <Knopf onClick={beispiel} style={{ marginRight: "auto" }}>
            {t("liste.beispiel")}
          </Knopf>
          <Knopf onClick={schliessen}>{t("allgemein.abbrechen")}</Knopf>
          <Knopf art="haupt" disabled={!moeglich} onClick={() => void anlegen()}>
            {t("allgemein.anlegen")}
          </Knopf>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontSize: "var(--t-ui)", fontWeight: 600 }}>{t("liste.nameFeld")}</span>
          <input
            autoFocus
            value={name}
            maxLength={80}
            placeholder={t("liste.namePlatzhalter")}
            onChange={(e) => {
              setName(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") void anlegen();
            }}
            className="feld"
          />
          <span style={{ fontSize: "var(--t-ui)", color: "var(--c-schrift-stiller)" }}>
            {name.trim() === "" ? (
              t("liste.kuerzelLeer")
            ) : (
              <>
                {t("liste.kuerzelVorschau")}{" "}
                <span className="font-mono" style={{ color: "var(--c-schrift-still)" }}>
                  …/{kuerzelAus(name)}/
                </span>
              </>
            )}
          </span>
        </label>

        {arbeitsbereiche.length > 1 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: "var(--t-ui)", fontWeight: 600 }}>
              {t("liste.arbeitsbereich")}
            </span>
            <Segmentgruppe
              label={t("liste.arbeitsbereich")}
              werte={arbeitsbereiche.map((bereich, i) => ({
                schluessel: bereich.id,
                text: i === 0 ? t("liste.persoenlich") : bereich.name,
              }))}
              gewaehlt={ziel}
              setzen={setZiel}
              klein
            />
          </div>
        )}

        {voll && (
          <span style={{ fontSize: "var(--t-ui)", color: "var(--c-warn)" }}>{t("liste.voll")}</span>
        )}
        {fehler !== null && (
          <span role="alert" style={{ fontSize: "var(--t-ui)", color: "var(--c-fehler-text)" }}>
            {fehler}
          </span>
        )}
      </div>
    </Dialog>
  );
}

/**
 * Eine Zeile der Liste. Die ganze Zeile öffnet, die beiden Knöpfe rechts halten den Klick
 * auf, damit ein Kopieren nicht nebenbei den Konnektor öffnet.
 */
function Zeile({
  k,
  oeffnen,
  fragen,
}: {
  k: Konnektor;
  oeffnen: () => void;
  fragen: (el: HTMLElement) => void;
}) {
  const { t, i18n } = useTranslation();
  const [ueber, setUeber] = useState(false);

  return (
    <div
      onClick={oeffnen}
      onMouseEnter={() => {
        setUeber(true);
      }}
      onMouseLeave={() => {
        setUeber(false);
      }}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "10px 14px",
        cursor: "pointer",
        background: ueber ? "rgb(27 29 38 / 0.063)" : "transparent",
        borderBottom: "1px solid rgb(27 29 38 / 0.045)",
        transition: "background 130ms",
      }}
    >
      <span style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0, flex: 1 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <span style={{ fontSize: "var(--t-body)", fontWeight: 500 }}>{k.anzeigename}</span>
          <span
            style={{
              fontSize: "var(--t-ui)",
              color: "var(--c-schrift-stiller)",
              whiteSpace: "nowrap",
            }}
          >
            {t("rahmen.assets", {
              count: k.assets,
              anzahl: k.assets.toLocaleString(i18n.language),
            })}
          </span>
          {/* Nur geteilte tragen ein Etikett: eine Marke an jeder Zeile unterscheidet nichts. */}
          {k.arbeitsbereich?.organisation === true && (
            <span
              className="font-mono"
              style={{
                fontSize: "var(--t-klein)",
                color: "var(--c-schrift-leise)",
                border: "1px solid var(--glas-rand)",
                borderRadius: "var(--radius-knopf)",
                padding: "1px 7px",
                whiteSpace: "nowrap",
              }}
            >
              {k.arbeitsbereich.name}
            </span>
          )}
        </span>
        {/*
          Die Adresse trägt den Schlüssel. Hier steht sie trotzdem im Klartext, weil sie von
          hier kopiert und weitergegeben wird; verborgen wird sie in den Einstellungen.
        */}
        <span
          className="font-mono"
          style={{
            fontSize: "var(--t-mono)",
            letterSpacing: "var(--tr-mono)",
            color: "var(--c-schrift-stiller)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {k.basisAdresse}
        </span>
      </span>

      <span
        onClick={(e) => {
          e.stopPropagation();
        }}
        style={{ display: "flex", alignItems: "center", gap: 8, flex: "none" }}
      >
        <KopierKnopf text={k.basisAdresse} titel={t("liste.adresseKopieren")} />
        <Menue
          titel={t("liste.aktionen", { name: k.anzeigename })}
          punkte={[
            { text: t("liste.oeffnen"), tun: oeffnen },
            { text: t("allgemein.entfernen"), gefahr: true, tun: fragen },
          ]}
        />
      </span>
    </div>
  );
}
