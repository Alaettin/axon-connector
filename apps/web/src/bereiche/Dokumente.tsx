import { useEffect, useRef, useState } from "react";
import { useOutletContext } from "react-router";
import { api, apiUpload, ApiError } from "@/api/client";
import {
  Bereichskopf,
  Bestaetigung,
  Glaskarte,
  Knopf,
  Leerzustand,
  Suchfeld,
  ankerVon,
} from "@/bausteine/Bausteine";
import { groesseLesbar } from "@/lib/utils";
import type { BereichKontext } from "@/daten/kontext";
import type { DateiEintrag } from "@/daten/typen";

/**
 * Der Bereich Dokumente: Liste links, Detailbereich rechts.
 *
 * Die inhaltlich schwierigste Stelle der Anwendung ist der **Abholweg**. Sie ist im Entwurf
 * nicht gezeichnet, ihre Regeln stehen im Briefing und sind im Server bereits durchgesetzt.
 * Hier werden sie sichtbar: drei erklärte Möglichkeiten, gesperrte mit Grund statt
 * stillschweigend weggelassen.
 */

/** Über dieser Größe geht ein Base64-Wert nicht mehr sinnvoll durch zwei Prozessspeicher. */
const BY_VALUE_GRENZE = 10 * 1024 * 1024;

const WEGE = [
  {
    schluessel: "wert" as const,
    titel: "Als Wert",
    text: "Die Datei selbst, Base64 in der Antwort. Bei Bildern die Vorgabe.",
  },
  {
    schluessel: "referenz" as const,
    titel: "Als Verweis",
    text: "Eine öffentlich erreichbare Adresse. Die DTI ruft sie ab, nicht dieser Dienst.",
  },
  {
    schluessel: "ticket" as const,
    titel: "Als Ticket",
    text: "Ein Zettel, der später über /documents eingelöst wird. Spart Last beim ersten Aufruf.",
  },
];

