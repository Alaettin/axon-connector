import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useOutletContext } from "react-router";
import {
  Aenderungszaehler,
  AnkerPopover,
  Beanstandungszeile,
  Bereichskopf,
  Einfuegemarke,
  Bestaetigung,
  Dialog,
  Glaskarte,
  Kippschalter,
  Knopf,
  Kreuz,
  Ladeanzeige,
  Leerzustand,
  Segmentgruppe,
  Suchfeld,
  Werkzeugleiste,
  Zahl,
  ankerVon,
} from "@/bausteine/Bausteine";
import { useTabellenweg, Vorschaufuss } from "@/components/Tabellenweg";
import { useMeldeOffen } from "@/store/entwuerfe";
import type { BereichKontext } from "@/daten/kontext";
import type { Aenderung, BestandWert, DateiEintrag, ExcelVorschau } from "@/daten/typen";

/**
 * Das Raster: Zeilen sind Eigenschaften, Spalten sind Assets.
 *
 * Der dichteste Bildschirm der Anwendung, und der einzige, der wie eine Tabellenkalkulation
 * aussehen darf. Alle Maße stammen aus dem Entwurf.
 *
 * **Die Sprache ist eine eigene Achse, kein Namenspräfix.** Im Blattformat des Vorgängers
 * steckt sie als `EN:` im Zellnamen; hier steht sie über dem Raster als Umschalter, und der
 * Zustand „nebeneinander" teilt jede Spalte in so viele Teilfelder wie Sprachen.
 */

const ZEILENHOEHE = 34;
const SPALTE = 250;
const SPALTE_BREIT = 380;
const KOPFSPALTE = 312;
const KOPFZEILE = 50;
/** Vorlauf beim Virtualisieren, in Zeilen und Spalten. */
const VORLAUF_Z = 4;
const VORLAUF_S = 1;
/** So viele Assets zeigt das Raster ohne eigene Auswahl. */
const SPALTEN_VORGABE = 7;

type Zeilenart = "alle" | "prop" | "dok";

/**
 * Was in einer Item-ID stehen darf.
 *
 * Dieselbe Regel wie im Dienst (`services/pruefungen.ts`, `KENNUNG_ERLAUBT`). Sie steht hier
 * ein zweites Mal, und das ist Absicht: verbindlich ist der Dienst, aber eine Kennung, die
 * erst beim Speichern zurückkommt, kostet den Nutzer den ganzen Sammelvorgang. Der Dienst
 * bleibt die Prüfstelle, die Oberfläche ist die Warnung davor.
 */
const ITEMID_ERLAUBT = /^[A-Za-z0-9_-]+$/;

/** Die verbotenen Zeichen einer Eingabe, ohne Wiederholungen. */
function verboteneZeichen(text: string): string[] {
  return [...new Set([...text].filter((z) => !/[A-Za-z0-9_-]/.test(z)))];
}

