import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { api, ApiError } from "@/api/client";
import {
  Bereichskopf,
  Bestaetigung,
  Glaskarte,
  Knopf,
  KopierKnopf,
  Leerzustand,
  Suchfeld,
  ankerVon,
} from "@/bausteine/Bausteine";
import { Fussleiste } from "@/components/Fussleiste";
import { Marke } from "@/components/Marke";
import { Sprachknopf } from "@/components/Sprachknopf";
import { groesseLesbar } from "@/lib/utils";
import { useAnsicht } from "@/store/ansicht";
import { useAuth } from "@/store/auth";

interface Konnektor {
  readonly id: string;
  readonly name: string;
  readonly status: string;
  readonly schluessel: string;
  readonly basisAdresse: string;
}

interface Kontingente {
  readonly konnektoren: { belegt: number; grenze: number };
  readonly ablageBytes: { belegt: number; grenze: number };
  readonly assets: { belegt: number; grenze: number };
}

/**
 * Die Konnektorliste.
 *
 * **Sie hat keinen eigenen Entwurf.** Der Bildschirm aus dem UI-UX-Briefing ist mit dem
 * Nachtrag vom 12.08.2026 gestrichen; die sieben Entwürfe von Claude Design zeigen alle
 * einen bereits geöffneten Konnektor. Trotzdem ist das der erste Bildschirm nach der
 * Anmeldung, also der meistgesehene, und er hat sich deshalb an dieselbe Sprache zu halten
 * wie die anderen sechs: ein Bereichskopf als Glaskarte mit Kennzahlen rechts, darunter eine
 * Glaskarte mit einer Werkzeugleiste und Zeilen mit Trennlinie und Überfahreffekt. Genau der
 * Aufbau aus `AXON Connector Dokumente.dc.html`.
 *
 * Bis zum 12.08.2026 stand hier das Gerüst aus Auftrag 1: eine nackte Überschrift auf dem
 * Grund und Zeilen über die volle Fensterbreite. Auf einem breiten Bildschirm lagen Name und
 * Knöpfe drei Meter auseinander.
 *
 * **Und es führte kein Weg hinein.** Die Zeile trug „Adresse kopieren" und „Entfernen", aber
 * nichts, was einen Konnektor öffnet. Der Wechsel über die Kopfzeile setzt einen bereits
 * geöffneten voraus; wer sich anmeldete, kam also nicht an seine Daten. Die ganze Zeile ist
 * jetzt der Weg hinein.
 */