export function Dokumente() {
  const { konnektor, neuLaden } = useOutletContext<BereichKontext>();
  const [dateien, setDateien] = useState<DateiEintrag[]>([]);
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  const [suche, setSuche] = useState("");
  const [frage, setFrage] = useState<{ anker: { x: number; y: number }; datei: DateiEintrag } | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const feld = useRef<HTMLInputElement>(null);

  const laden = async () => {
    try {
      const antwort = await api<{ dateien: DateiEintrag[] }>(
        `/api/konnektoren/${konnektor.id}/dateien`,
      );
      setDateien(antwort.dateien);
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : "Die Dateien ließen sich nicht laden.");
    }
  };

  const konnektorId = konnektor.id;
  useEffect(() => {
    if (konnektorId !== "") void laden();
  }, [konnektorId]);

  async function hochladen(liste: FileList) {
    setFehler(null);
    for (const datei of liste) {
      const form = new FormData();
      form.append("datei", datei);
      try {
        await apiUpload(`/api/konnektoren/${konnektor.id}/dateien`, form);
      } catch (ursache) {
        setFehler(ursache instanceof ApiError ? ursache.text : "Hochladen ist gescheitert.");
      }
    }
    await laden();
    await neuLaden(true);
  }

  const gefiltert = dateien.filter(
    (d) => suche.trim() === "" || d.name.toLowerCase().includes(suche.trim().toLowerCase()),
  );
  const aktiv = dateien.find((d) => d.id === gewaehlt) ?? gefiltert[0];
  const zugeordnet = dateien.filter((d) => d.zuordnungen > 0).length;

  /*
   * Die Endung schlägt den Header. Beim Hochladen meldet der Browser für CAD-Dateien nichts,
   * und ein Speicher liefert dann `application/octet-stream`; eine Endungstabelle dahinter
   * liefe ins Leere. Der Server leitet bereits so ab, hier wird es nur gezeigt.
   */
  const endung = aktiv === undefined ? "" : `.${aktiv.name.split(".").pop() ?? ""}`;
  const istBild = aktiv !== undefined && aktiv.mimeType.startsWith("image/") && !aktiv.mimeType.startsWith("image/vnd.");
  const zuGross = (aktiv?.groesse ?? 0) > BY_VALUE_GRENZE;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, padding: "22px 22px 14px", minHeight: 0, flex: 1 }}>
      <Bereichskopf
        titel="Dokumente"
        kennzahlen={[
          { wert: String(dateien.length), label: "Dateien" },
          { wert: String(zugeordnet), label: "zugeordnet", farbe: "var(--c-akzent)" },
        ]}
      />

      {fehler !== null && (
        <span role="alert" style={{ color: "var(--c-fehler-text)", fontSize: "var(--t-ui)" }}>{fehler}</span>
      )}

      {dateien.length === 0 ? (
        <Glaskarte style={{ flex: 1 }}>
          <Leerzustand
            titel="Noch keine Dokumente"
            text={
              "Datenblätter, Zeichnungen, Vorschaubilder: alles, was die DTI als Dokument " +
              "ausliefern soll. Nach dem Hochladen wird jede Datei im Raster einem Datenpunkt " +
              "zugeordnet."
            }
            aktion={
              <Knopf art="haupt" onClick={() => feld.current?.click()}>
                Dateien wählen
              </Knopf>
            }
          />
          <input
            ref={feld}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files !== null) void hochladen(e.target.files);
            }}
          />
        </Glaskarte>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "320px minmax(560px,1fr)", gap: 14, flex: 1, minHeight: 0 }}>
          <Glaskarte style={{ display: "flex", flexDirection: "column", overflow: "hidden", minHeight: 0 }}>
            <div style={{ display: "flex", gap: 8, padding: "11px 12px", borderBottom: "1px solid var(--glas-rand)" }}>
              <Suchfeld wert={suche} setzen={setSuche} platzhalter="Dateiname" breite={{ flex: 1 }} />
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
                <span style={{ fontSize: 13, fontWeight: 600 }}>+</span> Datei
                <input
                  type="file"
                  multiple
                  hidden
                  onChange={(e) => {
                    if (e.target.files !== null) void hochladen(e.target.files);
                  }}
                />
              </label>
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
                  <span style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}>
                    <span className="font-mono" style={{ fontSize: "var(--t-mono)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {d.name}
                    </span>
                    <span className="mikro">{d.mimeType}</span>
                  </span>
                  <span className="font-mono" style={{ fontSize: 10, opacity: 0.64 }}>
                    {groesseLesbar(d.groesse)}
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setFrage({ anker: ankerVon(e.currentTarget, 320, 190), datei: d });
                    }}
                    title="Datei entfernen"
                    className="font-mono"
                    style={{ padding: "3px 5px", borderRadius: 3, border: 0, background: "transparent", color: "rgb(255 255 255 / 0.26)", fontSize: 12 }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </Glaskarte>

          <Glaskarte style={{ minHeight: 0, overflow: "auto" }}>
            {aktiv === undefined ? (
              <Leerzustand titel="Keine Datei gewählt" text="Wähle links eine Datei, um sie anzusehen." />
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
                       */
                      <img
                        src={`/api/konnektoren/${konnektor.id}/dateien/${aktiv.id}`}
                        alt={aktiv.name}
                        style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
                      />
                    )}
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: 1, minWidth: 240 }}>
                    <Angabe label="Dateiname" wert={aktiv.name} mono />
                    <Angabe label={`MIME-Typ, aus der Endung ${endung}`} wert={aktiv.mimeType} mono />
                    <Angabe label="Größe" wert={groesseLesbar(aktiv.groesse)} mono />
                    {/*
                      Wo die Datei liegt, ist für den Nutzer keine Technikanzeige, sondern
                      die Erklärung für unterschiedliche Ladezeiten und für die Grenze bei
                      By Value.
                    */}
                    <Angabe
                      label="Ablage"
                      wert={aktiv.wo === "datenbank" ? "im Arbeitsbereich" : "in der Ablage"}
                    />
                    <Angabe
                      label="Zuordnungen"
                      wert={
                        aktiv.zuordnungen === 0
                          ? "noch keinem Datenpunkt zugeordnet"
                          : `${String(aktiv.zuordnungen)} im Raster`
                      }
                    />
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <span className="mikro">Abholweg</span>
                  <span style={{ fontSize: "var(--t-ui)", color: "var(--c-schrift-still)", lineHeight: 1.5, maxWidth: "64ch" }}>
                    Wie die DTI dieses Dokument bekommt. Der Weg wird je Zuordnung im Raster
                    gesetzt, hier steht, welcher für diese Datei überhaupt in Frage kommt.
                  </span>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 10 }}>
                    {WEGE.map((w) => {
                      /*
                       * Gesperrt **mit sichtbarem Grund**, nicht stillschweigend
                       * weggelassen: der Nutzer soll wissen, dass es die Möglichkeit gibt
                       * und warum sie hier nicht gilt.
                       */
                      const grund =
                        w.schluessel === "ticket" && istBild
                          ? "Für Bilder nicht erlaubt, der Guide schließt das aus."
                          : w.schluessel === "wert" && zuGross
                            ? `Über ${groesseLesbar(BY_VALUE_GRENZE)} geht Base64 nicht mehr durch zwei Prozessspeicher.`
                            : null;
                      return (
                        <div
                          key={w.schluessel}
                          style={{
                            padding: "12px 14px",
                            borderRadius: "var(--radius-feld)",
                            border: "1px solid var(--glas-rand)",
                            background: "rgb(255 255 255 / 0.03)",
                            opacity: grund === null ? 1 : 0.5,
                            display: "flex",
                            flexDirection: "column",
                            gap: 6,
                          }}
                        >
                          <span style={{ fontSize: "var(--t-body)", fontWeight: 500 }}>{w.titel}</span>
                          <span style={{ fontSize: "var(--t-ui)", lineHeight: 1.45, color: "var(--c-schrift-still)" }}>
                            {w.text}
                          </span>
                          {grund !== null && (
                            <span style={{ fontSize: "var(--t-ui)", lineHeight: 1.45, color: "var(--c-warn-text)" }}>
                              {grund}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </Glaskarte>
        </div>
      )}

      {frage !== null && (
        <Bestaetigung
          anker={frage.anker}
          titel="Datei entfernen"
          text={`${frage.datei.name} wird aus den Dokumenten entfernt, samt allen Zuordnungen in den Assets.`}
          ja={() => {
            void (async () => {
              await api(`/api/konnektoren/${konnektor.id}/dateien/${frage.datei.id}`, {
                method: "DELETE",
              });
              setFrage(null);
              setGewaehlt(null);
              await laden();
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
