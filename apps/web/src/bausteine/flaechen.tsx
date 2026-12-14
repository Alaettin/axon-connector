import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import type { Beanstandung } from "@/daten/typen";
import { Knopf } from "./knoepfe";

/** Eine Glaskarte. `data-glas` ist Pflicht, siehe den Kommentar in `tokens.css`. */
export function Glaskarte({
  children,
  style,
  className,
  title,
  onDragOver,
  onDrop,
}: {
  children: ReactNode;
  style?: CSSProperties;
  className?: string;
  /** Ein erklärender Hinweis beim Überfahren, etwa für eine Kennzahl wie p95. */
  title?: string;
  /** Für Flächen, in denen Spalten oder Zeilen verschoben werden. */
  onDragOver?: (e: DragEvent) => void;
  onDrop?: (e: DragEvent) => void;
}) {
  return (
    <div
      data-glas
      className={className}
      title={title}
      onDragOver={onDragOver}
      onDrop={onDrop}
      style={{ borderRadius: "var(--radius-karte)", ...style }}
    >
      {children}
    </div>
  );
}

/** Der Kopfblock eines Bereichs: Titel links, Kennzahlen rechts. */
export function Bereichskopf({
  titel,
  kennzahlen = [],
  nebenTitel,
  untertitel,
  rechts,
}: {
  titel: string;
  /** Ein Satz unter dem Titel, etwa der Überblick über den Bestand. */
  untertitel?: ReactNode;
  kennzahlen?: { wert: string; label: string; farbe?: string }[];
  /**
   * Was zum Titel gehört und deshalb **neben** ihm steht, nicht am anderen Ende der Zeile:
   * die Basis-Adresse im API-Bereich ist keine Bedienung, sondern die Angabe, um die es auf
   * dem ganzen Bildschirm geht. Rechts, zwischen Titel und Kennzahlen, sah sie aus wie ein
   * Rest und wurde beschnitten.
   */
  nebenTitel?: ReactNode;
  rechts?: ReactNode;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 24,
        flex: "none",
        padding: "2px 0 0",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, minWidth: 0 }}>
          <h1
            className="font-mark"
            style={{
              fontSize: "var(--t-page)",
              letterSpacing: "var(--tr-page)",
              fontWeight: 700,
              lineHeight: 1.15,
              margin: 0,
              flex: "none",
              color: "var(--c-schrift)",
            }}
          >
            {titel}
          </h1>
          {nebenTitel}
        </div>
        {/*
        Kennzahlen als Satz unter dem Titel, nicht als große Zahlen am rechten Rand: dort
        lesen sie sich wie ein Armaturenbrett, auf einem Bildschirm, der zum Arbeiten da ist.
      */}
        {(untertitel !== undefined || kennzahlen.length > 0) && (
          <span style={{ fontSize: "var(--t-body)", color: "var(--c-schrift-still)" }}>
            {untertitel ?? kennzahlen.map((k) => `${k.wert} ${k.label}`).join(" · ")}
          </span>
        )}
      </div>
      {rechts}
    </div>
  );
}

/**
 * Eine Zahl mit ihrer Beschriftung darunter, wie sie in jeder Vorschau steht.
 */
export function Zahl({ wert, text }: { wert: number | string; text: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
      <span className="font-mono" style={{ fontSize: 18 }}>
        {wert}
      </span>
      <span className="mikro">{text}</span>
    </div>
  );
}

/**
 * Eine Beanstandung aus einer eingelesenen Tabelle: Fehler rot, Warnung orange.
 *
 * Der Unterschied ist keine Farbfrage: ein Fehler sperrt das Übernehmen, eine Warnung nicht.
 */
export function Beanstandungszeile({ b }: { b: Beanstandung }) {
  const { t } = useTranslation();
  const istFehler = b.art === "fehler";
  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 8,
        padding: "8px 10px",
        borderRadius: 4,
        background: istFehler ? "rgb(194 78 30 / 0.12)" : "rgb(247 112 57 / 0.12)",
        border: `1px solid ${istFehler ? "rgb(194 78 30 / 0.45)" : "rgb(247 112 57 / 0.45)"}`,
      }}
    >
      <span
        aria-hidden
        style={{
          width: 6,
          height: 6,
          borderRadius: "50%",
          marginTop: 5,
          flex: "none",
          background: istFehler ? "var(--c-fehler)" : "var(--c-warn)",
        }}
      />
      <span style={{ fontSize: "var(--t-ui)", lineHeight: 1.45 }}>
        {b.zeile !== undefined && (
          <span className="font-mono" style={{ opacity: 0.7, marginRight: 6 }}>
            {t("bausteine.zeile", { nummer: b.zeile })}
          </span>
        )}
        {b.text}
      </span>
    </div>
  );
}

/** Die Werkzeugleiste über einer Tabelle. */
export function Werkzeugleiste({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 10,
        flex: "none",
      }}
    >
      {children}
    </div>
  );
}

