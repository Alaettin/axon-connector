import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useOutletContext } from "react-router";
import { api, ApiError } from "@/api/client";
import {
  Bereichskopf,
  Glaskarte,
  Hinweiszeichen,
  Ladeanzeige,
  Leerzustand,
  Segmentgruppe,
} from "@/bausteine/Bausteine";
import { useAnsicht } from "@/store/ansicht";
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
  const { t } = useTranslation();
  const sprache = useAnsicht((z) => z.sprache);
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
        setFehler(ursache instanceof ApiError ? ursache.text : t("monitoring.fehlerLaden"));
      }
    })();
  }, [konnektor.id, zeitraum]);

  const quote = zahlen === null || zahlen.gesamt === 0 ? 0 : (zahlen.fehler / zahlen.gesamt) * 100;
  const gefaltet = zahlen?.gefaltet ?? 0;
  // Tausendertrennung und Zeitformat folgen der Oberflächensprache.
  const zahlenraum = sprache === "en" ? "en-GB" : "de-DE";
  const maxStunde = Math.max(1, ...(zahlen?.proStunde ?? []).map((s) => s.ok + s.fehler));
  const maxEndpunkt = Math.max(1, ...(zahlen?.jeEndpunkt ?? []).map((e) => e.anzahl));

  const gefiltert = (zahlen?.letzte ?? []).filter((a) =>
    filter === "alle" ? true : filter === "fehler" ? a.status >= 400 : a.status < 400,
  );

  const zeitraumText = t(`monitoring.zeitraum${zeitraum}`);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 14,
        padding: "22px 22px 14px",
        minHeight: 0,
        flex: 1,
      }}
    >
      <Bereichskopf
        titel={t("monitoring.titel")}
        rechts={
          <Segmentgruppe
            gewaehlt={zeitraum}
            setzen={setZeitraum}
            werte={[
              { schluessel: "24", text: t("monitoring.24h") },
              { schluessel: "168", text: t("monitoring.7t") },
              { schluessel: "720", text: t("monitoring.30t") },
            ]}
          />
        }
      />

      {fehler !== null && (
        <span role="alert" style={{ color: "var(--c-fehler-text)" }}>{fehler}</span>
      )}

      {zahlen === null ? (
        <Glaskarte style={{ flex: 1 }}>
          <Ladeanzeige text={t("monitoring.laedt")} />
        </Glaskarte>
      ) : zahlen.gesamt === 0 ? (
        <Glaskarte style={{ flex: 1 }}>
          <Leerzustand
            titel={t("monitoring.leerTitel")}
            text={t("monitoring.leerText", { zeitraum: zeitraumText })}
          />
        </Glaskarte>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 14 }}>
            <Kachel
              name={t("monitoring.aufrufe")}
              wert={(zahlen?.gesamt ?? 0).toLocaleString(zahlenraum)}
              fuss={t("monitoring.inDenLetzten", { zeitraum: zeitraumText })}
            />
            <Kachel
              name={t("monitoring.fehlerquote")}
              wert={quote.toFixed(2).replace(".", ",")}
              einheit="%"
              farbe={quote > 1 ? "var(--c-warn)" : "var(--c-akzent-hell)"}
              fuss={t("monitoring.vonAufrufen", {
                fehler: zahlen?.fehler ?? 0,
                gesamt: (zahlen?.gesamt ?? 0).toLocaleString(zahlenraum),
              })}
            />
            <Kachel
              hinweis={t("monitoring.p95Erklaerung")}
              name={t("monitoring.antwortzeit")}
              wert={String(zahlen?.p95 ?? 0)}
              einheit="ms"
              fuss={t(gefaltet > 0 ? "monitoring.medianNurEinzel" : "monitoring.median", {
                ms: zahlen?.p50 ?? 0,
              })}
            />
            <Kachel
              name={t("monitoring.endpunkte")}
              wert={String(zahlen?.jeEndpunkt.length ?? 0)}
              fuss={t("monitoring.mitAbruf")}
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
              {t("monitoring.gefaltet", {
                anzahl: gefaltet.toLocaleString(zahlenraum),
                mittel: Math.round((zahlen?.gefalteteDauerMs ?? 0) / gefaltet).toLocaleString(
                  zahlenraum,
                ),
              })}
            </span>
          )}

          <Glaskarte style={{ padding: "16px 18px 14px", display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span className="mikro">{t("monitoring.jeAbschnitt")}</span>
              <div style={{ display: "flex", gap: 16 }}>
                <Legende farbe="var(--c-akzent)" text={t("monitoring.beantwortet")} />
                <Legende farbe="var(--c-warn)" text={t("monitoring.fehlgeschlagen")} />
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 104 }}>
              {(zahlen?.proStunde ?? []).map((s, i) => (
                <div
                  key={i}
                  title={t("monitoring.abschnitt", {
                    n: i + 1,
                    aufrufe: s.ok + s.fehler,
                    fehler: s.fehler,
                  })}
                  style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "flex-end", gap: 1, height: "100%", opacity: s.fehler > 0 ? 1 : 0.62 }}
                >
                  {/* Ein einzelner Fehler bleibt sichtbar: mindestens zwei Prozent Höhe. */}
                  <div style={{ background: "var(--c-warn)", borderRadius: "1px 1px 0 0", height: s.fehler === 0 ? "0%" : `${Math.max((s.fehler / maxStunde) * 100, 2).toFixed(1)}%` }} />
                  <div style={{ background: "var(--c-akzent)", borderRadius: s.fehler === 0 ? 1 : "0 0 1px 1px", height: `${((s.ok / maxStunde) * 100).toFixed(1)}%` }} />
                </div>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span className="font-mono" style={{ fontSize: 10, opacity: 0.64 }}>{t("monitoring.vorZeitraum", { zeitraum: zeitraumText })}</span>
              <span className="font-mono" style={{ fontSize: 10, opacity: 0.64 }}>{t("monitoring.jetzt")}</span>
            </div>
          </Glaskarte>

          {/*
            Die beiden unteren Karten füllen den Rest der Höhe und scrollen **in sich**.
            Vorher endeten sie nach ihrem Inhalt und darunter blieb Leerraum bis zur Fußzeile;
            die Liste der letzten Aufrufe war zugleich auf 340 px gedeckelt und zeigte
            deshalb weniger, als Platz gewesen wäre.
          */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "minmax(430px,1fr) minmax(430px,1fr)",
              gap: 14,
              alignItems: "stretch",
              flex: 1,
              minHeight: 0,
            }}
          >
            <Glaskarte style={{ overflow: "auto", minHeight: 0 }}>
              <div style={{ display: "flex", gap: 12, padding: "14px 18px 12px", borderBottom: "1px solid rgb(255 255 255 / 0.1)" }}>
                <span className="mikro" style={{ flex: 1 }}>{t("monitoring.endpunkte")}</span>
                <span className="mikro" style={{ width: 56, textAlign: "right" }}>{t("monitoring.spalteAufrufe")}</span>
                <span className="mikro" style={{ width: 48, textAlign: "right" }}>{t("monitoring.spalteFehler")}</span>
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

            <Glaskarte style={{ display: "flex", flexDirection: "column", overflow: "hidden", minHeight: 0 }}>
              <div style={{ display: "flex", gap: 10, padding: "11px 14px 11px 18px", borderBottom: "1px solid rgb(255 255 255 / 0.1)", alignItems: "center", flex: "none" }}>
                <span className="mikro" style={{ flex: 1 }}>{t("monitoring.letzteAufrufe")}</span>
                <Segmentgruppe
                  klein
                  gewaehlt={filter}
                  setzen={setFilter}
                  werte={[
                    { schluessel: "alle", text: t("monitoring.filterAlle") },
                    { schluessel: "fehler", text: t("monitoring.filterFehler") },
                    { schluessel: "ok", text: t("monitoring.filterOk") },
                  ]}
                />
              </div>
              <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
                {gefiltert.length === 0 ? (
                  /* Der Entwurf hat für diesen Fall nichts. Eine leere Liste ohne Satz
                     sieht aus, als sei das Laden hängengeblieben. */
                  <p style={{ padding: 22, fontSize: "var(--t-body)", opacity: 0.5, textAlign: "center" }}>
                    {t("monitoring.keineInAuswahl")}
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
  hinweis,
}: {
  name: string;
  wert: string;
  einheit?: string;
  fuss: string;
  farbe?: string;
  /** Erklärt eine Kennzahl, deren Name allein nicht reicht. Siehe p95. */
  hinweis?: string;
}) {
  return (
    <Glaskarte style={{ padding: "15px 17px", display: "flex", flexDirection: "column", gap: 8 }}>
      <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span className="mikro">{name}</span>
        {hinweis !== undefined && <Hinweiszeichen text={hinweis} />}
      </span>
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