export function KonnektorenRoute() {
  const { benutzer, abmelden } = useAuth();
  const sprache = useAnsicht((z) => z.sprache);
  const navigate = useNavigate();
  const [liste, setListe] = useState<Konnektor[]>([]);
  const [kontingente, setKontingente] = useState<Kontingente | null>(null);
  const [name, setName] = useState("");
  const [suche, setSuche] = useState("");
  const [fehler, setFehler] = useState<string | null>(null);
  const [laedtErstmals, setLaedtErstmals] = useState(true);
  const [frage, setFrage] = useState<{ k: Konnektor; anker: { x: number; y: number } } | null>(
    null,
  );

  /**
   * `still` lässt den Ladehinweis weg.
   *
   * Ein Ladehinweis ist beim **ersten** Laden richtig und beim Nachladen falsch: die Daten
   * stehen dann ja schon da, und eine eingeschobene Zeile schöbe die Liste um ihre eigene
   * Höhe hin und zurück. Das sieht aus wie ein Fehler in der Grafik.
   */
  const neuLaden = useCallback(async (still = false) => {
    if (!still) setLaedtErstmals(true);
    try {
      const antwort = await api<{ konnektoren: Konnektor[]; kontingente: Kontingente }>(
        "/api/konnektoren",
      );
      setListe(antwort.konnektoren);
      setKontingente(antwort.kontingente);
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : "Die Liste ließ sich nicht laden.");
    } finally {
      setLaedtErstmals(false);
    }
  }, []);

  useEffect(() => {
    void neuLaden();
  }, [neuLaden]);

  const gefiltert = useMemo(() => {
    const s = suche.trim().toLowerCase();
    return s === "" ? liste : liste.filter((k) => k.name.toLowerCase().includes(s));
  }, [liste, suche]);

  const voll =
    kontingente !== null && kontingente.konnektoren.belegt >= kontingente.konnektoren.grenze;

  async function anlegen(ereignis: React.FormEvent) {
    ereignis.preventDefault();
    setFehler(null);
    try {
      const neu = await api<Konnektor>("/api/konnektoren", {
        method: "POST",
        body: { name: name.trim() },
      });
      setName("");
      await neuLaden(true);
      // Wer einen Konnektor anlegt, will hinein. Ihn danach in der Liste suchen zu lassen
      // wäre ein Schritt, den niemand braucht.
      void navigate(`/k/${neu.id}/assets`);
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : "Anlegen ist gescheitert.");
    }
  }

  async function entfernen(k: Konnektor) {
    setFehler(null);
    setFrage(null);
    try {
      await api(`/api/konnektoren/${k.id}`, { method: "DELETE" });
      await neuLaden(true);
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : "Löschen ist gescheitert.");
    }
  }

  return (
    <div
      className="relative z-3"
      style={{
        height: "100vh",
        display: "grid",
        gridTemplateRows: "auto 1fr",
        paddingBottom: "var(--h-fussleiste)",
        boxSizing: "border-box",
      }}
    >
      <header
        data-glas
        className="flex items-center gap-5"
        style={{
          height: "var(--h-kopfzeile)",
          padding: "0 20px 0 24px",
          borderRadius: 0,
          borderWidth: "0 0 1px 0",
        }}
      >
        <Marke />
        <div className="ml-auto flex items-center gap-4">
          <Sprachknopf />
          <Knopf art="still" onClick={() => void abmelden()} style={{ padding: "6px 12px" }}>
            Abmelden
          </Knopf>
          <span
            title={benutzer?.name}
            className="flex items-center justify-center"
            style={{
              width: 30,
              height: 30,
              borderRadius: "50%",
              border: "1px solid var(--glas-rand)",
              fontSize: "11px",
              letterSpacing: ".06em",
              flex: "none",
            }}
          >
            {(benutzer?.name ?? "?").slice(0, 2).toUpperCase()}
          </span>
        </div>
      </header>

      <main
        style={{
          overflow: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 14,
          padding: "22px 22px 14px",
          minWidth: 0,
        }}
      >
        {/*
          Eine Breitengrenze, die die sechs Bereiche nicht brauchen: dort füllt ein Raster
          oder ein Diagramm die Fläche. Eine Liste aus drei Zeilen tut das nicht, und über
          1180 px liegen Name und Knöpfe so weit auseinander, dass der Blick die Zeile
          verliert.

          **Mittig, nicht links.** Links angeschlagen sieht die Spalte auf einem breiten
          Bildschirm nach abgeschnitten aus, als fehlte rechts noch etwas. Mittig liest sie
          sich als gesetzte Entscheidung.
        */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 14,
            width: "100%",
            maxWidth: 1180,
            margin: "0 auto",
            minHeight: 0,
          }}
        >
          <Bereichskopf
            titel="Konnektoren"
            kennzahlen={
              kontingente === null
                ? []
                : [
                    {
                      wert: `${String(kontingente.konnektoren.belegt)} / ${String(kontingente.konnektoren.grenze)}`,
                      label: "Konnektoren",
                      farbe: voll ? "var(--c-warn)" : undefined,
                    },
                    {
                      wert: groesseLesbar(kontingente.ablageBytes.belegt),
                      label: `von ${groesseLesbar(kontingente.ablageBytes.grenze)} Ablage`,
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
            <form
              onSubmit={anlegen}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "11px 12px",
                borderBottom: "1px solid rgb(255 255 255 / 0.16)",
                flex: "none",
              }}
            >
              <Suchfeld
                wert={suche}
                setzen={setSuche}
                platzhalter="Konnektor suchen"
                breite={{ width: 260, flex: "none" }}
              />
              <div style={{ flex: 1 }} />
              <input
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                }}
                placeholder="name-des-konnektors"
                className="font-mono outline-none"
                style={{
                  width: 240,
                  padding: "7px 11px",
                  borderRadius: "var(--radius-knopf)",
                  border: "1px solid var(--glas-rand)",
                  background: "rgb(255 255 255 / 0.05)",
                  fontSize: "var(--t-mono)",
                  color: "var(--c-schrift)",
                }}
              />
              <Knopf
                art="haupt"
                disabled={name.trim() === "" || voll}
                titel={
                  voll
                    ? "Das Kontingent ist ausgeschöpft. Erst einen Konnektor entfernen."
                    : undefined
                }
                style={{ padding: "7px 14px" }}
              >
                Anlegen
              </Knopf>
            </form>

            {laedtErstmals ? (
              <p style={{ padding: "18px 14px", color: "var(--c-schrift-stiller)" }}>
                Konnektoren werden geladen.
              </p>
            ) : liste.length === 0 ? (
              <Leerzustand
                titel="Noch kein Konnektor"
                text={
                  "Ein Konnektor bündelt ein Datenmodell, seine Assets und die Dokumente dazu " +
                  "unter einer Adresse. Der erste entsteht über das Feld oben rechts; danach " +
                  "führt der Weg über Einstellungen und eine Excel-Datei oder direkt ins Raster."
                }
              />
            ) : gefiltert.length === 0 ? (
              <Leerzustand
                titel="Kein Treffer"
                text={`Kein Konnektor trägt „${suche}" im Namen. Die Suche greift nur auf den Namen, nicht auf den Inhalt.`}
              />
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

      {frage !== null && (
        <Bestaetigung
          anker={frage.anker}
          titel={`„${frage.k.name}" entfernen`}
          text={
            "Datenmodell, Assets, Werte und alle Dokumente dieses Konnektors werden gelöscht. " +
            "Die Adresse antwortet danach mit 401, auch wenn sie in einer DTI-Instanz noch " +
            "eingetragen ist. Das lässt sich nicht rückgängig machen."
          }
          ja={() => void entfernen(frage.k)}
          abbrechen={() => {
            setFrage(null);
          }}
        />
      )}

      <Fussleiste sprache={sprache === "en" ? "en-GB" : "de-DE"} />
    </div>
  );
}