/**
 * Der Ladehinweis: ein drehender Ring, mittig, mit einem Satz darunter.
 *
 * **Er ist nicht dasselbe wie ein leerer Zustand, und das war der Fehler.** Solange die
 * Antwort noch unterwegs ist, sieht ein Bestand mit hundert Dateien genauso aus wie einer
 * ohne, und der Leerzustand behauptet dann „noch keine Dokumente" über etwas, das gleich
 * dasteht. Wer das einmal liest, glaubt beim zweiten Mal auch dem richtigen Leerzustand
 * nicht mehr.
 *
 * `prefers-reduced-motion` hält den Schimmer an, das steht in `tokens.css` global.
 */
export function Ladeanzeige({ text, zeilen = 5 }: { text?: string; zeilen?: number }) {
  // Ein Skelett in der Form einer Liste: der Bildschirm springt beim Eintreffen der Daten
  // nicht von einem Kreisel in der Mitte auf Zeilen oben. Der Text bleibt für Vorleser.
  const breiten = [62, 48, 71, 39, 56, 66, 44];
  return (
    <div role="status" style={{ display: "flex", flexDirection: "column", padding: "8px 0" }}>
      {Array.from({ length: zeilen }, (_, i) => (
        <div key={i} aria-hidden className="skelett-zeile">
          <span className="skelett" style={{ width: `${String(breiten[i % breiten.length])}%` }} />
          <span className="skelett" style={{ width: 90, marginLeft: "auto" }} />
        </div>
      ))}
      {text !== undefined && <span className="sr-only">{text}</span>}
    </div>
  );
}

/**
 * Ein leerer Zustand.
 *
 * **Die Entwürfe kennen keinen.** Sie starten immer mit gefüllten Daten, ein frisch
 * angelegter Konnektor ist aber leer, und das ist der erste Bildschirm, den ein neuer
 * Nutzer sieht. Er zeigt deshalb den Weg und behauptet nicht, es sei etwas kaputt.
 */
export function Leerzustand({
  titel,
  text,
  aktion,
}: {
  titel: string;
  text: string;
  aktion?: ReactNode;
}) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 12,
        padding: "64px 24px",
        textAlign: "center",
      }}
    >
      <span
        className="font-mark"
        style={{ fontSize: 22, fontWeight: 500, letterSpacing: "-.014em" }}
      >
        {titel}
      </span>
      <span
        style={{
          fontSize: "var(--t-body)",
          lineHeight: 1.55,
          color: "var(--c-schrift-still)",
          maxWidth: "46ch",
          textWrap: "pretty",
        }}
      >
        {text}
      </span>
      {aktion !== undefined && <div style={{ marginTop: 6 }}>{aktion}</div>}
    </div>
  );
}

/**
 * Der Zähler „n Änderungen offen" samt Speichern-Knopf.
 *
 * Er ist der Grund, warum die Bearbeitungs-API eine **Sammeländerung** ist und kein Endpunkt
 * je Feld: hier klickt jemand einmal, und alles geht zusammen hinaus.
 */
export function Aenderungszaehler({
  anzahl,
  speichern,
  verwerfen,
  laeuft,
}: {
  anzahl: number;
  speichern: () => void;
  /** Ohne diesen Weg fehlt der Knopf „Verwerfen". */
  verwerfen?: () => void;
  laeuft: boolean;
}) {
  const { t } = useTranslation();
  /*
   * „Gespeichert" kurz bestätigen, sobald ein Speichern ohne Rest endet. Hängt am Übergang
   * von „läuft" zu „fertig", nicht an der Zahl: auch Verwerfen bringt sie auf null, und das
   * ist kein Speichern.
   */
  const [bestaetigt, setBestaetigt] = useState(false);
  const lief = useRef(false);
  useEffect(() => {
    if (lief.current && !laeuft && anzahl === 0) setBestaetigt(true);
    lief.current = laeuft;
  }, [laeuft, anzahl]);
  useEffect(() => {
    if (!bestaetigt) return;
    const uhr = window.setTimeout(() => {
      setBestaetigt(false);
    }, 2200);
    return () => {
      window.clearTimeout(uhr);
    };
  }, [bestaetigt]);

  if (anzahl === 0 && !bestaetigt) return null;
  return (
    <div className="speicherleiste" role="status">
      {anzahl === 0 ? (
        <span>{t("bausteine.gespeichert")}</span>
      ) : (
        <>
          <span>{t("bausteine.aenderungOffen", { count: anzahl })}</span>
          {verwerfen !== undefined && (
            <button
              type="button"
              className="speicherleiste-verwerfen"
              onClick={verwerfen}
              disabled={laeuft}
            >
              {t("allgemein.verwerfen")}
            </button>
          )}
          <Knopf art="haupt" onClick={speichern} disabled={laeuft}>
            {t(laeuft ? "bausteine.speichertLaeuft" : "allgemein.speichern")}
          </Knopf>
        </>
      )}
    </div>
  );
}
