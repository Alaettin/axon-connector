import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Kreuz, ankerVon } from "@/bausteine/Bausteine";
import type { Aenderung } from "@/daten/typen";
import type { Zeile } from "./zeilen";

/**
 * Was in einer Item-ID oder Property ID stehen darf.
 *
 * Dieselbe Regel wie im Dienst (`services/pruefungen.ts`, `KENNUNG_ERLAUBT`). Sie steht hier
 * ein zweites Mal, und das ist Absicht: verbindlich ist der Dienst, aber eine Kennung, die
 * erst beim Speichern zurückkommt, kostet den Nutzer den ganzen Sammelvorgang. Der Dienst
 * bleibt die Prüfstelle, die Oberfläche ist die Warnung davor.
 */
const ITEMID_ERLAUBT = /^[A-Za-z0-9_-]+$/;

/** Der Kopf einer Zeile: Ebene, Datenpunkt oder eine der Plus-Zeilen. */
export function Zeilenkopf({
  zeile,
  sprachen,
  ebeneEntwurf,
  setEbeneEntwurf,
  ebenenAnzahl,
  fragen,
  sofort,
  plusEbene,
  setPlusEbene,
  ebeneAnlegen,
  plusPunkt,
  setPlusPunkt,
  plusPunktFehler,
  plusTyp,
  setPlusTyp,
  punktAnlegen,
  gesperrt,
}: {
  zeile: Zeile;
  sprachen: string[];
  ebeneEntwurf: Record<number, string>;
  setEbeneEntwurf: (f: (v: Record<number, string>) => Record<number, string>) => void;
  ebenenAnzahl: number;
  fragen: (f: {
    anker: { x: number; y: number };
    titel: string;
    text: string;
    ja: () => void;
  }) => void;
  sofort: (liste: Aenderung[]) => void;
  plusEbene: string;
  setPlusEbene: (w: string) => void;
  ebeneAnlegen: () => void;
  plusPunkt: string;
  setPlusPunkt: (w: string) => void;
  plusPunktFehler: string | null;
  plusTyp: "property" | "document";
  setPlusTyp: (w: "property" | "document") => void;
  punktAnlegen: () => void;
  gesperrt: boolean;
}) {
  const { t } = useTranslation();

  if (zeile.art === "ebene") {
    const { level, name } = zeile;
    return (
      <>
        <span className="mikro" style={{ width: 64, flex: "none", whiteSpace: "nowrap" }}>
          {t("assets.ebeneKurz", { n: level })}
        </span>
        <EbenenName
          name={ebeneEntwurf[level] ?? name}
          geaendert={ebeneEntwurf[level] !== undefined}
          setzen={(w) => {
            setEbeneEntwurf((v) => ({ ...v, [level]: w }));
          }}
        />
        {/*
          Das Löschkreuz gibt es nur, solange mehr als eine Ebene übrig ist. Ohne eine einzige
          Ebene ließe sich der Bestand nicht mehr als Excel-Blatt schreiben.
        */}
        {ebenenAnzahl > 1 && (
          <span className="nur-ueber">
            <Kreuz
              titel={t("assets.ebeneEntfernenTitel", { name })}
              onClick={(el) => {
                fragen({
                  anker: ankerVon(el, 340, 220),
                  titel: t("assets.ebeneEntfernenTitel", { name }),
                  text: t("assets.ebeneEntfernenText"),
                  ja: () => {
                    sofort([{ art: "ebene-weg", level }]);
                  },
                });
              }}
            />
          </span>
        )}
      </>
    );
  }

  if (zeile.art === "plusEbene") {
    return (
      <input
        className="plus-feld"
        value={plusEbene}
        aria-label={t("assets.plusEbeneHinweis")}
        title={t("assets.plusEbeneHinweis")}
        placeholder={t("assets.plusEbene")}
        disabled={gesperrt}
        style={{ height: 28 }}
        onChange={(e) => {
          setPlusEbene(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") setPlusEbene("");
          if (e.key === "Enter") ebeneAnlegen();
        }}
      />
    );
  }

  if (zeile.art === "plusPunkt") {
    return (
      <>
        <input
          className="plus-feld font-mono"
          value={plusPunkt}
          aria-invalid={plusPunktFehler !== null}
          aria-label={t("assets.plusPunktHinweis")}
          title={plusPunktFehler ?? t("assets.plusPunktHinweis")}
          placeholder={t("assets.plusPunkt")}
          disabled={gesperrt}
          style={{ height: 28 }}
          onChange={(e) => {
            setPlusPunkt(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setPlusPunkt("");
            if (e.key === "Enter") punktAnlegen();
          }}
        />
        <button
          type="button"
          className="typ-knopf"
          title={t("assets.typWechseln")}
          aria-label={t("assets.typWechseln")}
          onClick={() => {
            setPlusTyp(plusTyp === "property" ? "document" : "property");
          }}
          data-dokument={plusTyp === "document" || undefined}
        >
          {plusTyp === "property" ? "PROP" : "DOC"}
        </button>
      </>
    );
  }

  const e = zeile.e;
  return (
    <>
      <span
        className="font-mono"
        title={
          e.name !== "" && e.name !== e.propertyId ? `${e.propertyId}\n${e.name}` : e.propertyId
        }
        style={{
          flex: 1,
          minWidth: 0,
          fontSize: "var(--t-mono)",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
          color: e.belegt > 0 ? "var(--c-schrift)" : "var(--c-schrift-stiller)",
        }}
      >
        {e.propertyId}
      </span>
      {e.mlp && sprachen.length > 0 && (
        <span className="marke">{sprachen.map((s) => s.toUpperCase()).join(" ")}</span>
      )}
      {e.typ === "document" && (
        <span className="marke" data-dokument>
          DOC
        </span>
      )}
    </>
  );
}

/**
 * Die Item-ID im Spaltenkopf: ruhend Text, beim Klick ein Feld.
 *
 * Der Hinweistext nennt die **Folge**, nicht die Handlung. „Kennung ändern" sagt niemandem,
 * was danach beim Kunden passiert.
 */
export function AssetName({
  id,
  geaendert,
  setzen,
}: {
  id: string;
  geaendert: boolean;
  setzen: (w: string) => void;
}) {
  const { t } = useTranslation();
  const [bearbeitet, setBearbeitet] = useState(false);
  const hinweis = t("assets.itemIdHinweis");
  // Erlaubt sind nur Buchstaben, Ziffern, Bindestrich und Unterstrich. Der Rand färbt sich
  // beim Tippen; abgewiesen wird trotzdem erst der Server, der die verbindliche Stelle ist.
  const gueltig = id !== "" && ITEMID_ERLAUBT.test(id);

  if (bearbeitet) {
    return (
      <input
        autoFocus
        value={id}
        onChange={(e) => {
          setzen(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "Escape") setBearbeitet(false);
        }}
        onBlur={() => {
          setBearbeitet(false);
        }}
        title={gueltig ? hinweis : `${hinweis} ${t("assets.itemIdRegel")}`}
        placeholder={t("assets.itemId")}
        className="font-mono outline-none"
        style={{
          flex: 1,
          minWidth: 0,
          border: 0,
          padding: "2px 4px",
          margin: "-2px -4px",
          background: "#fff",
          boxShadow: `0 0 0 2px ${gueltig ? "var(--c-core)" : "var(--c-fehler)"}`,
          color: "var(--c-schrift)",
          fontSize: "var(--t-mono)",
          fontWeight: 600,
        }}
      />
    );
  }

  return (
    <span
      onClick={() => {
        setBearbeitet(true);
      }}
      title={hinweis}
      className="font-mono name-feld"
      data-geaendert={geaendert || undefined}
      style={{ flex: 1, fontSize: "var(--t-mono)", fontWeight: 600 }}
    >
      {id}
    </span>
  );
}

/** Die Bezeichnung einer Hierarchieebene: ruhend Text, beim Klick ein Feld. */
export function EbenenName({
  name,
  geaendert,
  setzen,
}: {
  name: string;
  geaendert: boolean;
  setzen: (w: string) => void;
}) {
  const { t } = useTranslation();
  const [bearbeitet, setBearbeitet] = useState(false);

  if (bearbeitet) {
    return (
      <input
        autoFocus
        value={name}
        onChange={(e) => {
          setzen(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "Escape") setBearbeitet(false);
        }}
        onBlur={() => {
          setBearbeitet(false);
        }}
        placeholder={t("assets.bezeichnung")}
        className="outline-none"
        style={{
          flex: 1,
          minWidth: 0,
          border: 0,
          padding: "2px 4px",
          margin: "-2px -4px",
          background: "#fff",
          boxShadow: "0 0 0 2px var(--c-core)",
          color: "var(--c-schrift)",
          fontFamily: "inherit",
          fontSize: "var(--t-ui)",
          fontWeight: 600,
        }}
      />
    );
  }

  return (
    <span
      onClick={() => {
        setBearbeitet(true);
      }}
      title={t("assets.bezeichnungAendern")}
      className="name-feld"
      data-geaendert={geaendert || undefined}
      style={{ flex: 1, fontSize: "var(--t-ui)", fontWeight: 600 }}
    >
      {name}
    </span>
  );
}