/**
 * Eine Zeile der Liste.
 *
 * Die **ganze** Zeile öffnet, nicht ein Knopf am Rand: die Zeilen der Entwürfe sind überall
 * anklickbar, und ein Ziel von 1100 mal 44 Pixeln ist leichter zu treffen als eines von 70
 * mal 30. Die beiden Knöpfe rechts halten den Klick auf, damit ein Kopieren nicht nebenbei
 * den Konnektor öffnet.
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
        background: ueber ? "rgb(255 255 255 / 0.07)" : "transparent",
        borderBottom: "1px solid rgb(255 255 255 / 0.05)",
        transition: "background 130ms",
      }}
    >
      <span style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0, flex: 1 }}>
        <span style={{ fontSize: "var(--t-body)", fontWeight: 500 }}>{k.name}</span>
        {/*
          Die Adresse trägt den Schlüssel und ist damit selbst das Zugangsdatum. Auf diesem
          Bildschirm steht sie trotzdem im Klartext: hier wird sie kopiert und weitergegeben,
          und ein maskierter Wert, den man erst aufdecken muss, wäre an dieser Stelle nur im
          Weg. Verborgen wird sie in den Einstellungen des Konnektors.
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
        <KopierKnopf text={k.basisAdresse} titel="Adresse kopieren" />
        <button
          onClick={(e) => {
            fragen(e.currentTarget);
          }}
          style={{
            padding: "6px 12px",
            borderRadius: "var(--radius-knopf)",
            border: "1px solid rgb(226 59 78 / 0.4)",
            background: "transparent",
            color: "var(--c-fehler-text)",
            fontSize: "var(--t-ui)",
            cursor: "pointer",
          }}
        >
          Entfernen
        </button>
      </span>
    </div>
  );
}
