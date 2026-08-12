import { useEffect, useState } from "react";
import { useOutletContext } from "react-router";
import { api, ApiError } from "@/api/client";
import { Bereichskopf, Glaskarte, Leerzustand, Segmentgruppe } from "@/bausteine/Bausteine";
import type { BereichKontext } from "@/daten/kontext";
import type { Monitoring as Zahlen } from "@/daten/typen";

/**
 * Monitoring: was von außen wirklich abgerufen wurde.
 *
 * Alle Zahlen kommen aus dem Abrufprotokoll in der Mandanten-DB, keine ist erfunden. Der
 * Entwurf zeigt hier feste Beispielwerte; für den Integrator ist genau dieser Bildschirm
 * der wichtigste, wenn beim Kunden nichts ankommt, und erfundene Zahlen wären dort das
 * Gegenteil von hilfreich.
 */

type Zeitraum = "24" | "168" | "720";

export function Monitoring() {
  const { konnektor } = useOutletContext<BereichKontext>();
  const [zeitraum, setZeitraum] = useState<Zeitraum>("24");
  const [filter, setFilter] = useState<"alle" | "fehler" | "ok">("alle");
  const [zahlen, setZahlen] = useState<Zahlen | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);

  useEffect(() => {
    if (konnektor.id === "") return;
    void (async () => {
      try {
        setZahlen(
          await api<Zahlen>(`/api/konnektoren/${konnektor.id}/monitoring?stunden=${zeitraum}`),
        );
      } catch (ursache) {
        setFehler(ursache instanceof ApiError ? ursache.text : "Die Zahlen ließen sich nicht laden.");
      }
    })();
  }, [konnektor.id, zeitraum]);

  const quote = zahlen === null || zahlen.gesamt === 0 ? 0 : (zahlen.fehler / zahlen.gesamt) * 100;
  const gefaltet = zahlen?.gefaltet ?? 0;
  const maxStunde = Math.max(1, ...(zahlen?.proStunde ?? []).map((s) => s.ok + s.fehler));
  const maxEndpunkt = Math.max(1, ...(zahlen?.jeEndpunkt ?? []).map((e) => e.anzahl));

  const gefiltert = (zahlen?.letzte ?? []).filter((a) =>
    filter === "alle" ? true : filter === "fehler" ? a.status >= 400 : a.status < 400,
  );

  const zeitraumText = zeitraum === "24" ? "24 Stunden" : zeitraum === "168" ? "7 Tagen" : "30 Tagen";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, padding: "22px 22px 14px", overflow: "auto", flex: 1 }}>
      <Bereichskopf
        titel="Monitoring"
        rechts={
          <Segmentgruppe
            gewaehlt={zeitraum}
            setzen={setZeitraum}
            werte={[
              { schluessel: "24", text: "24 h" },
              { schluessel: "168", text: "7 Tage" },
              { schluessel: "720", text: "30 Tage" },
            ]}
          />
        }
      />

      {fehler !== null && (
        <span role="alert" style={{ color: "var(--c-fehler-text)" }}>{fehler}</span>
      )}

      {zahlen !== null && zahlen.gesamt === 0 ? (
        <Glaskarte style={{ flex: 1 }}>
          <Leerzustand
            titel="Noch kein Abruf"
            text={
              `In den letzten ${zeitraumText} hat niemand diesen Konnektor abgefragt. Das ist ` +
              "kein Fehler: solange die Basis-Adresse in keiner DTI-Instanz eingetragen ist, " +
              "bleibt es so. Ein eigener Aufruf über den Bereich API erscheint hier ebenfalls."
            }
          />
        </Glaskarte>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 14 }}>
            <Kachel name="Aufrufe" wert={(zahlen?.gesamt ?? 0).toLocaleString("de-DE")} fuss={`in den letzten ${zeitraumText}`} />
            <Kachel
              name="Fehlerquote"
              wert={quote.toFixed(2).replace(".", ",")}
              einheit="%"
              farbe={quote > 1 ? "var(--c-warn)" : "var(--c-akzent-hell)"}
              fuss={`${String(zahlen?.fehler ?? 0)} von ${(zahlen?.gesamt ?? 0).toLocaleString("de-DE")} Aufrufen`}
            />
            <Kachel
              name="Antwortzeit p95"
              wert={String(zahlen?.p95 ?? 0)}
              einheit="ms"
              fuss={
                gefaltet > 0
                  ? `Median ${String(zahlen?.p50 ?? 0)} ms, nur Einzelabrufe`
                  : `Median ${String(zahlen?.p50 ?? 0)} ms`
              }
            />
            <Kachel
              name="Endpunkte"
              wert={String(zahlen?.jeEndpunkt.length ?? 0)}
              fuss="mit mindestens einem Abruf"
            />
          </div>

          {/*
            Der Hinweis steht nur da, wenn er zutrifft, und er nennt die Zahl.
            Nach 30 Tagen bleibt vom Protokoll je Tag eine Zeile übrig. Ohne diesen Satz
            sieht es aus, als hätte das Diagramm Lücken und als zählte die Liste unten
            falsch, und beides ist eine Fehlersuche, die niemand führen muss.
          */}
          {gefaltet > 0 && (
            <span className="mikro" style={{ opacity: 0.72, lineHeight: 1.5 }}>
              {gefaltet.toLocaleString("de-DE")} dieser Aufrufe sind älter als 30 Tage und
              liegen nur noch als Tageswert vor. Sie zählen oben mit, erscheinen aber nicht im
              Diagramm, nicht je Endpunkt und nicht in der Liste. Ihre mittlere Antwortzeit lag
              bei {Math.round((zahlen?.gefalteteDauerMs ?? 0) / gefaltet).toLocaleString("de-DE")} ms.
            </span>
          )}

          <Glaskarte style={{ padding: "16px 18px 14px", display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span className="mikro">Aufrufe je Zeitabschnitt</span>
              <div style={{ display: "flex", gap: 16 }}>
                <Legende farbe="var(--c-akzent)" text="beantwortet" />
                <Legende farbe="var(--c-warn)" text="fehlgeschlagen" />
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 104 }}>
              {(zahlen?.proStunde ?? []).map((s, i) => (
                <div
                  key={i}
                  title={`Abschnitt ${String(i + 1)}: ${String(s.ok + s.fehler)} Aufrufe, ${String(s.fehler)} Fehler`}
                  style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "flex-end", gap: 1, height: "100%", opacity: s.fehler > 0 ? 1 : 0.62 }}
                >
                  {/* Ein einzelner Fehler bleibt sichtbar: mindestens zwei Prozent Höhe. */}
                  <div style={{ background: "var(--c-warn)", borderRadius: "1px 1px 0 0", height: s.fehler === 0 ? "0%" : `${Math.max((s.fehler / maxStunde) * 100, 2).toFixed(1)}%` }} />
                  <div style={{ background: "var(--c-akzent)", borderRadius: s.fehler === 0 ? 1 : "0 0 1px 1px", height: `${((s.ok / maxStunde) * 100).toFixed(1)}%` }} />
                </div>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span className="font-mono" style={{ fontSize: 10, opacity: 0.64 }}>vor {zeitraumText}</span>
              <span className="font-mono" style={{ fontSize: 10, opacity: 0.64 }}>jetzt</span>
            </div>
          </Glaskarte>

          <div style={{ display: "grid", gridTemplateColumns: "minmax(430px,1fr) minmax(430px,1fr)", gap: 14, alignItems: "start" }}>
            <Glaskarte style={{ overflow: "hidden" }}>
              <div style={{ display: "flex", gap: 12, padding: "14px 18px 12px", borderBottom: "1px solid rgb(255 255 255 / 0.1)" }}>
                <span className="mikro" style={{ flex: 1 }}>Endpunkte</span>
                <span className="mikro" style={{ width: 56, textAlign: "right" }}>Aufrufe</span>
                <span className="mikro" style={{ width: 48, textAlign: "right" }}>Fehler</span>
                <span className="mikro" style={{ width: 56, textAlign: "right" }}>p95</span>
              </div>
              {(zahlen?.jeEndpunkt ?? []).map((e) => (
                <div key={e.endpunkt} style={{ padding: "11px 18px", borderBottom: "1px solid rgb(255 255 255 / 0.05)", display: "flex", flexDirection: "column", gap: 7 }}>
                  <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                    <span className="font-mono" style={{ flex: 1, fontSize: 11.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {kurzerPfad(e.endpunkt)}
                    </span>
                    <span className="font-mono" style={{ width: 56, textAlign: "right", fontSize: "var(--t-mono)" }}>
                      {e.anzahl.toLocaleString("de-DE")}
                    </span>
                    <span className="font-mono" style={{ width: 48, textAlign: "right", fontSize: "var(--t-mono)", color: e.fehler > 0 ? "var(--c-warn)" : "rgb(255 255 255 / 0.34)" }}>
                      {e.fehler > 0 ? e.fehler : "—"}
                    </span>
                    <span className="font-mono" style={{ width: 56, textAlign: "right", fontSize: "var(--t-mono)", opacity: 0.68 }}>
                      {e.p95} ms
                    </span>
                  </div>
                  <div style={{ height: 3, borderRadius: 2, background: "rgb(255 255 255 / 0.08)", overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${((e.anzahl / maxEndpunkt) * 100).toFixed(1)}%`, background: e.fehler > 0 ? "rgb(0 165 135 / 0.75)" : "rgb(0 165 135 / 0.55)" }} />
                  </div>
                </div>
              ))}
            </Glaskarte>

            <Glaskarte style={{ overflow: "hidden" }}>
              <div style={{ display: "flex", gap: 10, padding: "11px 14px 11px 18px", borderBottom: "1px solid rgb(255 255 255 / 0.1)", alignItems: "center" }}>
                <span className="mikro" style={{ flex: 1 }}>Letzte Aufrufe</span>
                <Segmentgruppe
                  klein
                  gewaehlt={filter}
                  setzen={setFilter}
                  werte={[
                    { schluessel: "alle", text: "alle" },
                    { schluessel: "fehler", text: "Fehler" },
                    { schluessel: "ok", text: "erfolgreich" },
                  ]}
                />
              </div>
              <div style={{ maxHeight: 340, overflow: "auto" }}>
                {gefiltert.length === 0 ? (
                  /* Der Entwurf hat für diesen Fall nichts. Eine leere Liste ohne Satz
                     sieht aus, als sei das Laden hängengeblieben. */
                  <p style={{ padding: 22, fontSize: "var(--t-body)", opacity: 0.5, textAlign: "center" }}>
                    Keine Aufrufe in dieser Auswahl.
                  </p>
                ) : (
                  gefiltert.map((a) => (
                    <div key={a.id} style={{ display: "flex", alignItems: "center", gap: 11, padding: "9px 18px", borderBottom: "1px solid rgb(255 255 255 / 0.05)", background: a.status >= 400 ? "rgb(247 112 57 / 0.07)" : "transparent" }}>
                      <span aria-hidden style={{ width: 6, height: 6, borderRadius: "50%", background: a.status < 400 ? "var(--c-akzent)" : a.status < 500 ? "var(--c-warn)" : "var(--c-fehler)" }} />
                      <span style={{ display: "flex", flexDirection: "column", gap: 2, flex: 1, minWidth: 0 }}>
                        <span className="font-mono" style={{ fontSize: 11.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {kurzerPfad(a.endpunkt, a.itemId)}
                        </span>
                        {a.grund !== null && (
                          <span style={{ fontSize: 10.5, color: a.status >= 500 ? "var(--c-warn-text)" : "rgb(255 255 255 / 0.55)" }}>
                            {a.grund}
                          </span>
                        )}
                      </span>
                      <span className="font-mono" style={{ width: 34, textAlign: "right", fontSize: 11, color: a.status < 400 ? "rgb(255 255 255 / 0.72)" : a.status < 500 ? "var(--c-warn-text)" : "var(--c-fehler-text)" }}>
                        {a.status}
                      </span>
                      <span className="font-mono" style={{ width: 52, textAlign: "right", fontSize: 11, opacity: 0.64 }}>
                        {a.dauerMs >= 1000 ? `${(a.dauerMs / 1000).toFixed(1).replace(".", ",")} s` : `${String(a.dauerMs)} ms`}
                      </span>
                      <span className="font-mono" style={{ width: 52, textAlign: "right", fontSize: 11, opacity: 0.64 }}>
                        {new Date(a.zeitpunkt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </Glaskarte>
          </div>
        </>
      )}
    </div>
  );
}

/** Aus `/c/:schluessel/:name/product/:itemId/values` wird `/product/{itemId}/values`. */
function kurzerPfad(endpunkt: string, itemId?: string | null): string {
  const kurz = endpunkt.replace("/c/:schluessel/:name", "");
  return itemId == null ? kurz : kurz.replace(":itemId", itemId);
}

function Kachel({
  name,
  wert,
  einheit,
  fuss,
  farbe,
}: {
  name: string;
  wert: string;
  einheit?: string;
  fuss: string;
  farbe?: string;
}) {
  return (
    <Glaskarte style={{ padding: "15px 17px", display: "flex", flexDirection: "column", gap: 8 }}>
      <span className="mikro">{name}</span>
      <span style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
        <span className="font-mono" style={{ fontSize: 26, letterSpacing: "-.018em", lineHeight: 1, color: farbe ?? "#fff" }}>
          {wert}
        </span>
        {einheit !== undefined && (
          <span className="font-mono" style={{ fontSize: "var(--t-mono)", opacity: 0.64 }}>{einheit}</span>
        )}
      </span>
      <span style={{ fontSize: 11, letterSpacing: ".01em", opacity: 0.64 }}>{fuss}</span>
    </Glaskarte>
  );
}

function Legende({ farbe, text }: { farbe: string; text: string }) {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <span aria-hidden style={{ width: 8, height: 8, borderRadius: 2, background: farbe }} />
      <span style={{ fontSize: 11, opacity: 0.68 }}>{text}</span>
    </span>
  );
}
