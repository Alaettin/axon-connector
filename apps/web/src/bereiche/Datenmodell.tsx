import { useMemo, useRef, useState, type DragEvent } from "react";
import { useTranslation } from "react-i18next";
import { useOutletContext } from "react-router";
import {
  Aenderungszaehler,
  Beanstandungszeile,
  Bereichskopf,
  Einfuegemarke,
  Bestaetigung,
  Dialog,
  Glaskarte,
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
import { Griff, Menue, randRollen, stelleAusLuecke } from "@/bausteine/Ziehen";
import { useTabellenweg, Vorschaufuss } from "@/components/Tabellenweg";
import { useMeldeOffen } from "@/store/entwuerfe";
import type { BereichKontext } from "@/daten/kontext";
import type {
  Aenderung,
  BestandEigenschaft,
  Modelleigenschaft,
  Modellvorschau,
} from "@/daten/typen";

/**
 * Das Datenmodell: eine Zeile je Eigenschaft, sieben Spalten.
 *
 * **Keine Virtualisierung**, anders als beim Raster. Es ist eine Gittertabelle mit
 * `min-width: max-content` und `minmax`-Spalten, und genau das bricht eine Virtualisierung.
 *
 * Hier gibt jeder Spec-Begriff seinen eigenen Ort: `description`, `filters`, `semanticIds`
 * und der MLP-Schalter. Beim Vorgänger stehen sie nirgends oder stecken im Zellnamen.
 */

const RASTER =
  "240px 176px minmax(200px,1fr) 112px 92px minmax(250px,1.1fr) minmax(230px,1fr)";
const KENNUNG_REIN = /[^A-Za-z0-9_-]/g;

type Typfilter = "alle" | "prop" | "dok";

interface Entwurf {
  name?: string;
  beschreibung?: string;
  typ?: "property" | "document";
  mlp?: boolean;
  filter?: Record<string, string[]>;
  semanticIds?: string[];
  kennung?: string;
}

/** Zwei Listen und zwei Objekte gelten als gleich, wenn ihr JSON gleich ist. Reihenfolge zählt. */
function gleich(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Was ein eingelesenes Blatt am bestehenden Modell ändert.
 *
 * **Ein Abgleich, kein Ersetzen.** Der Bestandsimport wirft den ganzen Konnektor weg und legt
 * ihn neu an; das ginge hier auch, nähme aber alle Werte und Dokumentzuordnungen mit. Ein
 * Datenmodell zu pflegen heißt aber gerade, den Bestand zu behalten. Also entsteht aus dem
 * Vergleich eine Liste von Änderungen, und die läuft durch denselben Weg wie jede Bearbeitung
 * von Hand.
 */
function abgleiche(
  bestehend: BestandEigenschaft[],
  gelesen: Modelleigenschaft[],
): { neu: Modelleigenschaft[]; geaendert: Modelleigenschaft[]; entfaellt: BestandEigenschaft[] } {
  const nachId = new Map(bestehend.map((e) => [e.propertyId, e]));
  const gelesenIds = new Set(gelesen.map((e) => e.propertyId));

  const neu: Modelleigenschaft[] = [];
  const geaendert: Modelleigenschaft[] = [];
  for (const e of gelesen) {
    const alt = nachId.get(e.propertyId);
    if (alt === undefined) {
      neu.push(e);
    } else if (
      alt.name !== e.name ||
      alt.beschreibung !== e.beschreibung ||
      (alt.typ === "document") !== (e.typ === "document") ||
      alt.mlp !== e.mlp ||
      !gleich(alt.semanticIds, e.semanticIds) ||
      !gleich(alt.filter, e.filter)
    ) {
      geaendert.push(e);
    }
  }

  return {
    neu,
    geaendert,
    entfaellt: bestehend.filter((e) => !gelesenIds.has(e.propertyId)),
  };
}

export function Datenmodell() {
  const { t } = useTranslation();
  const { bestand, neuLaden, senden, konnektor } = useOutletContext<BereichKontext>();

  const [suche, setSuche] = useState("");
  const [typfilter, setTypfilter] = useState<Typfilter>("alle");
  const [entwuerfe, setEntwuerfe] = useState<Record<string, Entwurf>>({});
  const [weg, setWeg] = useState<Record<string, true>>({});
  /**
   * Neu angelegte Datenpunkte samt der Stelle, an der sie stehen sollen.
   *
   * **Die Stelle gehört dazu.** Ohne sie hängte eine neue Zeile hinten an, bei 236 Zeilen also
   * weit außerhalb des Bildes: der Klick auf das Pluszeichen sah aus, als hätte er nichts
   * getan. Der Entwurf schiebt sie an die geklickte Fuge (`Datenmodell.dc.html:607-614`).
   */
  const [neue, setNeue] = useState<{ propertyId: string; stelle: number }[]>([]);
  const [kennungEdit, setKennungEdit] = useState<string | null>(null);
  const [warnung, setWarnung] = useState<{ x: number; y: number; zeichen: string[] } | null>(null);
  const [frage, setFrage] = useState<{
    anker: { x: number; y: number };
    titel: string;
    text: string;
    ja: () => void;
  } | null>(null);
  const [speichert, setSpeichert] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const kennungFokus = useRef<string | null>(null);
  const warnUhr = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [modellLaeuft, setModellLaeuft] = useState(false);
  /** Eine gezogene Zeile und die Fuge unter dem Zeiger, gezählt in der sichtbaren Liste. */
  const [zug, setZug] = useState<{ propertyId: string; luecke: number } | null>(null);
  const zeilenflaeche = useRef<HTMLDivElement | null>(null);

  const modell = useTabellenweg<Modellvorschau>({
    herunterPfad: `/api/konnektoren/${konnektor.id}/datenmodell/excel`,
    vorschauPfad: `/api/konnektoren/${konnektor.id}/datenmodell/excel/vorschau`,
    // Kein Hochladeweg: was sich ändert, geht als Änderungsliste durch `/aenderungen`.
    uebernahmePfad: null,
    textHeraus: t("datenmodell.excelExport"),
    textHerein: t("datenmodell.excelImport"),
    titelHeraus: t("datenmodell.excelExportHinweis"),
    titelHerein: t("datenmodell.excelImportHinweis"),
    fehlerLesen: t("datenmodell.fehlerLesen"),
    fehlerUebernahme: t("datenmodell.fehlerUebernahme"),
    fertig: () => neuLaden(true),
  });

  const alle = useMemo(() => {
    const liste: BestandEigenschaft[] = [...(bestand?.eigenschaften ?? [])];
    // Von hinten nach vorn einsetzen, sonst verschiebt jede Einfügung die Stellen danach.
    for (const n of [...neue].sort((a, b) => b.stelle - a.stelle)) {
      liste.splice(Math.min(n.stelle, liste.length), 0, {
        propertyId: n.propertyId,
        name: "",
        beschreibung: "",
        typ: "property",
        mlp: false,
        filter: {},
        semanticIds: [],
        belegt: 0,
      });
    }
    return liste;
  }, [bestand, neue]);

  const gefiltert = useMemo(() => {
    const s = suche.trim().toLowerCase();
    return alle.filter((e) => {
      if (weg[e.propertyId] === true) return false;
      const typ = entwuerfe[e.propertyId]?.typ ?? (e.typ === "document" ? "document" : "property");
      if (typfilter === "prop" && typ === "document") return false;
      if (typfilter === "dok" && typ !== "document") return false;
      if (s === "") return true;
      const kennung = entwuerfe[e.propertyId]?.kennung ?? e.propertyId;
      const name = entwuerfe[e.propertyId]?.name ?? e.name;
      return (
        kennung.toLowerCase().includes(s) ||
        name.toLowerCase().includes(s) ||
        (entwuerfe[e.propertyId]?.semanticIds ?? e.semanticIds).some((x) =>
          x.toLowerCase().includes(s),
        )
      );
    });
  }, [alle, entwuerfe, weg, typfilter, suche]);

  const offen =
    Object.keys(entwuerfe).length + Object.keys(weg).length + neue.length;

  // Dem Wächter im Rahmen melden, damit ein Bereichswechsel nicht still verwirft.
  useMeldeOffen(offen);

  /** Ein freier Platzhaltername. Ein doppelter würde die Zeile mit einer anderen verwechseln. */
  function naechsterName(): string {
    for (let n = 1; ; n += 1) {
      const name = `NeuerDatenpunkt${String(n)}`;
      if (!alle.some((e) => e.propertyId === name)) return name;
    }
  }

  function aendere(propertyId: string, teil: Entwurf) {
    setEntwuerfe((e) => ({ ...e, [propertyId]: { ...e[propertyId], ...teil } }));
  }

  async function speichern() {
    setFehler(null);
    setSpeichert(true);
    try {
      const liste: Aenderung[] = [];
      /*
       * Von vorn nach hinten, und die Stelle geht mit. Der Dienst nummeriert nach jedem
       * Einsetzen neu; werden zwei Datenpunkte an Stelle 3 und 5 angelegt, muss der an
       * Stelle 3 zuerst kommen, sonst zählt die 5 gegen eine Liste, die noch eine Zeile
       * kürzer ist.
       */
      for (const n of [...neue].sort((a, b) => a.stelle - b.stelle)) {
        liste.push({ art: "eigenschaft-neu", propertyId: n.propertyId, stelle: n.stelle });
      }
      for (const [propertyId, e] of Object.entries(entwuerfe)) {
        if (e.kennung !== undefined && e.kennung !== propertyId) {
          liste.push({ art: "eigenschaft-um", vorher: propertyId, nachher: e.kennung });
        }
        const ziel = e.kennung ?? propertyId;
        const { kennung: _weg, ...rest } = e;
        if (Object.keys(rest).length > 0) {
          liste.push({ art: "eigenschaft-aendern", propertyId: ziel, ...rest });
        }
      }
      for (const propertyId of Object.keys(weg)) liste.push({ art: "eigenschaft-weg", propertyId });

      await senden(liste);
      setEntwuerfe({});
      setWeg({});
      setNeue([]);
      setKennungEdit(null);
      await neuLaden(true);
    } catch (ursache) {
      setFehler(ursache instanceof Error ? ursache.message : t("fehler.speichern"));
    } finally {
      setSpeichert(false);
    }
  }

  /**
   * Das eingelesene Modell übernehmen.
   *
   * Läuft über dieselbe Änderungsliste wie jede Bearbeitung von Hand, also mit denselben
   * Prüfungen im Dienst. Offene Entwürfe im Raster bleiben unangetastet: wer sie behalten
   * will, speichert sie vorher, wer nicht, verwirft sie beim Neuladen.
   */
  async function modellUebernehmen() {
    const gelesen = modell.gelesen;
    if (gelesen === null) return;
    setModellLaeuft(true);
    setFehler(null);
    try {
      const { neu, geaendert, entfaellt } = abgleiche(bestand?.eigenschaften ?? [], gelesen.eigenschaften);
      const liste: Aenderung[] = [];
      for (const e of neu) {
        liste.push({ art: "eigenschaft-neu", propertyId: e.propertyId, name: e.name, typ: e.typ });
      }
      for (const e of [...neu, ...geaendert]) {
        liste.push({
          art: "eigenschaft-aendern",
          propertyId: e.propertyId,
          name: e.name,
          beschreibung: e.beschreibung,
          typ: e.typ,
          mlp: e.mlp,
          filter: e.filter,
          semanticIds: e.semanticIds,
        });
      }
      for (const e of entfaellt) liste.push({ art: "eigenschaft-weg", propertyId: e.propertyId });

      await senden(liste);
      modell.abbrechen();
      await neuLaden(true);
    } catch (ursache) {
      setFehler(ursache instanceof Error ? ursache.message : t("datenmodell.fehlerUebernahme"));
    } finally {
      setModellLaeuft(false);
    }
  }

  /**
   * Eine Zeile an die Fuge `luecke` der **sichtbaren** Liste setzen.
   *
   * Suche und Typfilter blenden Zeilen aus, der Dienst zählt aber in der ganzen Liste. Die
   * Fuge wird deshalb an der Zeile verankert, vor der sie liegt (oder hinter der letzten).
   * Neue, ungespeicherte Zeilen gibt es dabei nicht: solange welche offen sind, ist das
   * Verschieben gesperrt, sonst verrutschte ihre vorgemerkte Stelle.
   */
  async function verschiebe(propertyId: string, luecke: number) {
    const voll = (bestand?.eigenschaften ?? []).map((e) => e.propertyId);
    const anker = gefiltert[luecke];
    const letzte = gefiltert.at(-1);
    const ziel =
      anker !== undefined
        ? voll.indexOf(anker.propertyId)
        : letzte !== undefined
          ? voll.indexOf(letzte.propertyId) + 1
          : -1;
    if (ziel < 0) return;
    const stelle = stelleAusLuecke(voll.indexOf(propertyId), ziel);
    if (stelle === null) return;
    setFehler(null);
    setSpeichert(true);
    try {
      await senden([{ art: "eigenschaft-verschieben", propertyId, stelle }]);
      await neuLaden(true);
    } catch (ursache) {
      setFehler(ursache instanceof Error ? ursache.message : t("fehler.speichern"));
    } finally {
      setSpeichert(false);
    }
  }

  /** Die Zeilenfuge unter dem Zeiger: vor der ersten Zeile, deren Mitte tiefer liegt. */
  function fugeUnter(clientY: number): number {
    const zeilen = zeilenflaeche.current?.querySelectorAll<HTMLElement>("[data-zeile]") ?? [];
    let n = 0;
    for (const z of zeilen) {
      const r = z.getBoundingClientRect();
      if (clientY < r.top + r.height / 2) return n;
      n += 1;
    }
    return n;
  }

  function ziehenUeber(e: DragEvent) {
    if (zug === null || zeilenflaeche.current === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    randRollen(zeilenflaeche.current, e, "y");
    const luecke = fugeUnter(e.clientY);
    if (luecke !== zug.luecke) setZug({ ...zug, luecke });
  }

  function ablegen(e: DragEvent) {
    if (zug === null) return;
    e.preventDefault();
    // Die Fuge vom letzten `dragover`, das ist die, an der die Linie stand.
    setZug(null);
    void verschiebe(zug.propertyId, zug.luecke);
  }

  const zugVon = zug === null ? -1 : gefiltert.findIndex((e) => e.propertyId === zug.propertyId);
  const zugLuecke = zug !== null && stelleAusLuecke(zugVon, zug.luecke) !== null ? zug.luecke : null;
  const ziehenGesperrt = neue.length > 0 || speichert;

  function tippeKennung(propertyId: string, roh: string, el: HTMLElement) {
    const sauber = roh.replace(KENNUNG_REIN, "").slice(0, 1000);
    if (sauber !== roh) {
      // Verbotene Zeichen werden entfernt **und** benannt. Ein Feld, das stillschweigend
      // frisst, was man tippt, wirkt kaputt.
      const zeichen = [...new Set([...roh].filter((z) => KENNUNG_REIN.test(z)))];
      const anker = ankerVon(el, 280);
      setWarnung({ ...anker, zeichen });
      if (warnUhr.current !== null) clearTimeout(warnUhr.current);
      warnUhr.current = setTimeout(() => {
        setWarnung(null);
      }, 2600);
    }
    aendere(propertyId, { kennung: sauber });
  }

  if (bestand === null) {
    return <Ladeanzeige text={t("datenmodell.laedt")} />;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, minHeight: 0, flex: 1 }}>
      <Bereichskopf
        titel={t("datenmodell.titel")}
        kennzahlen={[
          { wert: String(alle.length), label: t("datenmodell.eigenschaften") },
          {
            wert: String(alle.filter((e) => (entwuerfe[e.propertyId]?.typ ?? e.typ) === "document").length),
            label: t("datenmodell.davonDokumente"),
          },
        ]}
      />

      {alle.length === 0 ? (
        <Glaskarte style={{ flex: 1 }}>
          <Leerzustand
            titel={t("datenmodell.leerTitel")}
            text={t("datenmodell.leerText")}
            aktion={
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
                <Knopf
                  art="haupt"
                  onClick={() => {
                    const name = naechsterName();
                    setNeue([...neue, { propertyId: name, stelle: alle.length }]);
                    setKennungEdit(name);
                  }}
                >
                  {t("datenmodell.datenpunktAnlegen")}
                </Knopf>
                <Knopf onClick={modell.waehlen} style={{ color: "var(--c-schrift)" }}>
                  {t("datenmodell.excelImport")}
                </Knopf>
              </div>
            }
          />
          {/* Wie bei den Assets: der versteckte Dateiwähler hängt an den Knöpfen. */}
          <div style={{ display: "none" }}>{modell.knoepfe}</div>
        </Glaskarte>
      ) : (
        <>
          <Werkzeugleiste>
            <Segmentgruppe
              label={t("datenmodell.typ")}
              gewaehlt={typfilter}
              setzen={setTypfilter}
              werte={[
                { schluessel: "alle", text: t("datenmodell.alle") },
                { schluessel: "prop", text: "PROP" },
                { schluessel: "dok", text: "DOC" },
              ]}
            />
            <Suchfeld
              wert={suche}
              setzen={setSuche}
              platzhalter={t("datenmodell.suchen")}
              breite={{ flex: 1, minWidth: 170, maxWidth: 280 }}
            />
            <div style={{ flex: 1 }} />
            {/*
              Dasselbe Paar wie über den Assets, nur trägt es hier das Modell: sieben Spalten
              statt Werte. Der Weg herein ist ein Abgleich, kein Ersetzen.
            */}
            {modell.knoepfe}
            <Aenderungszaehler anzahl={offen} speichern={() => void speichern()} laeuft={speichert} />
          </Werkzeugleiste>

          {fehler !== null && (
            <span role="alert" style={{ color: "var(--c-fehler-text)", fontSize: "var(--t-ui)" }}>
              {fehler} Die Änderungen stehen noch offen.
            </span>
          )}

          <Glaskarte style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <div
              ref={zeilenflaeche}
              onDragOver={ziehenUeber}
              onDrop={ablegen}
              style={{ flex: 1, minHeight: 0, overflow: "auto" }}
            >
              <div style={{ minWidth: "max-content" }}>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: RASTER,
                    position: "sticky",
                    top: 0,
                    zIndex: 2,
                    background: "var(--c-dialog)",
                    borderBottom: "1px solid var(--glas-rand)",
                  }}
                >
                  {["id", "name", "beschreibung", "typ", "mlp", "semantik", "filter"].map((sp) => (
                    <span
                      key={sp}
                      className="mikro"
                      style={{
                        padding: "8px 14px",
                        opacity: 0.82,
                        borderRight: "1px solid rgb(27 29 38 / 0.05)",
                      }}
                    >
                      {t(`datenmodell.spalte.${sp}`)}
                    </span>
                  ))}
                </div>

                {gefiltert.map((e, zeilennummer) => {
                  const ent = entwuerfe[e.propertyId] ?? {};
                  const kennung = ent.kennung ?? e.propertyId;
                  const umbenannt = ent.kennung !== undefined && ent.kennung !== e.propertyId;
                  /*
                   * Eine gerade erst angelegte Zeile kann nicht „umbenannt" sein. Die DTI hat
                   * sie nie gesehen, es gibt also nichts, was danach nicht mehr gefunden
                   * würde. Die Warnung an dieser Stelle erschreckt ohne Anlass, und eine
                   * Warnung, die auch bei Harmlosem kommt, wird beim nächsten Mal überlesen.
                   * Der Entwurf schließt neue Zeilen ausdrücklich aus (`:606`, `!r.neu`).
                   */
                  const istNeu = neue.some((n) => n.propertyId === e.propertyId);
                  const typ = ent.typ ?? (e.typ === "document" ? "document" : "property");
                  const mlp = ent.mlp ?? e.mlp;
                  const semantik = ent.semanticIds ?? e.semanticIds;
                  const filter = ent.filter ?? e.filter;
                  const kennungFehler =
                    kennung.length === 0
                      ? t("datenmodell.idFehlt")
                      : kennung.length > 1000
                        ? t("datenmodell.idZuLang")
                        : alle.some((x) => x.propertyId !== e.propertyId && (entwuerfe[x.propertyId]?.kennung ?? x.propertyId) === kennung)
                          ? t("datenmodell.idVergeben")
                          : null;

                  return (
                    <div
                      key={e.propertyId}
                      data-zeile
                      style={{
                        position: "relative",
                        opacity: zug?.propertyId === e.propertyId ? 0.45 : 1,
                        display: "grid",
                        gridTemplateColumns: RASTER,
                        alignItems: "stretch",
                        borderBottom: "1px solid rgb(27 29 38 / 0.045)",
                        background: umbenannt && !istNeu ? "rgb(247 112 57 / 0.07)" : "transparent",
                      }}
                    >
                      {/*
                        Die Einfügemarke an der oberen Zeilenfuge, nach dem Entwurf
                        (`Datenmodell.dc.html:151`). Die geklickte Stelle geht als `stelle` mit
                        hinaus und überlebt damit das Speichern; bis zum 24.08.2026 wurde sie an
                        der API-Grenze weggeworfen und die neue Zeile sprang an den Anfang.
                      */}
                      {(zugLuecke === zeilennummer ||
                        (zugLuecke === gefiltert.length && zeilennummer === gefiltert.length - 1)) && (
                        <div
                          className="einfuegelinie"
                          data-einfuegelinie
                          style={{
                            left: 0,
                            right: 0,
                            height: 2,
                            ...(zugLuecke === zeilennummer ? { top: -1 } : { bottom: -1 }),
                          }}
                        />
                      )}
                      <Einfuegemarke
                        titel={t("datenmodell.hierEinfuegen")}
                        // An der oberen Fuge der Zeile, halb darüber hinausragend.
                        style={{ top: -10, left: 6 }}
                        onClick={() => {
                          const name = naechsterName();
                          setNeue([
                            ...neue.map((n) => (n.stelle >= zeilennummer ? { ...n, stelle: n.stelle + 1 } : n)),
                            { propertyId: name, stelle: zeilennummer },
                          ]);
                          setKennungEdit(name);
                        }}
                      />
                      {/* ID */}
                      <div style={{ padding: "8px 14px", display: "flex", flexDirection: "column", gap: 5, borderRight: "1px solid rgb(27 29 38 / 0.05)" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <Griff
                            titel={ziehenGesperrt && !speichert ? t("datenmodell.ziehenGesperrt") : t("datenmodell.zeileZiehen")}
                            gesperrt={ziehenGesperrt}
                            bild={(g) => g.closest("[data-zeile]")}
                            beimStart={() => {
                              setZug({ propertyId: e.propertyId, luecke: zeilennummer });
                            }}
                            beimEnde={() => {
                              setZug(null);
                            }}
                          />
                          {kennungEdit === e.propertyId ? (
                            <input
                              ref={(el) => {
                                if (el !== null && kennungFokus.current !== e.propertyId) {
                                  kennungFokus.current = e.propertyId;
                                  el.focus({ preventScroll: true });
                                  el.setSelectionRange(el.value.length, el.value.length);
                                }
                              }}
                              value={kennung}
                              onChange={(ev) => {
                                tippeKennung(e.propertyId, ev.target.value, ev.target);
                              }}
                              onKeyDown={(ev) => {
                                if (ev.key === "Enter" && kennungFehler === null) {
                                  kennungFokus.current = null;
                                  setKennungEdit(null);
                                }
                                if (ev.key === "Escape") {
                                  setEntwuerfe((x) => {
                                    const { [e.propertyId]: alt, ...rest } = x;
                                    const { kennung: _k, ...ohne } = alt ?? {};
                                    return Object.keys(ohne).length > 0
                                      ? { ...rest, [e.propertyId]: ohne }
                                      : rest;
                                  });
                                  kennungFokus.current = null;
                                  setKennungEdit(null);
                                }
                              }}
                              onBlur={() => {
                                // Bei Fehler hält das Feld den Nutzer fest, statt einen
                                // ungültigen Zustand zu übernehmen.
                                if (kennungFehler === null) {
                                  kennungFokus.current = null;
                                  setKennungEdit(null);
                                }
                              }}
                              className="font-mono outline-none"
                              style={{
                                width: "100%",
                                padding: "4px 6px",
                                borderRadius: 3,
                                border: 0,
                                color: "var(--c-schrift)",
                                fontSize: "var(--t-mono)",
                                background: kennungFehler === null ? "rgb(247 112 57 / 0.16)" : "rgb(194 78 30 / 0.2)",
                                boxShadow: `inset 0 0 0 1px ${kennungFehler === null ? "rgb(247 112 57 / 0.7)" : "rgb(194 78 30 / 0.85)"}`,
                              }}
                            />
                          ) : (
                            <span
                              // Der Griff für die Abnahme, siehe `data-zelle` im Raster.
                              data-kennung={kennung}
                              onClick={() => {
                                setKennungEdit(e.propertyId);
                              }}
                              className="font-mono"
                              style={{ fontSize: "var(--t-mono)", wordBreak: "break-all", cursor: "text", flex: 1 }}
                            >
                              {kennung}
                            </span>
                          )}
                          <Menue
                            titel={t("datenmodell.zeileMenue", { id: kennung })}
                            punkte={[
                              {
                                text: t("verschieben.nachOben"),
                                aus: ziehenGesperrt || zeilennummer === 0,
                                tun: () => {
                                  void verschiebe(e.propertyId, zeilennummer - 1);
                                },
                              },
                              {
                                text: t("verschieben.nachUnten"),
                                aus: ziehenGesperrt || zeilennummer === gefiltert.length - 1,
                                tun: () => {
                                  void verschiebe(e.propertyId, zeilennummer + 2);
                                },
                              },
                              {
                                text: t("datenmodell.zeileEntfernen"),
                                gefahr: true,
                                tun: (el) => {
                                  setFrage({
                                    anker: ankerVon(el, 320, 190),
                                    titel: t("datenmodell.entfernenTitel"),
                                    text: t("datenmodell.entfernenText", { kennung }),
                                    ja: () => {
                                      setWeg((w) => ({ ...w, [e.propertyId]: true }));
                                    },
                                  });
                                },
                              },
                            ]}
                          />
                        </div>

                        {umbenannt && !istNeu && kennungFehler === null && (
                          /*
                           * Es gibt keinen Änderungsverlauf. Diese Warnung ist die einzige
                           * Stelle, an der jemand erfährt, dass auf der DTI-Seite gleich
                           * still ein Feld verschwindet. Sie darf nicht wegfallen.
                           */
                          <div
                            style={{
                              display: "flex",
                              alignItems: "flex-start",
                              gap: 6,
                              padding: "7px 8px",
                              borderRadius: 4,
                              background: "rgb(247 112 57 / 0.14)",
                              border: "1px solid rgb(247 112 57 / 0.5)",
                            }}
                          >
                            <span aria-hidden style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--c-warn)", marginTop: 4, flex: "none" }} />
                            <span style={{ fontSize: "var(--t-ui)", lineHeight: 1.4 }}>
                              {t("datenmodell.umbenanntWarnung", { vorher: e.propertyId })}
                            </span>
                          </div>
                        )}
                        {kennungFehler !== null && (
                          <span style={{ fontSize: "var(--t-ui)", lineHeight: 1.4, color: "var(--c-fehler-text)" }}>
                            {kennungFehler}
                          </span>
                        )}
                      </div>

                      <Feld
                        wert={ent.name ?? e.name}
                        setzen={(w) => {
                          aendere(e.propertyId, { name: w });
                        }}
                        platzhalter={t("datenmodell.namePlatzhalter")}
                        geaendert={ent.name !== undefined && ent.name !== e.name}
                      />
                      <Feld
                        wert={ent.beschreibung ?? e.beschreibung}
                        setzen={(w) => {
                          aendere(e.propertyId, { beschreibung: w });
                        }}
                        platzhalter={t("datenmodell.beschreibungPlatzhalter")}
                        geaendert={ent.beschreibung !== undefined && ent.beschreibung !== e.beschreibung}
                      />

                      {/* Typ */}
                      <div style={{ padding: "8px 14px", display: "flex", alignItems: "flex-start" }}>
                        <div style={{ display: "inline-flex", gap: 2, padding: 2, borderRadius: 999, border: "1px solid var(--glas-rand)", background: "var(--c-mulde)" }}>
                          {(["property", "document"] as const).map((t) => (
                            <button
                              key={t}
                              onClick={() => {
                                aendere(e.propertyId, { typ: t });
                              }}
                              className="mikro"
                              style={{
                                padding: "4px 9px",
                                borderRadius: 999,
                                border: 0,
                                cursor: "pointer",
                                background:
                                  typ !== t
                                    ? "transparent"
                                    : t === "document"
                                      ? "var(--c-dokument-flaeche)"
                                      : "#fff",
                                boxShadow: typ === t ? "0 1px 2px rgb(27 29 38 / 0.14)" : "none",
                                color:
                                  typ !== t
                                    ? "var(--c-schrift-stiller)"
                                    : t === "document"
                                      ? "var(--c-dokument-text)"
                                      : "var(--c-schrift)",
                              }}
                            >
                              {t === "document" ? "DOC" : "PROP"}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* MLP */}
                      <div style={{ padding: "8px 14px", display: "flex", alignItems: "flex-start" }}>
                        <button
                          onClick={() => {
                            aendere(e.propertyId, { mlp: !mlp });
                          }}
                          title={t(mlp ? "datenmodell.mlpJa" : "datenmodell.mlpNein")}
                          style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 6px", border: 0, borderRadius: 4, background: "transparent", color: mlp ? "var(--c-schrift)" : "var(--c-schrift-still)" }}
                        >
                          <span aria-hidden style={{ position: "relative", width: 26, height: 15, borderRadius: 8, background: mlp ? "var(--c-akzent)" : "rgb(27 29 38 / 0.11)", transition: "background 180ms" }}>
                            <span style={{ position: "absolute", top: 2, left: mlp ? 13 : 2, width: 11, height: 11, borderRadius: "50%", background: "#fff", boxShadow: "0 1px 2px rgb(27 29 38 / 0.2)", transition: "left 180ms cubic-bezier(.2,.7,.3,1)" }} />
                          </span>
                          <span className="font-mono" style={{ fontSize: 11 }}>{t(mlp ? "datenmodell.ja" : "datenmodell.nein")}</span>
                        </button>
                      </div>

                      <Marken
                        werte={semantik}
                        setzen={(w) => {
                          aendere(e.propertyId, { semanticIds: w });
                        }}
                        platzhalter={t("datenmodell.semantikPlatzhalter")}
                      />

                      <Filter
                        filter={filter}
                        setzen={(f) => {
                          aendere(e.propertyId, { filter: f });
                        }}
                      />
                    </div>
                  );
                })}

                <div style={{ display: "flex", alignItems: "center", padding: "10px 14px" }}>
                  <Knopf
                    onClick={() => {
                      const name = naechsterName();
                      setNeue([...neue, { propertyId: name, stelle: alle.length }]);
                      setKennungEdit(name);
                    }}
                  >
                    {t("datenmodell.datenpunktPlus")}
                  </Knopf>
                </div>
              </div>
            </div>
          </Glaskarte>
        </>
      )}

      {warnung !== null && (
        <div
          style={{
            position: "fixed",
            top: warnung.y,
            left: warnung.x,
            zIndex: 9,
            width: 280,
            borderRadius: 6,
            background: "var(--c-dialog)",
            border: "1px solid rgb(247 112 57 / 0.6)",
            boxShadow: "0 12px 32px rgb(27 29 38 / 0.14)",
            padding: "9px 11px",
            display: "flex",
            flexDirection: "column",
            gap: 4,
            pointerEvents: "none",
          }}
        >
          <span className="mikro" style={{ color: "var(--c-warn)", display: "flex", alignItems: "center", gap: 6 }}>
            <span aria-hidden style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--c-warn)" }} />
            Zeichen nicht erlaubt
            <span className="font-mono" style={{ color: "var(--c-schrift)", letterSpacing: 0, textTransform: "none" }}>
              {warnung.zeichen.join(" ")}
            </span>
          </span>
          <span style={{ fontSize: "var(--t-ui)", lineHeight: 1.45, color: "var(--c-schrift-still)" }}>
            Erlaubt sind Buchstaben, Ziffern, Unterstrich und Minus.
          </span>
        </div>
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

      {(modell.gelesen !== null || modell.fehler !== null) && (
        <Modellabgleich
          weg={modell}
          bestehend={bestand?.eigenschaften ?? []}
          uebernehmen={() => void modellUebernehmen()}
          laeuft={modellLaeuft}
        />
      )}
    </div>
  );
}

/**
 * Was ein eingelesenes Blatt am Modell ändern würde, vor dem Übernehmen.
 *
 * Vier Zahlen und, wo es sie gibt, die Kennungen dazu. Die Zahl allein sagt nicht, ob der
 * Import das Richtige tut: „1 entfällt" ist harmlos oder ein Verlust, je nachdem welcher
 * Datenpunkt gemeint ist, und die Werte an einem entfallenden Datenpunkt gehen mit.
 */
function Modellabgleich({
  weg,
  bestehend,
  uebernehmen,
  laeuft,
}: {
  weg: ReturnType<typeof useTabellenweg<Modellvorschau>>;
  bestehend: BestandEigenschaft[];
  uebernehmen: () => void;
  laeuft: boolean;
}) {
  const { t } = useTranslation();
  const gelesen = weg.gelesen;
  const blockierend = (gelesen?.beanstandungen ?? []).filter((b) => b.art === "fehler");
  const abgleich =
    gelesen === null ? null : abgleiche(bestehend, gelesen.eigenschaften);
  const nichtsZuTun =
    abgleich !== null &&
    abgleich.neu.length === 0 &&
    abgleich.geaendert.length === 0 &&
    abgleich.entfaellt.length === 0;

  return (
    <Dialog
      mikro={gelesen === null ? undefined : t("datenmodell.importMikro", { blatt: gelesen.ueberblick.blatt })}
      titel={t("datenmodell.importTitel")}
      schliessen={weg.abbrechen}
      fuss={
        gelesen === null ? (
          <Knopf onClick={weg.abbrechen} style={{ color: "var(--c-schrift)" }}>
            {t("allgemein.schliessen")}
          </Knopf>
        ) : (
          <Vorschaufuss
            uebernehmen={uebernehmen}
            abbrechen={weg.abbrechen}
            gesperrt={blockierend.length > 0 || nichtsZuTun}
            laeuft={laeuft}
            laeuftText={t("allgemein.laedt")}
            warnend={blockierend.length > 0}
            satz={
              blockierend.length > 0
                ? t("datenmodell.fehlerBlockieren")
                : nichtsZuTun
                  ? t("datenmodell.nichtsZuTun")
                  : t("datenmodell.wirktSofort")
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

      {gelesen !== null && abgleich !== null && (
        <>
          <div style={{ display: "flex", gap: 26, flexWrap: "wrap" }}>
            <Zahl wert={gelesen.ueberblick.eigenschaften} text={t("datenmodell.gelesen")} />
            <Zahl wert={abgleich.neu.length} text={t("datenmodell.neu")} />
            <Zahl wert={abgleich.geaendert.length} text={t("datenmodell.geaendert")} />
            <Zahl wert={abgleich.entfaellt.length} text={t("datenmodell.entfaellt")} />
          </div>

          {abgleich.neu.length > 0 && (
            <Kennungen titel={t("datenmodell.neu")} ids={abgleich.neu.map((e) => e.propertyId)} />
          )}
          {abgleich.geaendert.length > 0 && (
            <Kennungen
              titel={t("datenmodell.geaendert")}
              ids={abgleich.geaendert.map((e) => e.propertyId)}
            />
          )}
          {abgleich.entfaellt.length > 0 && (
            <Kennungen
              titel={t("datenmodell.entfaellt")}
              ids={abgleich.entfaellt.map((e) => e.propertyId)}
              warnend
            />
          )}

          {gelesen.beanstandungen.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span className="mikro">{t("datenmodell.beanstandungen")}</span>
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

/** Eine Gruppe betroffener Kennungen als Marken. */
function Kennungen({ titel, ids, warnend = false }: { titel: string; ids: string[]; warnend?: boolean }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
      <span className="mikro">{titel}</span>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {ids.map((id) => (
          <span
            key={id}
            className="font-mono"
            style={{
              fontSize: 11,
              padding: "3px 8px",
              borderRadius: 4,
              border: `1px solid ${warnend ? "rgb(247 112 57 / 0.45)" : "var(--glas-rand)"}`,
              background: warnend ? "rgb(247 112 57 / 0.12)" : "rgb(27 29 38 / 0.045)",
            }}
          >
            {id}
          </span>
        ))}
      </div>
    </div>
  );
}

function Feld({
  wert,
  setzen,
  platzhalter,
  geaendert,
}: {
  wert: string;
  setzen: (w: string) => void;
  platzhalter: string;
  /**
   * Trägt das Feld eine **offene Änderung**?
   *
   * Bis zum 12.08.2026 war hier `gefuellt` gefragt, also ob überhaupt etwas drinsteht. Damit
   * waren zwei ganze Spalten dauerhaft grün, und Grün heißt in dieser Anwendung überall
   * sonst „noch nicht gespeichert". Eine Farbe, die immer leuchtet, sagt nichts mehr.
   */
  geaendert: boolean;
}) {
  return (
    <div style={{ padding: "8px 14px", borderRight: "1px solid rgb(27 29 38 / 0.05)" }}>
      <input
        value={wert}
        onChange={(e) => {
          setzen(e.target.value);
        }}
        placeholder={platzhalter}
        className="outline-none"
        style={{
          width: "100%",
          padding: "4px 6px",
          margin: "-4px -6px",
          borderRadius: 3,
          border: 0,
          background: geaendert ? "var(--c-entwurf-flaeche)" : "transparent",
          boxShadow: geaendert ? "inset 0 -2px 0 var(--c-entwurf)" : "none",
          color: "var(--c-schrift)",
          fontSize: "var(--t-body)",
        }}
      />
    </div>
  );
}


/** Semantische Kennungen als Marken, nicht als JSON-Feld. */
function Marken({
  werte,
  setzen,
  platzhalter,
}: {
  werte: string[];
  setzen: (w: string[]) => void;
  platzhalter: string;
}) {
  const [neu, setNeu] = useState("");
  /*
   * Übernommen wird bei Enter **und** beim Verlassen des Feldes. Bis zum 07.12.2026 nur bei
   * Enter: wer tippte und dann auf Speichern klickte, sah den Text im Feld, gezählt wurde
   * aber keine Änderung, und er ging still verloren.
   */
  function uebernehmen() {
    const w = neu.trim();
    if (w !== "" && !werte.includes(w)) setzen([...werte, w]);
    setNeu("");
  }
  return (
    <div style={{ padding: "8px 14px", display: "flex", flexDirection: "column", gap: 6, borderRight: "1px solid rgb(27 29 38 / 0.05)" }}>
      {werte.map((w) => (
        <span
          key={w}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 7,
            padding: "3px 5px 3px 8px",
            borderRadius: 4,
            background: "rgb(27 29 38 / 0.063)",
            border: "1px solid rgb(27 29 38 / 0.077)",
            maxWidth: "100%",
          }}
        >
          <span className="font-mono" style={{ fontSize: 11, wordBreak: "break-all" }}>{w}</span>
          <Kreuz
            gross={false}
            titel={`${w} entfernen`}
            onClick={() => {
              setzen(werte.filter((x) => x !== w));
            }}
          />
        </span>
      ))}
      <input
        value={neu}
        onChange={(e) => {
          setNeu(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") uebernehmen();
          if (e.key === "Escape") setNeu("");
        }}
        onBlur={uebernehmen}
        placeholder={platzhalter}
        className="font-mono outline-none"
        style={{
          width: "100%",
          padding: "4px 8px",
          borderRadius: 4,
          background: "rgb(27 29 38 / 0.045)",
          border: "1px dashed rgb(27 29 38 / 0.132)",
          color: "var(--c-schrift)",
          fontSize: 11,
        }}
      />
    </div>
  );
}

/** Filter als Schlüsselmarken mit Wertmarken darunter, ausdrücklich **nicht** als JSON. */
function Filter({
  filter,
  setzen,
}: {
  filter: Record<string, string[]>;
  setzen: (f: Record<string, string[]>) => void;
}) {
  const { t } = useTranslation();
  const [neuerSchluessel, setNeuerSchluessel] = useState<string | null>(null);
  const [neuerWert, setNeuerWert] = useState<{ schluessel: string; text: string } | null>(null);
  /*
   * Wie bei den Semantic IDs: übernommen wird bei Enter **und** beim Verlassen des Feldes,
   * nur Escape bricht ab. Bis zum 07.12.2026 verwarf das Verlassen den getippten Text.
   * Der Merker fängt ein Blur ab, das beim Ausblenden nach Enter oder Escape noch eintrifft.
   */
  const erledigt = useRef(false);

  function wertUebernehmen(schluessel: string, text: string) {
    if (erledigt.current) return;
    erledigt.current = true;
    const werte = filter[schluessel] ?? [];
    const w = text.trim();
    if (w !== "" && !werte.includes(w)) setzen({ ...filter, [schluessel]: [...werte, w] });
    setNeuerWert(null);
  }

  function schluesselUebernehmen(text: string) {
    if (erledigt.current) return;
    erledigt.current = true;
    const s = text.trim();
    if (s !== "" && filter[s] === undefined) setzen({ ...filter, [s]: [] });
    setNeuerSchluessel(null);
  }

  return (
    <div style={{ padding: "8px 14px", display: "flex", flexDirection: "column", gap: 9 }}>
      {Object.entries(filter).map(([schluessel, werte]) => (
        <div key={schluessel} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "2px 4px 2px 7px", borderRadius: 3, background: "rgb(0 165 135 / 0.18)", border: "1px solid rgb(0 165 135 / 0.55)", alignSelf: "flex-start" }}>
            <span className="mikro" style={{ color: "var(--c-akzent-hell)" }}>{schluessel}</span>
            <Kreuz
              gross={false}
              titel={t("datenmodell.schluesselEntfernen")}
              onClick={() => {
                const { [schluessel]: _weg, ...rest } = filter;
                setzen(rest);
              }}
            />
          </span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {werte.map((w) => (
              <span key={w} style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "2px 4px 2px 7px", borderRadius: 3, background: "var(--c-filterwert)", border: "1px solid var(--c-filterwert-rand)" }}>
                <span className="font-mono" style={{ fontSize: 11 }}>{w}</span>
                <Kreuz
                  gross={false}
                  titel={`${w} entfernen`}
                  onClick={() => {
                    setzen({ ...filter, [schluessel]: werte.filter((x) => x !== w) });
                  }}
                />
              </span>
            ))}
            {neuerWert?.schluessel === schluessel ? (
              <input
                autoFocus
                value={neuerWert.text}
                onChange={(e) => {
                  setNeuerWert({ schluessel, text: e.target.value });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") wertUebernehmen(schluessel, neuerWert.text);
                  if (e.key === "Escape") {
                    erledigt.current = true;
                    setNeuerWert(null);
                  }
                }}
                onBlur={() => {
                  wertUebernehmen(schluessel, neuerWert.text);
                }}
                placeholder={t("datenmodell.wertEnter")}
                className="font-mono outline-none"
                style={{ width: 96, padding: "3px 7px", borderRadius: 3, border: 0, background: "var(--c-filterwert)", boxShadow: "inset 0 0 0 1px rgb(226 183 228 / 0.7)", color: "var(--c-schrift)", fontSize: 11 }}
              />
            ) : (
              <button
                onClick={() => {
                  erledigt.current = false;
                  setNeuerWert({ schluessel, text: "" });
                }}
                className="mikro"
                style={{ padding: "3px 7px", borderRadius: 3, border: "1px solid rgb(226 183 228 / 0.4)", background: "transparent", color: "rgb(226 183 228 / 0.8)" }}
              >
                {t("datenmodell.wertHinzu")}
              </button>
            )}
          </div>
        </div>
      ))}

      {neuerSchluessel === null ? (
        <button
          onClick={() => {
            erledigt.current = false;
            setNeuerSchluessel("");
          }}
          className="mikro"
          style={{ alignSelf: "flex-start", padding: "4px 8px", borderRadius: 3, border: "1px solid rgb(0 165 135 / 0.5)", background: "transparent", color: "var(--c-akzent-hell)" }}
        >
          {t("datenmodell.schluesselHinzu")}
        </button>
      ) : (
        <input
          autoFocus
          value={neuerSchluessel}
          onChange={(e) => {
            setNeuerSchluessel(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") schluesselUebernehmen(neuerSchluessel);
            if (e.key === "Escape") {
              erledigt.current = true;
              setNeuerSchluessel(null);
            }
          }}
          onBlur={() => {
            schluesselUebernehmen(neuerSchluessel);
          }}
          placeholder={t("datenmodell.schluesselEnter")}
          className="font-mono outline-none"
          style={{ width: 126, padding: "4px 8px", borderRadius: 3, border: 0, background: "rgb(0 165 135 / 0.16)", boxShadow: "inset 0 0 0 1px rgb(0 165 135 / 0.7)", color: "var(--c-schrift)", fontSize: 11 }}
        />
      )}
    </div>
  );
}