export function AssetsUndWerte() {
  const { t } = useTranslation();
  const {
    bestand,
    dateien: geladeneDateien,
    neuLaden,
    senden,
    konnektor,
    setAssetauswahl,
  } = useOutletContext<BereichKontext>();
  /*
   * Die Dateien kommen aus dem Rahmen, nicht aus einem eigenen Ladeweg. Der eigene lud nur
   * beim Betreten des Bereichs: eine gerade hochgeladene Datei war in der Dokumentwahl nicht
   * zu finden, bis man den Bereich verließ und neu betrat.
   */
  const dateien = geladeneDateien ?? [];

  const excel = useTabellenweg<ExcelVorschau>({
    herunterPfad: `/api/konnektoren/${konnektor.id}/excel`,
    vorschauPfad: `/api/konnektoren/${konnektor.id}/excel/vorschau`,
    uebernahmePfad: `/api/konnektoren/${konnektor.id}/excel`,
    textHeraus: t("assets.excelExport"),
    textHerein: t("assets.excelImport"),
    titelHeraus: t("assets.excelExportHinweis"),
    titelHerein: t("assets.excelImportHinweis"),
    fehlerLesen: t("assets.fehlerLesen"),
    fehlerUebernahme: t("assets.fehlerUebernahme"),
    fertig: () => neuLaden(true),
  });

  /*
   * **Voreingestellt aus.** Wer den Bildschirm öffnet, will sehen, was im Datenmodell steht,
   * auch die leeren Zeilen: an einer leeren Zeile erkennt man, dass ein Datenpunkt noch
   * gefüllt werden muss. Eingeschaltet versteckt der Filter genau das und der Bestand sieht
   * vollständiger aus, als er ist.
   */
  const [nurBelegt, setNurBelegt] = useState(false);
  const [hierarchieAn, setHierarchieAn] = useState(true);
  const [zeilenart, setZeilenart] = useState<Zeilenart>("alle");
  const [sprache, setSprache] = useState<string>("alle");
  const [suche, setSuche] = useState("");
  const [auswahl, setAuswahl] = useState<string[] | null>(null);
  const [waehlerOffen, setWaehlerOffen] = useState(false);
  const [assetSuche, setAssetSuche] = useState("");

  const [bearbeitung, setBearbeitung] = useState<string | null>(null);
  const [entwurf, setEntwurf] = useState<Record<string, string>>({});
  /**
   * Die Hierarchiezellen, Schlüssel `itemId|stufe`.
   *
   * Ein eigener Entwurf und nicht derselbe wie für die Werte: beim Speichern entsteht daraus
   * je Asset **eine** Änderung mit dem ganzen Pfad, nicht eine je Zelle. Der Dienst kennt nur
   * den vollständigen Pfad, und zwei Änderungen an demselben Pfad in einer Liste würden
   * einander überschreiben.
   */
  const [hEntwurf, setHEntwurf] = useState<Record<string, string>>({});
  /** Umbenannte Item-IDs, Schlüssel ist die bisherige Kennung. */
  const [assetEntwurf, setAssetEntwurf] = useState<Record<string, string>>({});
  /** Umbenannte Ebenenbezeichnungen, Schlüssel ist die Stufe. */
  const [ebeneEntwurf, setEbeneEntwurf] = useState<Record<number, string>>({});
  /** Zugeordnete Dateien, Schlüssel wie bei den Werten. `null` heißt: Zuordnung entfernen. */
  const [dokEntwurf, setDokEntwurf] = useState<Record<string, string | null>>({});
  const [dokWahl, setDokWahl] = useState<{
    schluessel: string;
    anker: { x: number; y: number };
    name: string;
  } | null>(null);
  const [dokSuche, setDokSuche] = useState("");
  const [neuesAsset, setNeuesAsset] = useState<{ stelle: number; name: string } | null>(null);
  const [neueEbene, setNeueEbene] = useState<{ level: number; name: string } | null>(null);
  const [frage, setFrage] = useState<{
    anker: { x: number; y: number };
    titel: string;
    text: string;
    ja: () => void;
  } | null>(null);
  const [speichert, setSpeichert] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  const scroller = useRef<HTMLDivElement | null>(null);
  const kopfzeile = useRef<HTMLDivElement | null>(null);
  const kopfspalte = useRef<HTMLDivElement | null>(null);
  const fokus = useRef<string | null>(null);
  const [sichtfenster, setSichtfenster] = useState({ top: 0, left: 0, h: 600, w: 900 });

  const sprachen = bestand?.sprachen ?? [];
  const breite = sprache === "alle" && sprachen.length > 1 ? SPALTE_BREIT : SPALTE;

  /*
   * Der Scroller ist die **einzige** Quelle. Kopfzeile und Kopfspalte folgen per
   * `transform`, direkt am Element, nicht über den Zustand: sonst rendert jedes
   * Scrollereignis das ganze Fenster neu, und das Raster ruckelt genau dann, wenn es
   * ruhig sein müsste.
   */
  const beimScrollen = useCallback(() => {
    const el = scroller.current;
    if (el === null) return;
    if (kopfzeile.current !== null) {
      kopfzeile.current.style.transform = `translateX(${String(-el.scrollLeft)}px)`;
    }
    if (kopfspalte.current !== null) {
      kopfspalte.current.style.transform = `translateY(${String(-el.scrollTop)}px)`;
    }
    setSichtfenster((v) =>
      // Nur setzen, wenn sich das Fenster wirklich verschiebt: sonst rendert jedes
      // Pixel neu, obwohl dieselben Zeilen sichtbar bleiben.
      Math.abs(v.top - el.scrollTop) < ZEILENHOEHE && Math.abs(v.left - el.scrollLeft) < breite
        ? v
        : { ...v, top: el.scrollTop, left: el.scrollLeft },
    );
  }, [breite]);

  useEffect(() => {
    const el = scroller.current;
    if (el === null) return;
    const beobachter = new ResizeObserver(() => {
      setSichtfenster((v) => ({ ...v, h: el.clientHeight, w: el.clientWidth }));
    });
    beobachter.observe(el);
    setSichtfenster((v) => ({ ...v, h: el.clientHeight, w: el.clientWidth }));
    return () => {
      beobachter.disconnect();
    };
  }, [bestand === null]);

  // --- Spalten ---
  const alleAssets = useMemo(() => bestand?.items.map((i) => i.itemId) ?? [], [bestand]);
  const spalten = useMemo(
    () => auswahl ?? alleAssets.slice(0, SPALTEN_VORGABE),
    [auswahl, alleAssets],
  );

  /*
   * Die sichtbaren Spalten an den Rahmen melden, der lädt die Werte genau dafür. Nach jedem
   * Laden ist `spalten` ein neues Array mit demselben Inhalt; der Rahmen vergleicht inhaltlich
   * und lädt dann nicht noch einmal.
   */
  useEffect(() => {
    if (bestand !== null) setAssetauswahl(spalten);
  }, [bestand, spalten, setAssetauswahl]);

  /*
   * Sind die Werte für **alle** sichtbaren Spalten da? Wenn nicht, ist eine leere Zelle keine
   * Auskunft, sondern ein Ladezustand. Ein Raster, das sie trotzdem zeichnet, behauptet für
   * einen Augenblick einen leeren Bestand, und wer das einmal gesehen hat, glaubt dem echten
   * Leerzustand nicht mehr.
   */
  const werteFuer = bestand?.werteFuer;
  const werteDa =
    werteFuer === null || (werteFuer !== undefined && spalten.every((a) => werteFuer.includes(a)));

  // --- Werte, nach Schlüssel ---
  const werteNach = useMemo(() => {
    const karte = new Map<string, BestandWert>();
    for (const w of bestand?.werte ?? []) {
      karte.set(`${w.propertyId}|${w.itemId}|${w.sprache}`, w);
    }
    return karte;
  }, [bestand]);

  // --- Zeilen ---
  const ebenenZeilen = hierarchieAn ? (bestand?.ebenen ?? []) : [];
  const eigenschaftsZeilen = useMemo(() => {
    const suchtext = suche.trim().toLowerCase();
    return (bestand?.eigenschaften ?? []).filter((e) => {
      if (zeilenart === "prop" && e.typ === "document") return false;
      if (zeilenart === "dok" && e.typ !== "document") return false;
      if (suchtext !== "" && !e.propertyId.toLowerCase().includes(suchtext)) return false;
      if (!nurBelegt) return true;
      return spalten.some((a) =>
        [...sprachen, ""].some((s) => werteNach.has(`${e.propertyId}|${a}|${s}`)),
      );
    });
  }, [bestand, zeilenart, suche, nurBelegt, spalten, sprachen, werteNach]);

  const zeilenGesamt = ebenenZeilen.length + eigenschaftsZeilen.length;

  const vonZeile = Math.max(0, Math.floor(sichtfenster.top / ZEILENHOEHE) - VORLAUF_Z);
  const bisZeile = Math.min(
    zeilenGesamt,
    Math.ceil((sichtfenster.top + sichtfenster.h) / ZEILENHOEHE) + VORLAUF_Z,
  );
  const vonSpalte = Math.max(0, Math.floor(sichtfenster.left / breite) - VORLAUF_S);
  const bisSpalte = Math.min(
    spalten.length,
    Math.ceil((sichtfenster.left + sichtfenster.w) / breite) + VORLAUF_S,
  );

  // --- Bearbeiten ---
  const schluesselVon = (propertyId: string, itemId: string, s: string) =>
    `${propertyId}|${itemId}|${s}`;

  function setzeEntwurf(schluessel: string, wert: string) {
    setEntwurf((e) => ({ ...e, [schluessel]: wert }));
  }

  /**
   * Änderungen, die **sofort** hinausgehen statt in den Entwurf.
   *
   * Ebenen einfügen und entfernen sowie ein neues Asset ändern die Achsen des Rasters. Läge
   * das im Entwurf, zeigte das Raster eine Struktur, die es serverseitig noch nicht gibt, und
   * jede weitere Zelländerung stünde an der falschen Stelle. Deshalb: eine Rückfrage davor,
   * und dann sofort.
   */
  async function sofort(liste: Aenderung[]) {
    setFehler(null);
    setSpeichert(true);
    try {
      await senden(liste);
      await neuLaden();
    } catch (ursache) {
      setFehler(ursache instanceof Error ? ursache.message : t("assets.aenderungGescheitert"));
    } finally {
      setSpeichert(false);
    }
  }

  /** Der Pfad eines Assets, mit den offenen Änderungen darin. */
  const pfadMitEntwurf = useCallback(
    (itemId: string): string[] => {
      const stufen = bestand?.ebenen.length ?? 0;
      const roh = bestand?.items.find((x) => x.itemId === itemId)?.hierarchiePfad ?? [];
      const pfad = Array.from({ length: stufen }, (_, n) => roh[n] ?? "");
      for (let n = 0; n < stufen; n += 1) {
        const offen = hEntwurf[`${itemId}|${String(n)}`];
        if (offen !== undefined) pfad[n] = offen;
      }
      // Ein leerer Nachlauf ist kein Pfad, sondern Rauschen. Der Dienst würde ihn annehmen,
      // aber `GET /product/{itemId}/hierarchy` zeigte danach leere Stufen am Ende.
      while (pfad.length > 0 && pfad[pfad.length - 1] === "") pfad.pop();
      return pfad;
    },
    [bestand, hEntwurf],
  );

  const offeneAenderungen =
    Object.keys(entwurf).length +
    Object.keys(dokEntwurf).length +
    Object.keys(assetEntwurf).length +
    Object.keys(ebeneEntwurf).length +
    new Set(Object.keys(hEntwurf).map((k) => k.split("|")[0])).size;

  // Dem Wächter im Rahmen melden, damit ein Bereichswechsel nicht still verwirft.
  useMeldeOffen(offeneAenderungen);

  async function speichern() {
    setFehler(null);
    setSpeichert(true);
    try {
      const liste: Aenderung[] = Object.entries(entwurf).map(([schluessel, wert]) => {
        const [propertyId, itemId, s] = schluessel.split("|") as [string, string, string];
        return { art: "wert", itemId, propertyId, sprache: s, wert };
      });

      for (const [schluessel, dateiId] of Object.entries(dokEntwurf)) {
        const [propertyId, itemId, s] = schluessel.split("|") as [string, string, string];
        liste.push(
          dateiId === null
            ? { art: "wert", itemId, propertyId, sprache: s, wert: "", dateiId: null }
            : {
                art: "wert",
                itemId,
                propertyId,
                sprache: s,
                dateiId,
                /*
                 * Nur `referenz` wird beibehalten: eine Adresse ist eine Entscheidung des
                 * Nutzers. Bei einer gespeicherten Datei gibt es keine Entscheidung, der
                 * Guide erlaubt Base64 allein für Bilder. Der Weg wird deshalb hier
                 * weggelassen und vom Server aus dem MIME-Typ abgeleitet.
                 *
                 * Würde der bisherige Weg mitgeschickt, liefe eine Altzeile mit `wert` an
                 * einem Datenblatt in die Sperre `dokument-kein-wert`, und der Nutzer sähe
                 * einen Fehler beim Anhängen einer Datei.
                 */
                ...(werteNach.get(schluessel)?.weg === "referenz"
                  ? { weg: "referenz" as const }
                  : {}),
              },
        );
      }

      for (const [stufe, name] of Object.entries(ebeneEntwurf)) {
        liste.push({ art: "ebene-um", level: Number(stufe), name });
      }

      for (const [vorher, nachher] of Object.entries(assetEntwurf)) {
        if (vorher !== nachher) liste.push({ art: "item-um", vorher, nachher });
      }

      // Je Asset **eine** Änderung mit dem vollständigen Pfad, nicht eine je Zelle.
      for (const itemId of new Set(Object.keys(hEntwurf).map((k) => k.split("|")[0] as string))) {
        liste.push({ art: "item-hierarchie", itemId, hierarchiePfad: pfadMitEntwurf(itemId) });
      }

      await senden(liste);
      setEntwurf({});
      setHEntwurf({});
      setEbeneEntwurf({});
      setDokEntwurf({});
      // Die Auswahl trägt die alten Kennungen; sonst zeigt das Raster nach dem Umbenennen
      // leere Spalten, weil es Assets sucht, die es nicht mehr gibt.
      setAuswahl((v) =>
        v === null ? null : v.map((x) => (assetEntwurf[x] !== undefined ? assetEntwurf[x] : x)),
      );
      setAssetEntwurf({});
      setBearbeitung(null);
      await neuLaden();
    } catch (ursache) {
      /*
       * Die Entwürfe bleiben stehen. Der Server wendet alles oder nichts an, es ist also
       * nichts angekommen, und der Nutzer verliert nichts, während er den Fehler liest.
       */
      setFehler(ursache instanceof Error ? ursache.message : t("fehler.speichern"));
    } finally {
      setSpeichert(false);
    }
  }

  if (bestand === null || !werteDa) {
    /*
     * **Auch ohne `laedt`.** Ein Bestand, der noch nicht da ist, ist kein leerer Bestand;
     * beides gleich zu behandeln zeigt dem Nutzer einen Leerzustand über Daten, die eine
     * Sekunde später dastehen.
     */
    return <Ladeanzeige text={t("assets.laedt")} />;
  }

  const leer = (bestand?.eigenschaften.length ?? 0) === 0 && (bestand?.items.length ?? 0) === 0;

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
        titel={t("assets.titel")}
        kennzahlen={[
          { wert: String(bestand?.eigenschaften.length ?? 0), label: t("assets.eigenschaften") },
          { wert: String(bestand?.items.length ?? 0), label: t("assets.assets") },
          {
            wert: `${String(belegungInProzent(bestand?.eigenschaften.length ?? 0, spalten.length, werteNach))} %`,
            label: t("assets.zellenBelegt"),
            farbe: "var(--c-akzent)",
          },
        ]}
      />

      {leer ? (
        <Glaskarte style={{ flex: 1 }}>
          <Leerzustand
            titel={t("assets.leerTitel")}
            text={t("assets.leerText")}
            aktion={
              /*
                Zwei Wege, nicht einer. Der Leerzustand bot bis zum 24.08.2026 allein den
                Excel-Import an, und da im Leerzustand auch die Werkzeugleiste nicht steht,
                gab es keinen Weg zum ersten Asset ohne eine Tabelle.
              */
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
                <Knopf art="haupt" onClick={excel.waehlen}>
                  {t("assets.excelImportieren")}
                </Knopf>
                <Knopf
                  onClick={() => {
                    setNeuesAsset({ stelle: 0, name: "" });
                  }}
                >
                  {t("assets.assetAnlegen")}
                </Knopf>
              </div>
            }
          />
          {/*
            Der Leerzustand ist der einzige Ort, an dem die Knöpfe der Werkzeugleiste nicht
            stehen; der versteckte Dateiwähler hängt aber an ihnen. Also stehen sie hier
            unsichtbar mit, damit der Knopf oben etwas zum Anklicken hat.
          */}
          <div style={{ display: "none" }}>{excel.knoepfe}</div>
        </Glaskarte>
      ) : (
        <>
          <Werkzeugleiste>
            <Kippschalter an={nurBelegt} setzen={setNurBelegt} text={t("assets.nurBelegte")} />
            <Kippschalter an={hierarchieAn} setzen={setHierarchieAn} text={t("assets.hierarchie")} />
            {/*
              Der benannte Weg zu einer neuen Ebene. Die Einfügemarken an den Zeilenfugen
              können ihn nicht ersetzen: sie entstehen aus den **vorhandenen** Ebenen, und bei
              leerer Hierarchie gibt es keine einzige, an der eine Marke hängen könnte. Genau
              deshalb war eine leere Hierarchie bis zum 24.08.2026 nicht zu füllen. Der Knopf
              hängt ans Ende, wie die Marken auch immer nach unten einfügen.
            */}
            {hierarchieAn && (
              <Knopf
                onClick={() => {
                  setNeueEbene({ level: ebenenZeilen.length + 1, name: "" });
                }}
              >
                {t("assets.ebeneAnlegen")}
              </Knopf>
            )}
            <Segmentgruppe
              label={t("assets.zeilenart")}
              gewaehlt={zeilenart}
              setzen={setZeilenart}
              werte={[
                { schluessel: "alle", text: t("assets.alle") },
                { schluessel: "prop", text: "PROP" },
                { schluessel: "dok", text: "DOC" },
              ]}
            />
            {sprachen.length > 0 && (
              <Segmentgruppe
                label={t("assets.sprache")}
                gewaehlt={sprache}
                setzen={setSprache}
                werte={[
                  ...sprachen.map((s) => ({ schluessel: s, text: s.toUpperCase() })),
                  { schluessel: "alle", text: t("assets.nebeneinander") },
                ]}
              />
            )}
            <Suchfeld
              wert={suche}
              setzen={setSuche}
              platzhalter={t("assets.suchen")}
              breite={{ flex: 1, minWidth: 150, maxWidth: 250 }}
            />
            {/*
              Der Assetwähler ist im Entwurf gezeichnet, aber an keinen Knopf gebunden. Ohne
              Auslöser ist er nicht erreichbar, also bekommt er hier einen.
            */}
            <Knopf
              onClick={() => {
                setWaehlerOffen(true);
              }}
            >
              {t("assets.spaltenWaehlen", { anzahl: spalten.length })}
            </Knopf>
            {/*
              Der benannte Weg zu einem neuen Asset. Bis zum 24.08.2026 gab es nur die
              Einfügemarke in der Spaltenfuge: 20 Pixel breit und bis zum Überfahren
              vollständig unsichtbar. Wer sie nicht kennt, findet sie nicht, und ein Kollege
              hat den ganzen Bildschirm für „nur mit Excel zu füllen" gehalten.
            */}
            <Knopf
              onClick={() => {
                setNeuesAsset({ stelle: spalten.length, name: "" });
              }}
            >
              {t("assets.assetAnlegen")}
            </Knopf>
            <div style={{ flex: 1 }} />

            {/*
              Herunterladen und Einlesen stehen im Entwurf ganz rechts in der Werkzeugleiste
              (`Assets und Werte.dc.html:145-159`), und dort gehören sie hin: dieser Bildschirm
              ist der, auf dem jemand mit einer Tabelle arbeitet. Die Vorschau mit den
              Beanstandungen steht seit dem 13.08.2026 als Dialog darüber statt in einem
              anderen Bereich.
            */}
            {excel.knoepfe}

            <Aenderungszaehler
              anzahl={offeneAenderungen}
              speichern={() => void speichern()}
              laeuft={speichert}
            />
          </Werkzeugleiste>

          {fehler !== null && (
            <span role="alert" style={{ color: "var(--c-fehler-text)", fontSize: "var(--t-ui)" }}>
              {fehler} {t("assets.fehlerNachsatz")}
            </span>
          )}

          <Glaskarte style={{ flex: 1, minHeight: 0, position: "relative", overflow: "hidden" }}>
            {/* Ecke */}
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: KOPFSPALTE,
                height: KOPFZEILE,
                zIndex: 4,
                background: "var(--deckend, #0C2C58)",
                borderRight: "1px solid rgb(255 255 255 / 0.2)",
                borderBottom: "1px solid rgb(255 255 255 / 0.2)",
                display: "flex",
                flexDirection: "column",
                justifyContent: "flex-end",
                gap: 4,
                padding: "0 14px 8px",
                boxSizing: "border-box",
              }}
            >
              <span className="mikro">{t("assets.eigenschaft")}</span>
              <span className="font-mono" style={{ fontSize: 11, opacity: 0.64 }}>
                {t(nurBelegt ? "assets.belegteInAuswahl" : "assets.alleImModell")}
              </span>
            </div>

            {/* Spaltenkopf */}
            <div
              style={{
                position: "absolute",
                top: 0,
                left: KOPFSPALTE,
                right: 0,
                height: KOPFZEILE,
                zIndex: 3,
                overflow: "hidden",
                background: "#0C2C58",
                borderBottom: "1px solid rgb(255 255 255 / 0.2)",
              }}
            >
              <div ref={kopfzeile} style={{ position: "absolute", top: 0, left: 0, height: "100%" }}>
                {spalten.slice(vonSpalte, bisSpalte).map((a, i) => (
                  <div
                    key={a}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: (vonSpalte + i) * breite,
                      width: breite,
                      height: KOPFZEILE,
                      padding: "9px 12px 0",
                      borderRight: "1px solid rgb(255 255 255 / 0.13)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 5,
                      overflow: "hidden",
                      boxSizing: "border-box",
                    }}
                  >
                    {/*
                      Die Item-ID ist bearbeitbar, daneben das Kreuz zum Entfernen, dazwischen
                      der Punkt für eine offene Änderung. Genau so zeichnet der Entwurf den
                      Spaltenkopf (`Assets und Werte.dc.html:183-193`).

                      **Umbenennen ist der gefährlichste Handgriff des Bildschirms**, deshalb
                      geht er in den Entwurf und nicht sofort hinaus: die DTI findet das Asset
                      danach unter der alten Kennung nicht mehr.
                    */}
                    <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                      <AssetName
                        id={assetEntwurf[a] ?? a}
                        geaendert={assetEntwurf[a] !== undefined}
                        setzen={(w) => {
                          setAssetEntwurf((v) => ({ ...v, [a]: w }));
                        }}
                      />
                      {assetEntwurf[a] !== undefined && (
                        <span
                          aria-hidden
                          title="ungespeicherte Änderung"
                          style={{
                            width: 6,
                            height: 6,
                            flex: "none",
                            borderRadius: "50%",
                            background: "var(--c-akzent)",
                          }}
                        />
                      )}
                      <Kreuz
                        titel={t("assets.assetEntfernenTitel", { id: a })}
                        onClick={(el) => {
                          setFrage({
                            anker: ankerVon(el, 340, 220),
                            titel: t("assets.assetEntfernenTitel", { id: a }),
                            text: t("assets.assetEntfernenText"),
                            ja: () => {
                              setAuswahl((v) => (v ?? spalten).filter((x) => x !== a));
                              void sofort([{ art: "item-weg", itemId: a }]);
                            },
                          });
                        }}
                      />
                    </div>
                    {sprache === "alle" && sprachen.length > 1 && (
                      <div style={{ display: "flex", height: 17, margin: "auto -12px 0" }}>
                        {sprachen.map((s, n) => (
                          <span
                            key={s}
                            className="mikro"
                            style={{
                              flex: 1,
                              padding: "0 11px",
                              borderLeft: n === 0 ? "0" : "1px solid rgb(255 255 255 / 0.08)",
                              borderTop: "1px solid rgb(255 255 255 / 0.13)",
                              background: n === 0 ? "transparent" : "rgb(255 255 255 / 0.025)",
                              opacity: 0.8,
                            }}
                          >
                            {s.toUpperCase()}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}

                {/*
                  Einfügemarken an den Spaltenfugen, nach `:202-204`. Eine mehr als Spalten:
                  die letzte hängt hinten an, sonst ließe sich nichts ans Ende setzen.
                */}
                {Array.from({ length: spalten.length + 1 }, (_, k) => (
                  <Einfuegemarke
                    key={`asset-${String(k)}`}
                    titel={t("assets.assetEinfuegen")}
                    style={{ top: 9, left: Math.max(0, k * breite - 10) }}
                    onClick={() => {
                      setNeuesAsset({ stelle: k, name: "" });
                    }}
                  />
                ))}
              </div>
            </div>

            {/* Zeilenkopf */}
            <div
              style={{
                position: "absolute",
                top: KOPFZEILE,
                left: 0,
                width: KOPFSPALTE,
                bottom: 0,
                zIndex: 2,
                overflow: "hidden",
                background: "rgb(12 44 88 / 0.92)",
                borderRight: "1px solid var(--glas-rand)",
                boxShadow: "14px 0 22px -18px rgb(2 10 26 / 0.95)",
              }}
            >
              <div ref={kopfspalte} style={{ position: "absolute", top: 0, left: 0, right: 0 }}>
                {Array.from({ length: bisZeile - vonZeile }, (_, n) => {
                  const j = vonZeile + n;
                  const istEbene = j < ebenenZeilen.length;
                  const ebene = ebenenZeilen[j];
                  const e = eigenschaftsZeilen[j - ebenenZeilen.length];
                  const letzteEbene = istEbene && j === ebenenZeilen.length - 1;
                  return (
                    <div
                      key={j}
                      style={{
                        position: "absolute",
                        left: 0,
                        right: 0,
                        top: j * ZEILENHOEHE,
                        height: ZEILENHOEHE,
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "0 12px",
                        boxSizing: "border-box",
                        borderBottom: letzteEbene
                          ? "2px solid rgb(255 255 255 / 0.28)"
                          : "1px solid rgb(255 255 255 / 0.05)",
                        background: istEbene
                          ? "rgb(0 165 135 / 0.14)"
                          : j % 2 === 1
                            ? "rgb(255 255 255 / 0.018)"
                            : "transparent",
                      }}
                    >
                      <span
                        className="mikro"
                        style={{
                          width: 38,
                          flex: "none",
                          color: istEbene
                            ? "var(--c-akzent-hell)"
                            : e?.typ === "document"
                              ? "var(--c-dokument-text)"
                              : "var(--c-schrift-still)",
                        }}
                      >
                        {istEbene ? `LVL ${String(j + 1)}` : e?.typ === "document" ? "DOC" : "PROP"}
                      </span>
                      {istEbene && ebene !== undefined ? (
                        /*
                         * Die Bezeichnung der Ebene ist bearbeitbar, wie im Entwurf
                         * (`Assets und Werte.dc.html:216-221`, `title="Bezeichnung ändern"`).
                         * Sie steht in `GET /product/hierarchy/levels` und ist damit ein
                         * Feld wie jedes andere, kein Beschriftungstext.
                         */
                        <EbenenName
                          name={ebeneEntwurf[ebene.level] ?? ebene.name}
                          geaendert={ebeneEntwurf[ebene.level] !== undefined}
                          setzen={(w) => {
                            setEbeneEntwurf((v) => ({ ...v, [ebene.level]: w }));
                          }}
                        />
                      ) : (
                        <span
                          className="font-mono"
                          style={{
                            flex: 1,
                            fontSize: "var(--t-mono)",
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            color: (e?.belegt ?? 0) > 0 ? "#fff" : "rgb(255 255 255 / 0.5)",
                          }}
                          title={e?.propertyId}
                        >
                          {e?.propertyId}
                        </span>
                      )}
                      {e?.mlp === true && (
                        <span className="font-mono" style={{ fontSize: 10, opacity: 0.64 }}>
                          {sprachen.map((s) => s.toUpperCase()).join(" ")}
                        </span>
                      )}
                      {/*
                        Das Löschkreuz gibt es nur an Ebenen und nur, solange mehr als eine
                        übrig ist (`loeschbar` im Entwurf, `:926`). Ohne eine einzige Ebene
                        ließe sich der Bestand nicht mehr als Excel-Blatt schreiben.
                      */}
                      {istEbene && ebene !== undefined && ebenenZeilen.length > 1 && (
                        <Kreuz
                          titel={t("assets.ebeneEntfernenTitel", { name: ebene.name })}
                          onClick={(el) => {
                            setFrage({
                              anker: ankerVon(el, 340, 220),
                              titel: t("assets.ebeneEntfernenTitel", { name: ebene.name }),
                              text: t("assets.ebeneEntfernenText"),
                              ja: () => {
                                void sofort([{ art: "ebene-weg", level: ebene.level }]);
                              },
                            });
                          }}
                        />
                      )}
                    </div>
                  );
                })}

                {/*
                  Einfügemarken an den Zeilenfugen, nach `:228-230`: unsichtbar, bis man sie
                  überfährt. Sie liegen **im** mitscrollenden Streifen, damit sie an der Fuge
                  bleiben. Eingefügt wird immer **unter** der Fuge, ganz oben geht nicht: eine
                  Ebene über der obersten wäre ein neues Wurzelsegment für den gesamten
                  Bestand, und das ist keine Nebenbei-Entscheidung.
                */}
                {hierarchieAn &&
                  ebenenZeilen.map((ebene, n) => (
                    <Einfuegemarke
                      key={`ebene-${String(ebene.level)}`}
                      titel={t("assets.ebeneEinfuegen")}
                      style={{ left: 12, top: (n + 1) * ZEILENHOEHE - 9 }}
                      onClick={() => {
                        setNeueEbene({ level: ebene.level + 1, name: "" });
                      }}
                    />
                  ))}
              </div>
            </div>

            {/* Scrollfläche */}
            <div
              ref={scroller}
              onScroll={beimScrollen}
              style={{
                position: "absolute",
                top: KOPFZEILE,
                left: KOPFSPALTE,
                right: 0,
                bottom: 0,
                overflow: "auto",
              }}
            >
              <div
                style={{
                  position: "relative",
                  width: (spalten.length + 1) * breite,
                  height: zeilenGesamt * ZEILENHOEHE,
                }}
              >
                {Array.from({ length: bisZeile - vonZeile }, (_, n) => {
                  const j = vonZeile + n;
                  const istEbene = j < ebenenZeilen.length;
                  const e = eigenschaftsZeilen[j - ebenenZeilen.length];
                  const letzteEbene = istEbene && j === ebenenZeilen.length - 1;
                  return (
                    <div
                      key={j}
                      style={{
                        position: "absolute",
                        left: 0,
                        top: j * ZEILENHOEHE,
                        height: ZEILENHOEHE,
                        width: spalten.length * breite,
                        borderBottom: letzteEbene
                          ? "2px solid rgb(255 255 255 / 0.28)"
                          : "1px solid rgb(255 255 255 / 0.05)",
                        background: istEbene
                          ? "rgb(0 165 135 / 0.14)"
                          : j % 2 === 1
                            ? "rgb(255 255 255 / 0.018)"
                            : "transparent",
                        boxSizing: "border-box",
                      }}
                    >
                      {spalten.slice(vonSpalte, bisSpalte).map((a, i) => {
                        const links = (vonSpalte + i) * breite;
                        if (istEbene) {
                          /*
                           * Auch die Hierarchiezellen sind bearbeitbar. Der Entwurf setzt sie
                           * genau wie die Datenpunktzellen; unterschiedlich ist nur der
                           * Hintergrund. Bis zum 12.08.2026 nahmen sie hier einen eigenen
                           * Zweig, der gar kein Eingabefeld erzeugte.
                           *
                           * Die Stelle im Pfad kommt aus `level - 1`, nicht aus der
                           * Zeilennummer: die stimmen heute überein, aber ein Filter über den
                           * Zeilen würde das stillschweigend zerreißen.
                           */
                          const stufe = (ebenenZeilen[j]?.level ?? j + 1) - 1;
                          const hSchluessel = `${a}|${String(stufe)}`;
                          const roh =
                            bestand?.items.find((x) => x.itemId === a)?.hierarchiePfad ?? [];
                          return (
                            <Zelle key={a} links={links} breite={breite}>
                              <Teilfeld
                                erster
                                schluessel={hSchluessel}
                                wert={undefined}
                                grundwert={roh[stufe] ?? ""}
                                rueckfallWert={() => ""}
                                sprache=""
                                istDokument={false}
                                entwurf={hEntwurf[hSchluessel]}
                                inBearbeitung={bearbeitung === hSchluessel}
                                starte={() => {
                                  setBearbeitung(hSchluessel);
                                }}
                                beende={() => {
                                  setBearbeitung(null);
                                }}
                                setzen={(w) => {
                                  setHEntwurf((v) => ({ ...v, [hSchluessel]: w }));
                                }}
                                fokusWaechter={fokus}
                              />
                            </Zelle>
                          );
                        }
                        if (e === undefined) return null;
                        /*
                         * Eine mehrsprachige Eigenschaft **ohne jede Sprache** hat kein Feld,
                         * in das etwas gehörte, und eine Zelle ohne Kind ist stumm: kein
                         * Klick, kein Eingabefeld, kein Hinweis, warum. Genau daran ist der
                         * erste Wert einer MultiLanguageProperty bis zum 24.08.2026
                         * gescheitert. Statt der Leerfläche steht jetzt der Weg dorthin.
                         */
                        if (e.mlp && sprachen.length === 0) {
                          return (
                            <Zelle key={a} links={links} breite={breite}>
                              <span
                                title={t("assets.ohneSpracheHinweis")}
                                style={{
                                  padding: "0 9px",
                                  fontSize: "var(--t-mikro)",
                                  color: "var(--c-warn)",
                                  alignSelf: "center",
                                }}
                              >
                                {t("assets.ohneSprache")}
                              </span>
                            </Zelle>
                          );
                        }
                        const teile = sprache === "alle" && e.mlp ? sprachen : [e.mlp ? sprache : ""];
                        return (
                          <Zelle key={a} links={links} breite={breite}>
                            {teile.map((s, ti) => (
                              <Teilfeld
                                key={s === "" ? "-" : s}
                                erster={ti === 0}
                                schluessel={schluesselVon(e.propertyId, a, s)}
                                wert={werteNach.get(schluesselVon(e.propertyId, a, s))}
                                rueckfall={
                                  e.mlp && !werteNach.has(schluesselVon(e.propertyId, a, s))
                                    ? sprachen.find((andere) =>
                                        werteNach.has(schluesselVon(e.propertyId, a, andere)),
                                      )
                                    : undefined
                                }
                                rueckfallWert={(andere: string) =>
                                  werteNach.get(schluesselVon(e.propertyId, a, andere))?.wert ?? ""
                                }
                                sprache={s}
                                istDokument={e.typ === "document"}
                                dokEntwurf={dokEntwurf[schluesselVon(e.propertyId, a, s)]}
                                dateiNameVon={(id) => dateien.find((d) => d.id === id)?.name ?? ""}
                                dokWaehlen={(el) => {
                                  setDokSuche("");
                                  setDokWahl({
                                    schluessel: schluesselVon(e.propertyId, a, s),
                                    anker: ankerVon(el, 360, 340),
                                    name: e.propertyId,
                                  });
                                }}
                                entwurf={entwurf[schluesselVon(e.propertyId, a, s)]}
                                inBearbeitung={bearbeitung === schluesselVon(e.propertyId, a, s)}
                                starte={() => {
                                  setBearbeitung(schluesselVon(e.propertyId, a, s));
                                }}
                                beende={() => {
                                  setBearbeitung(null);
                                }}
                                setzen={(w) => {
                                  setzeEntwurf(schluesselVon(e.propertyId, a, s), w);
                                }}
                                fokusWaechter={fokus}
                              />
                            ))}
                          </Zelle>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </Glaskarte>
        </>
      )}

      {waehlerOffen && bestand !== null && (
        <Assetwaehler
          alle={bestand.items}
          gewaehlt={spalten}
          suche={assetSuche}
          setSuche={setAssetSuche}
          setzen={setAuswahl}
          schliessen={() => {
            setWaehlerOffen(false);
          }}
        />
      )}

      {dokWahl !== null && (
        <Dokumentwahl
          anker={dokWahl.anker}
          name={dokWahl.name}
          dateien={dateien}
          suche={dokSuche}
          setSuche={setDokSuche}
          gewaehlt={
            dokEntwurf[dokWahl.schluessel] !== undefined
              ? dokEntwurf[dokWahl.schluessel]
              : (werteNach.get(dokWahl.schluessel)?.dateiId ?? null)
          }
          waehlen={(id) => {
            setDokEntwurf((v) => ({ ...v, [dokWahl.schluessel]: id }));
            setDokWahl(null);
          }}
          schliessen={() => {
            setDokWahl(null);
          }}
        />
      )}

      {neuesAsset !== null && (
        <Kennungsdialog
          titel={t("assets.neuesAssetTitel")}
          satz={t("assets.neuesAssetSatz")}
          platzhalter={t("assets.neuesAssetPlatzhalter")}
          pruefen={(w) => {
            if (w === "") return null;
            const verboten = verboteneZeichen(w);
            if (verboten.length > 0) {
              return t("assets.itemIdVerboten", { zeichen: verboten.join(" ") });
            }
            if (alleAssets.includes(w)) return t("assets.itemIdBelegt");
            return null;
          }}
          wert={neuesAsset.name}
          setzen={(w) => {
            setNeuesAsset({ ...neuesAsset, name: w });
          }}
          abbrechen={() => {
            setNeuesAsset(null);
          }}
          bestaetigen={() => {
            const kennung = neuesAsset.name.trim();
            if (kennung === "") return;
            const stelle = neuesAsset.stelle;
            setNeuesAsset(null);
            void (async () => {
              /*
               * Die Stelle der Marke zählt in den **sichtbaren** Spalten, der Dienst ordnet
               * aber den ganzen Bestand. Übersetzt wird über den linken Nachbarn: die neue
               * Spalte steht hinter dem Asset, das links von der Fuge steht. An der ersten
               * Fuge gibt es keinen Nachbarn, dort ist es die 0.
               */
              const nachbar = stelle === 0 ? null : (spalten[stelle - 1] ?? null);
              const gesamtstelle =
                nachbar === null ? 0 : alleAssets.indexOf(nachbar) + 1;
              await sofort([{ art: "item-neu", itemId: kennung, stelle: gesamtstelle }]);
              // In die sichtbare Auswahl aufnehmen, an der Stelle der Marke: sonst legt man
              // ein Asset an und sieht es nicht.
              setAuswahl((v) => {
                const bisher = v ?? spalten;
                if (bisher.includes(kennung)) return bisher;
                const neu = [...bisher];
                neu.splice(Math.min(stelle, neu.length), 0, kennung);
                return neu;
              });
            })();
          }}
        />
      )}

      {neueEbene !== null && (
        <Kennungsdialog
          titel={t("assets.neueEbeneTitel")}
          satz={t("assets.neueEbeneSatz")}
          platzhalter={t("assets.bezeichnung")}
          wert={neueEbene.name}
          setzen={(w) => {
            setNeueEbene({ ...neueEbene, name: w });
          }}
          abbrechen={() => {
            setNeueEbene(null);
          }}
          bestaetigen={() => {
            const name = neueEbene.name.trim();
            if (name === "") return;
            const level = neueEbene.level;
            setNeueEbene(null);
            void sofort([{ art: "ebene-neu", level, name }]);
          }}
        />
      )}

      {frage !== null && (
        <Bestaetigung
          anker={frage.anker}
          titel={frage.titel}
          text={frage.text}
          ja={() => {
            frage.ja();
            setFrage(null);
          }}
          abbrechen={() => {
            setFrage(null);
          }}
        />
      )}

      {(excel.gelesen !== null || excel.fehler !== null) && (
        <Excelvorschau weg={excel} />
      )}
    </div>
  );
}

/**
 * Was aus einer Excel-Datei gelesen wurde, bevor irgendetwas geschrieben ist.
 *
 * Der ganze Fortschritt gegenüber dem Vorgänger steht in diesem Dialog: eine verrutschte
 * Hierarchie oder eine fehlende Datei fällt hier auf und nicht beim Kunden. Fehler sperren
 * das Übernehmen, Warnungen nicht.
 */
function Excelvorschau({ weg }: { weg: ReturnType<typeof useTabellenweg<ExcelVorschau>> }) {
  const { t } = useTranslation();
  const gelesen = weg.gelesen;
  const blockierend = (gelesen?.beanstandungen ?? []).filter((b) => b.art === "fehler");

  return (
    <Dialog
      mikro={gelesen === null ? undefined : t("assets.importMikro", { blatt: gelesen.ueberblick.blatt })}
      titel={t("assets.importTitel")}
      schliessen={weg.abbrechen}
      fuss={
        gelesen === null ? (
          <Knopf onClick={weg.abbrechen} style={{ color: "#fff" }}>
            {t("allgemein.schliessen")}
          </Knopf>
        ) : (
          <Vorschaufuss
            uebernehmen={() => void weg.uebernehmen()}
            abbrechen={weg.abbrechen}
            gesperrt={blockierend.length > 0}
            laeuft={weg.laeuft}
            laeuftText={t("assets.uebernimmt")}
            warnend
            satz={
              blockierend.length > 0
                ? t("assets.fehlerBlockieren")
                : t("assets.ersetztBestand")
            }
          />
        )
      }
    >
      {weg.fehler !== null && (
        <span role="alert" style={{ color: "var(--c-fehler-text)", fontSize: "var(--t-ui)" }}>
          {weg.fehler}
        </span>
      )}

      {gelesen !== null && (
        <>
          <div style={{ display: "flex", gap: 22, flexWrap: "wrap" }}>
            <Zahl wert={gelesen.ueberblick.ebenen} text={t("assets.ebenen")} />
            <Zahl wert={gelesen.ueberblick.assets} text={t("assets.assets")} />
            <Zahl wert={gelesen.ueberblick.eigenschaften} text={t("assets.eigenschaften")} />
            <Zahl wert={gelesen.ueberblick.werte} text={t("assets.werte")} />
            <Zahl
              wert={gelesen.ueberblick.sprachen.map((s) => s.toUpperCase()).join(" ") || "—"}
              text={t("assets.sprachen")}
            />
          </div>

          {gelesen.beanstandungen.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span className="mikro">{t("assets.beanstandungen")}</span>
              {gelesen.beanstandungen.map((b, i) => (
                <Beanstandungszeile key={i} b={b} />
              ))}
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}


/**
 * Die Item-ID im Spaltenkopf: ruhend Text, beim Klick ein Feld.
 *
 * Der Hinweistext nennt die **Folge**, nicht die Handlung. „Kennung ändern" sagt niemandem,
 * was danach beim Kunden passiert.
 */
function AssetName({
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
  const [ueber, setUeber] = useState(false);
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
        title={
          gueltig ? hinweis : `${hinweis} ${t("assets.itemIdRegel")}`
        }
        placeholder={t("assets.itemId")}
        className="font-mono outline-none"
        style={{
          flex: 1,
          minWidth: 0,
          border: 0,
          borderRadius: 3,
          padding: "2px 4px",
          margin: "-2px -4px",
          background: gueltig ? "rgb(0 165 135 / 0.2)" : "rgb(247 112 57 / 0.22)",
          boxShadow: `inset 0 0 0 1px ${gueltig ? "var(--c-akzent)" : "var(--c-warn)"}`,
          color: "#fff",
          fontSize: "var(--t-mono)",
        }}
      />
    );
  }

  return (
    <span
      onClick={() => {
        setBearbeitet(true);
      }}
      onMouseEnter={() => {
        setUeber(true);
      }}
      onMouseLeave={() => {
        setUeber(false);
      }}
      title={hinweis}
      className="font-mono"
      style={{
        flex: 1,
        minWidth: 0,
        fontSize: "var(--t-mono)",
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
        color: "#fff",
        cursor: "text",
        padding: "2px 4px",
        margin: "-2px -4px",
        borderRadius: 3,
        background: geaendert
          ? "rgb(0 165 135 / 0.22)"
          : ueber
            ? "rgb(255 255 255 / 0.1)"
            : "transparent",
        transition: "background 120ms",
      }}
    >
      {id}
    </span>
  );
}

/** Die Bezeichnung einer Hierarchieebene: ruhend Text, beim Klick ein Feld. */
function EbenenName({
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
  const [ueber, setUeber] = useState(false);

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
        className="font-mono outline-none"
        style={{
          flex: 1,
          minWidth: 0,
          border: 0,
          borderRadius: 3,
          padding: "2px 4px",
          margin: "-2px -4px",
          background: "rgb(0 165 135 / 0.2)",
          boxShadow: "inset 0 0 0 1px var(--c-akzent)",
          color: "#fff",
          fontSize: "var(--t-mono)",
        }}
      />
    );
  }

  return (
    <span
      onClick={() => {
        setBearbeitet(true);
      }}
      onMouseEnter={() => {
        setUeber(true);
      }}
      onMouseLeave={() => {
        setUeber(false);
      }}
      title={t("assets.bezeichnungAendern")}
      className="font-mono"
      style={{
        flex: 1,
        fontSize: "var(--t-mono)",
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
        color: "#fff",
        cursor: "text",
        padding: "2px 4px",
        margin: "-2px -4px",
        borderRadius: 3,
        background: geaendert
          ? "rgb(0 165 135 / 0.22)"
          : ueber
            ? "rgb(255 255 255 / 0.1)"
            : "transparent",
        transition: "background 120ms",
      }}
    >
      {name}
    </span>
  );
}

/** Ein kleiner Dialog für genau ein Feld: neue Kennung, neue Bezeichnung. */
function Kennungsdialog({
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
        background: "rgb(7 31 69 / 0.45)",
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
          border: "1px solid rgb(255 255 255 / 0.22)",
          boxShadow: "0 30px 90px rgb(4 14 32 / 0.6)",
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
            background: "rgb(255 255 255 / 0.05)",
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
          <Knopf art="still" onClick={abbrechen} style={{ color: "#fff" }}>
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
function Dokumentwahl({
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
          <p style={{ padding: "10px 6px", fontSize: "var(--t-ui)", color: "var(--c-schrift-still)", lineHeight: 1.5 }}>
            {t("assets.keineDateien")}
          </p>
        ) : gefiltert.length === 0 ? (
          <p style={{ padding: "10px 6px", fontSize: "var(--t-ui)", color: "var(--c-schrift-still)" }}>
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
          color: gewaehlt == null ? "rgb(255 255 255 / 0.3)" : "var(--c-schrift-still)",
          fontSize: "var(--t-ui)",
          cursor: gewaehlt == null ? "default" : "pointer",
        }}
      >
        {t("assets.zuordnungEntfernen")}
      </button>
    </AnkerPopover>
  );
}

function Dateizeile({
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
          ? "rgb(0 165 135 / 0.16)"
          : ueber
            ? "rgb(255 255 255 / 0.1)"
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
          border: `1px solid ${drin ? "rgb(0 165 135 / 0.7)" : "rgb(255 255 255 / 0.3)"}`,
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
            "repeating-linear-gradient(135deg, rgb(255 255 255 / 0.16) 0 3px, transparent 3px 6px)",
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


function belegungInProzent(
  eigenschaften: number,
  spalten: number,
  werte: Map<string, BestandWert>,
): number {
  const gesamt = eigenschaften * Math.max(spalten, 1);
  if (gesamt === 0) return 0;
  return Math.round((werte.size / gesamt) * 100);
}

function Zelle({
  links,
  breite,
  children,
}: {
  links: number;
  breite: number;
  children: React.ReactNode;
}) {
  return (
    <div
      style={{
        position: "absolute",
        top: 0,
        left: links,
        width: breite,
        height: ZEILENHOEHE - 1,
        borderRight: "1px solid rgb(255 255 255 / 0.055)",
        display: "flex",
        alignItems: "stretch",
        boxSizing: "border-box",
      }}
    >
      {children}
    </div>
  );
}

function Teilfeld({
  erster,
  wert,
  grundwert,
  rueckfall,
  rueckfallWert,
  sprache,
  istDokument,
  entwurf,
  dokEntwurf,
  dateiNameVon,
  dokWaehlen,
  inBearbeitung,
  starte,
  beende,
  setzen,
  schluessel,
  fokusWaechter,
}: {
  erster: boolean;
  schluessel: string;
  wert: BestandWert | undefined;
  /** Wenn die Zelle nicht aus `werte` kommt, sondern aus dem Hierarchiepfad. */
  grundwert?: string;
  rueckfall?: string;
  rueckfallWert: (s: string) => string;
  sprache: string;
  istDokument: boolean;
  entwurf: string | undefined;
  /** Offene Dateizuordnung. `null` heißt: soll entfernt werden. */
  dokEntwurf?: string | null;
  dateiNameVon?: (id: string) => string;
  dokWaehlen?: (el: HTMLElement) => void;
  inBearbeitung: boolean;
  starte: () => void;
  beende: () => void;
  setzen: (w: string) => void;
  fokusWaechter: React.RefObject<string | null>;
}) {
  const { t } = useTranslation();
  const text =
    entwurf ??
    wert?.wert ??
    grundwert ??
    (rueckfall === undefined ? "" : rueckfallWert(rueckfall));
  const istRueckfall =
    entwurf === undefined && wert === undefined && grundwert === undefined && rueckfall !== undefined;

  /*
   * Bei Dokumenten steht in der Zelle der **Dateiname**, nicht der Wert. Der Entwurf löst das
   * über ein eigenes Popover; ein Eingabefeld hätte hier nichts, was jemand tippen könnte,
   * denn eine Datei wird gewählt und nicht geschrieben.
   */
  const dateiName =
    dokEntwurf === undefined
      ? (wert?.dateiName ?? null)
      : dokEntwurf === null
        ? null
        : (dateiNameVon?.(dokEntwurf) ?? null);
  const dokGeaendert = dokEntwurf !== undefined;

  return (
    <div
      /*
       * Der Griff für die Abnahme. Ein Teilfeld ist ein `div` ohne Rolle und ohne Text,
       * solange nichts darin steht, und über seine Lage im virtualisierten Raster zu greifen
       * hieße, die Prüfung an die Geometrie zu binden statt an die Zelle.
       */
      data-zelle={schluessel}
      onClick={
        istDokument
          ? (e) => {
              dokWaehlen?.(e.currentTarget);
            }
          : starte
      }
      title={
        istRueckfall
          ? t("assets.rueckfall", {
              sprache: sprache.toUpperCase(),
              andere: rueckfall.toUpperCase(),
            })
          : undefined
      }
      style={{
        position: "relative",
        flex: 1,
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "0 13px",
        cursor: istDokument ? "pointer" : "text",
        borderLeft: erster ? "0" : "1px solid rgb(255 255 255 / 0.08)",
        background:
          entwurf !== undefined || dokGeaendert
            ? "rgb(0 165 135 / 0.09)"
            : inBearbeitung
              ? "rgb(0 165 135 / 0.16)"
              : erster
                ? "transparent"
                : "rgb(255 255 255 / 0.025)",
        boxShadow:
          entwurf !== undefined || dokGeaendert
            ? "inset 2px 0 0 0 var(--c-akzent)"
            : inBearbeitung
              ? "inset 0 0 0 1px var(--c-akzent)"
              : "none",
        minWidth: 0,
      }}
    >
      {inBearbeitung && !istDokument ? (
        /*
         * **Das Feld wächst über die Zelle hinaus, solange es bearbeitet wird.**
         *
         * Eine Zelle ist 250 px breit, ein Wert wie
         * „27-05-10-01 Electric vehicle battery (Traction battery)" ist doppelt so lang. Wer
         * hineinklickt, sah bisher einen Ausschnitt und musste im Feld scrollen, um zu
         * erkennen, was er gerade ändert. So legt sich das Feld über die Nachbarn, wie es
         * eine Tabellenkalkulation auch tut, und die Nachbarzellen bleiben unangetastet.
         */
        <input
          ref={(el) => {
            /*
             * Fokus mit Wächter. Ohne ihn setzt jeder Rendervorgang den Fokus neu, und der
             * Cursor springt bei jedem Tastendruck ans Ende.
             */
            if (el !== null && fokusWaechter.current !== schluessel) {
              fokusWaechter.current = schluessel;
              el.focus({ preventScroll: true });
              el.setSelectionRange(el.value.length, el.value.length);
            }
          }}
          value={text}
          onChange={(e) => {
            setzen(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "Escape") {
              fokusWaechter.current = null;
              beende();
            }
          }}
          onBlur={() => {
            fokusWaechter.current = null;
            beende();
          }}
          className="font-mono outline-none"
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            zIndex: 6,
            height: "100%",
            width: `${String(Math.max(text.length + 6, 28))}ch`,
            minWidth: "100%",
            // 96 Zeichen: darüber liest sich eine Zeile nicht mehr, und das Feld deckte den
            // halben Bildschirm zu.
            maxWidth: "96ch",
            boxSizing: "border-box",
            padding: "0 13px",
            border: 0,
            borderRadius: 3,
            background: "var(--c-dialog)",
            boxShadow: "inset 0 0 0 1px var(--c-akzent), 0 10px 28px rgb(4 14 32 / 0.5)",
            color: "#fff",
            fontSize: "var(--t-mono)",
          }}
        />
      ) : istDokument ? (
        dateiName === null ? (
          <span style={{ display: "flex", alignItems: "center", gap: 8, opacity: 0.45 }}>
            <span
              aria-hidden
              style={{
                width: 22,
                height: 16,
                borderRadius: 2,
                border: "1px dashed rgb(255 255 255 / 0.35)",
              }}
            />
            <span style={{ fontSize: "var(--t-ui)" }}>{t("assets.dokumentWaehlen")}</span>
          </span>
        ) : (
          <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <span
              style={{
                minWidth: 30,
                height: 16,
                padding: "0 4px",
                borderRadius: 2,
                border: "1px solid rgb(255 255 255 / 0.3)",
                fontSize: 9,
                letterSpacing: ".06em",
                display: "grid",
                placeItems: "center",
                color: "rgb(255 255 255 / 0.8)",
              }}
            >
              {(dateiName.split(".").pop() ?? "").toUpperCase().slice(0, 4)}
            </span>
            <span
              className="font-mono"
              style={{
                fontSize: "var(--t-mono)",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {dateiName}
            </span>
          </span>
        )
      ) : (
        <span
          className="font-mono"
          style={{
            fontSize: "var(--t-mono)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            color: text === "" ? "rgb(255 255 255 / 0.5)" : "#fff",
            // Kursiv heißt: dieser Wert steht in einer anderen Sprache.
            fontStyle: istRueckfall ? "italic" : "normal",
          }}
        >
          {text}
        </span>
      )}
      <span style={{ flex: 1 }} />
      {(entwurf !== undefined || dokGeaendert) && (
        <span
          aria-hidden
          title="ungespeicherte Änderung"
          style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--c-akzent)" }}
        />
      )}
    </div>
  );
}

function Assetwaehler({
  alle,
  gewaehlt,
  suche,
  setSuche,
  setzen,
  schliessen,
}: {
  alle: { itemId: string; hierarchiePfad: string[]; werte: number }[];
  gewaehlt: string[];
  suche: string;
  setSuche: (s: string) => void;
  setzen: (a: string[]) => void;
  schliessen: () => void;
}) {
  const { t } = useTranslation();
  const [ueberSchliessen, setUeberSchliessen] = useState(false);

  // Escape schließt. Ein Dialog, den nur die Maus wieder loswird, hält die Tastatur auf.
  useEffect(() => {
    const beiTaste = (e: KeyboardEvent) => {
      if (e.key === "Escape") schliessen();
    };
    window.addEventListener("keydown", beiTaste);
    return () => {
      window.removeEventListener("keydown", beiTaste);
    };
  }, [schliessen]);

  const suchtext = suche.trim().toLowerCase();
  const gefiltert = alle.filter(
    (a) =>
      suchtext === "" ||
      a.itemId.toLowerCase().includes(suchtext) ||
      a.hierarchiePfad.join(" ").toLowerCase().includes(suchtext),
  );
  const gezeigt = gefiltert.slice(0, 60);

  return (
    <div
      onClick={schliessen}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 7,
        background: "rgb(7 31 69 / 0.45)",
        display: "grid",
        placeItems: "center",
        padding: 48,
      }}
    >
      <div
        onClick={(e) => {
          e.stopPropagation();
        }}
        style={{
          width: 660,
          maxWidth: "100%",
          height: "76vh",
          display: "flex",
          flexDirection: "column",
          borderRadius: 10,
          background: "var(--c-dialog)",
          border: "1px solid rgb(255 255 255 / 0.22)",
          boxShadow: "0 30px 90px rgb(4 14 32 / 0.6)",
          overflow: "hidden",
        }}
      >
        <div style={{ padding: "22px 24px 14px", display: "flex", flexDirection: "column", gap: 8, position: "relative" }}>
          {/*
            Ein Schließen-X oben rechts. **Der Entwurf hat in keinem Dialog eines**, dort wird
            über den Hintergrund oder über „Übernehmen" geschlossen. Beides bleibt, aber ein
            Dialog ohne sichtbaren Ausgang lässt jemanden suchen, und der Klick daneben ist
            keine Bedienung, die man ausprobieren möchte, wenn eine Auswahl darin steht.
          */}
          <button
            onClick={schliessen}
            title={t("allgemein.schliessen")}
            aria-label={t("allgemein.schliessen")}
            onMouseEnter={() => {
              setUeberSchliessen(true);
            }}
            onMouseLeave={() => {
              setUeberSchliessen(false);
            }}
            style={{
              position: "absolute",
              top: 16,
              right: 16,
              width: 26,
              height: 26,
              display: "grid",
              placeItems: "center",
              borderRadius: 5,
              border: 0,
              cursor: "pointer",
              fontSize: 15,
              lineHeight: 1,
              transition: "background 130ms, color 130ms",
              background: ueberSchliessen ? "rgb(255 255 255 / 0.12)" : "transparent",
              color: ueberSchliessen ? "#fff" : "rgb(255 255 255 / 0.5)",
            }}
          >
            ×
          </button>
          <span className="mikro">{t("assets.waehlerMikro")}</span>
          <span className="font-mark" style={{ fontSize: 26, fontWeight: 500, letterSpacing: "-.014em" }}>
            {t("assets.waehlerTitel")}
          </span>
          <span
            style={{
              fontSize: "var(--t-body)",
              lineHeight: 1.55,
              color: "var(--c-schrift-still)",
              textWrap: "pretty",
            }}
          >
            Sichtbar ist immer eine Auswahl, nie der ganze Bestand. Die Reihenfolge der Spalten
            folgt der Hierarchie.
          </span>
        </div>

        <div style={{ padding: "0 24px 12px", display: "flex", gap: 10, alignItems: "center" }}>
          <Suchfeld
            wert={suche}
            setzen={setSuche}
            platzhalter={t("assets.waehlerSuchen")}
            breite={{ flex: 1 }}
          />
          <span className="font-mono" style={{ fontSize: 11, opacity: 0.68 }}>
            {t("assets.waehlerVon", { gefiltert: gefiltert.length, gesamt: alle.length })}
          </span>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflow: "auto", padding: "0 24px" }}>
          {gezeigt.map((a) => {
            const drin = gewaehlt.includes(a.itemId);
            return (
              <button
                key={a.itemId}
                onClick={() => {
                  setzen(
                    drin ? gewaehlt.filter((x) => x !== a.itemId) : [...gewaehlt, a.itemId],
                  );
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "9px 12px",
                  borderRadius: 6,
                  marginBottom: 2,
                  width: "100%",
                  border: 0,
                  textAlign: "left",
                  background: drin ? "rgb(0 165 135 / 0.14)" : "transparent",
                }}
              >
                <span
                  aria-hidden
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: 3,
                    border: `1px solid ${drin ? "rgb(0 165 135 / 0.7)" : "rgb(255 255 255 / 0.3)"}`,
                    background: drin ? "var(--c-akzent)" : "transparent",
                  }}
                />
                <span className="font-mono" style={{ fontSize: "var(--t-mono)", width: 190, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {a.itemId}
                </span>
                <span style={{ fontSize: "var(--t-body)", opacity: 0.64, flex: 1 }}>
                  {a.hierarchiePfad.at(-1) ?? ""}
                </span>
                <span className="font-mono" style={{ fontSize: 11, opacity: 0.68 }}>
                  {t("assets.waehlerWerte", { anzahl: a.werte })}
                </span>
              </button>
            );
          })}
          {gefiltert.length > 60 && (
            <p style={{ padding: 12, fontSize: "var(--t-body)", opacity: 0.64, textAlign: "center" }}>
              {t("assets.waehlerWeitere", { anzahl: gefiltert.length - 60 })}
            </p>
          )}
        </div>

        <div style={{ padding: "16px 24px 20px", display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Knopf
            onClick={() => {
              setzen([]);
            }}
            style={{ color: "#fff" }}
          >
            {t("assets.auswahlLeeren")}
          </Knopf>
          <div style={{ flex: 1 }} />
          <Knopf art="haupt" onClick={schliessen}>
            {t("allgemein.uebernehmen")}
          </Knopf>
        </div>
      </div>
    </div>
  );
}
