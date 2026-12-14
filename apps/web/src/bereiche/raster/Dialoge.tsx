import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AnkerPopover, Knopf, Suchfeld } from "@/bausteine/Bausteine";
import type { DateiEintrag } from "@/daten/typen";

/** Ein kleiner Dialog für genau ein Feld: neue Kennung, neue Bezeichnung. */
export function Kennungsdialog({
  titel,
  satz,
  platzhalter,
  wert,
  setzen,
  bestaetigen,
  abbrechen,
  pruefen,
}: {
  titel: string;
  satz: string;
  platzhalter: string;
  wert: string;
  setzen: (w: string) => void;
  bestaetigen: () => void;
  abbrechen: () => void;
  /** Gibt einen Fehlertext zurück oder `null`. Ohne Prüfung ist jede Eingabe zulässig. */
  pruefen?: (w: string) => string | null;
}) {
  const { t } = useTranslation();
  const fehler = pruefen?.(wert) ?? null;
  const gueltig = wert.trim() !== "" && fehler === null;
  return (
    <div
      onClick={abbrechen}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 8,
        background: "rgb(27 29 38 / 0.32)",
        display: "grid",
        placeItems: "center",
        padding: 48,
      }}
    >
      <form
        onClick={(e) => {
          e.stopPropagation();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          if (gueltig) bestaetigen();
        }}
        style={{
          width: 420,
          maxWidth: "100%",
          display: "flex",
          flexDirection: "column",
          gap: 12,
          padding: "20px 22px 22px",
          borderRadius: 10,
          background: "var(--c-dialog)",
          border: "1px solid rgb(27 29 38 / 0.121)",
          boxShadow: "0 30px 90px rgb(27 29 38 / 0.14)",
        }}
      >
        <span className="font-mark" style={{ fontSize: 20, fontWeight: 500 }}>
          {titel}
        </span>
        <span
          style={{
            fontSize: "var(--t-ui)",
            lineHeight: 1.5,
            color: "var(--c-schrift-still)",
            textWrap: "pretty",
          }}
        >
          {satz}
        </span>
        <input
          autoFocus
          value={wert}
          onChange={(e) => {
            setzen(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") abbrechen();
          }}
          placeholder={platzhalter}
          className="font-mono outline-none"
          style={{
            padding: "9px 11px",
            borderRadius: "var(--radius-feld)",
            border: `1px solid ${
              wert === ""
                ? "var(--glas-rand)"
                : fehler === null
                  ? "rgb(0 165 135 / 0.6)"
                  : "rgb(247 112 57 / 0.7)"
            }`,
            background: "rgb(27 29 38 / 0.045)",
            color: "var(--c-schrift)",
            fontSize: "var(--t-mono)",
          }}
        />
        {/*
          Der Hinweis steht **unter dem Feld und beim Tippen**, nicht als Fehler nach dem
          Absenden: eine abgewiesene Kennung nach dem Speichern kostet den ganzen Vorgang.
        */}
        {fehler !== null && (
          <span style={{ fontSize: 11, lineHeight: 1.4, color: "var(--c-warn)" }}>{fehler}</span>
        )}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 2 }}>
          <Knopf art="still" onClick={abbrechen} style={{ color: "var(--c-schrift)" }}>
            {t("allgemein.abbrechen")}
          </Knopf>
          <Knopf art="haupt" typ="submit" disabled={!gueltig}>
            {t("allgemein.einfuegen")}
          </Knopf>
        </div>
      </form>
    </div>
  );
}

/**
 * Die Dateiwahl für eine Dokumentzelle, nach `Assets und Werte.dc.html:453-477`.
 *
 * Es gibt hier **keinen Dateidialog**. Zugeordnet wird aus dem, was im Bereich Dokumente
 * hochgeladen wurde; eine zweite Hochladestelle mitten im Raster hieße, dass dieselbe Datei
 * mehrfach im Bestand liegt und niemand mehr weiß, welche der beiden die gepflegte ist.
 */
export function Dokumentwahl({
  anker,
  name,
  dateien,
  suche,
  setSuche,
  gewaehlt,
  waehlen,
  schliessen,
}: {
  anker: { x: number; y: number };
  name: string;
  dateien: DateiEintrag[];
  suche: string;
  setSuche: (s: string) => void;
  gewaehlt: string | null | undefined;
  waehlen: (id: string | null) => void;
  schliessen: () => void;
}) {
  const { t } = useTranslation();
  const suchtext = suche.trim().toLowerCase();
  const gefiltert =
    suchtext === "" ? dateien : dateien.filter((d) => d.name.toLowerCase().includes(suchtext));

  return (
    <AnkerPopover anker={anker} breite={360} schliessen={schliessen}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
        <span className="mikro" style={{ flex: 1 }}>
          {t("assets.ausDokumenten")}
        </span>
        <span className="font-mono" style={{ fontSize: 10.5, opacity: 0.64 }}>
          {name}
        </span>
      </div>

      <Suchfeld
        wert={suche}
        setzen={setSuche}
        platzhalter={t("assets.dateiname")}
        breite={{ width: "100%" }}
      />

      <div style={{ maxHeight: 220, overflow: "auto", margin: "0 -4px" }}>
        {dateien.length === 0 ? (
          <p
            style={{
              padding: "10px 6px",
              fontSize: "var(--t-ui)",
              color: "var(--c-schrift-still)",
              lineHeight: 1.5,
            }}
          >
            {t("assets.keineDateien")}
          </p>
        ) : gefiltert.length === 0 ? (
          <p
            style={{
              padding: "10px 6px",
              fontSize: "var(--t-ui)",
              color: "var(--c-schrift-still)",
            }}
          >
            {t("assets.keinDateiname")}
          </p>
        ) : (
          gefiltert.map((d) => (
            <Dateizeile
              key={d.id}
              datei={d}
              drin={d.id === gewaehlt}
              waehlen={() => {
                waehlen(d.id);
              }}
            />
          ))
        )}
      </div>

      <button
        onClick={() => {
          waehlen(null);
        }}
        disabled={gewaehlt == null}
        style={{
          padding: "7px 12px",
          borderRadius: "var(--radius-knopf)",
          border: "1px solid var(--glas-rand)",
          background: "transparent",
          color: gewaehlt == null ? "rgb(27 29 38 / 0.165)" : "var(--c-schrift-still)",
          fontSize: "var(--t-ui)",
          cursor: gewaehlt == null ? "default" : "pointer",
        }}
      >
        {t("assets.zuordnungEntfernen")}
      </button>
    </AnkerPopover>
  );
}

export function Dateizeile({
  datei,
  drin,
  waehlen,
}: {
  datei: DateiEintrag;
  drin: boolean;
  waehlen: () => void;
}) {
  const [ueber, setUeber] = useState(false);
  return (
    <button
      onClick={waehlen}
      onMouseEnter={() => {
        setUeber(true);
      }}
      onMouseLeave={() => {
        setUeber(false);
      }}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 9,
        width: "100%",
        padding: "7px 6px",
        borderRadius: 5,
        border: 0,
        textAlign: "left",
        cursor: "pointer",
        transition: "background 120ms",
        background: drin
          ? "var(--c-akzent-flaeche)"
          : ueber
            ? "rgb(27 29 38 / 0.055)"
            : "transparent",
      }}
    >
      <span
        aria-hidden
        style={{
          width: 13,
          height: 13,
          flex: "none",
          borderRadius: 3,
          border: `1px solid ${drin ? "rgb(0 165 135 / 0.7)" : "rgb(27 29 38 / 0.165)"}`,
          background: drin ? "var(--c-akzent)" : "transparent",
        }}
      />
      <span
        aria-hidden
        style={{
          width: 22,
          height: 16,
          flex: "none",
          borderRadius: 2,
          background:
            "repeating-linear-gradient(135deg, rgb(27 29 38 / 0.088) 0 3px, transparent 3px 6px)",
        }}
      />
      <span
        className="font-mono"
        style={{
          flex: 1,
          minWidth: 0,
          fontSize: "var(--t-mono)",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {datei.name}
      </span>
    </button>
  );
}
