import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { useOutletContext } from "react-router";
import {
  Aenderungszaehler,
  AnkerPopover,
  Bereichskopf,
  Einfuegemarke,
  Bestaetigung,
  Glaskarte,
  Hinweiszeichen,
  Kippschalter,
  Knopf,
  Kreuz,
  Ladeanzeige,
  Leerzustand,
  Segmentgruppe,
  Suchfeld,
  Werkzeugleiste,
  ankerVon,
} from "@/bausteine/Bausteine";
import { Griff, Menue, randRollen, stelleAusLuecke } from "@/bausteine/Ziehen";
import { Excelvorschau, useExcelweg } from "@/components/Excelweg";
import { Hinweise, type Hinweis } from "./raster/Hinweise";
import {
  bereichVon,
  fuellPaare,
  gleicheEintraege,
  merke,
  naechsteZeile,
  tsvLesen,
  tsvSchreiben,
  wiederhole,
  zeilenAb,
  zurueck,
  type Bereich,
  type Punkt,
  type Verlauf,
} from "@/bereiche/raster/raster";
import { useMeldeOffen } from "@/store/entwuerfe";
import type { BereichKontext } from "@/daten/kontext";
import type {
  Aenderung,
  BestandEigenschaft,
  BestandWert,
  DateiEintrag,
} from "@/daten/typen";

/**
 * Das Raster: Zeilen sind Datenpunkte, Spalten sind Assets.
 *
 * Der dichteste Bildschirm der Anwendung, und der einzige, der wie eine Tabellenkalkulation
 * aussehen darf.
 *
 * **Alle Assets stehen als Spalten da.** Bis zum 11.12.2026 zeigte das Raster sieben, und
 * wer ein anderes sehen wollte, ging über „Spalten wählen". Jetzt scrollt man, die Suche
 * springt zu einem Asset, und die Werte lädt der Rahmen nur für das, was gerade zu sehen ist.
 * Neue Assets und Datenpunkte entstehen am Ende, in der Plus-Spalte und der Plus-Zeile.
 *
 * **Die Sprache ist eine eigene Achse, kein Namenspräfix.** Im Blattformat des Vorgängers
 * steckt sie als `EN:` im Zellnamen; hier steht sie über dem Raster als Umschalter, und der
 * Zustand „nebeneinander" teilt jede Spalte in so viele Teilfelder wie Sprachen.
 */

const ZEILENHOEHE = 36;
const SPALTE = 240;
const SPALTE_BREIT = 380;
const KOPFSPALTE = 300;
const KOPFZEILE = 52;
const PLUSSPALTE = 230;
/** Vorlauf beim Virtualisieren, in Zeilen und Spalten. */
const VORLAUF_Z = 4;
const VORLAUF_S = 1;
/** So viele Assets links und rechts der Sicht lädt das Raster schon mit. */
const VORLAUF_WERTE = 4;

type Zeilenart = "alle" | "prop" | "dok";
type Richtung = "unten" | "oben" | "rechts" | "links";
/** Wie eine Bearbeitung endet: an Ort und Stelle, verworfen oder mit einem Schritt weiter. */
type Ende = "fertig" | "abbruch" | Richtung;

type Zeile =
  | { art: "ebene"; level: number; name: string }
  | { art: "plusEbene" }
  | { art: "punkt"; e: BestandEigenschaft }
  | { art: "plusPunkt" };

/**
 * Was in einer Item-ID oder Property ID stehen darf.
 *
 * Dieselbe Regel wie im Dienst (`services/pruefungen.ts`, `KENNUNG_ERLAUBT`). Sie steht hier
 * ein zweites Mal, und das ist Absicht: verbindlich ist der Dienst, aber eine Kennung, die
 * erst beim Speichern zurückkommt, kostet den Nutzer den ganzen Sammelvorgang. Der Dienst
 * bleibt die Prüfstelle, die Oberfläche ist die Warnung davor.
 */
const ITEMID_ERLAUBT = /^[A-Za-z0-9_-]+$/;

/** Die verbotenen Zeichen einer Eingabe, ohne Wiederholungen. */
function verboteneZeichen(text: string): string[] {
  // Ein Leerzeichen wäre in der Meldung unsichtbar, deshalb steht es als ␣ da.
  return [...new Set([...text].filter((z) => !/[A-Za-z0-9_-]/.test(z)))].map((z) => (z === " " ? "␣" : z));
}

function ohne<T>(v: Record<string, T>, schluessel: string): Record<string, T> {
  const neu = { ...v };
  delete neu[schluessel];
  return neu;
}

/** Eine Zelle des Rasters: Hierarchie, Wert oder Dokument, mit ihrem Entwurfsschlüssel. */
interface Zellort {
  schluessel: string;
  art: "hier" | "wert" | "dok";
  itemId: string;
}

/** Die Entwürfe, die Rückgängig und Wiederholen betreffen. */
interface Entwurfsstand {
  entwurf: Record<string, string>;
  hEntwurf: Record<string, string>;
  dokEntwurf: Record<string, string | null>;
}

/** Hierarchiezellen haben den Schlüssel `itemId|stufe`, Wertzellen `propertyId|itemId|sprache`. */
function istHierarchieSchluessel(schluessel: string): boolean {
  return schluessel.split("|").length === 2;
}

export function AssetsUndWerte() {
  const { t } = useTranslation();
  const {
    konnektor,
    bestand,
    dateien: geladeneDateien,
    neuLaden,
    senden,
    setAssetauswahl,
  } = useOutletContext<BereichKontext>();
  const excel = useExcelweg(konnektor.id, () => neuLaden(true));
  /*
   * Die Dateien kommen aus dem Rahmen, nicht aus einem eigenen Ladeweg. Der eigene lud nur
   * beim Betreten des Bereichs: eine gerade hochgeladene Datei war in der Dokumentwahl nicht
   * zu finden, bis man den Bereich verließ und neu betrat.
   */
  const dateien = geladeneDateien ?? [];

  /*
   * **Voreingestellt aus.** Wer den Bildschirm öffnet, will sehen, was im Datenmodell steht,
   * auch die leeren Zeilen: an einer leeren Zeile erkennt man, dass ein Datenpunkt noch
   * gefüllt werden muss.
   */
  const [nurBelegt, setNurBelegt] = useState(false);
  const [hierarchieAn, setHierarchieAn] = useState(true);
  const [zeilenart, setZeilenart] = useState<Zeilenart>("alle");
  const [sprache, setSprache] = useState<string>("alle");
  const [suche, setSuche] = useState("");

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
  /** Nur noch für den Leerzustand: dort gibt es kein Raster und damit keine Plus-Spalte. */
  const [neuesAsset, setNeuesAsset] = useState<string | null>(null);
  /** Eine Ebene **zwischen** zwei vorhandenen, über die Einfügemarke an der Zeilenfuge. */
  const [neueEbene, setNeueEbene] = useState<{ level: number; name: string } | null>(null);
  const [frage, setFrage] = useState<{
    anker: { x: number; y: number };
    titel: string;
    text: string;
    ja: () => void;
  } | null>(null);
  const [speichert, setSpeichert] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  // Die Eingaben am Ende des Rasters.
  const [plusAsset, setPlusAsset] = useState("");
  const [plusPunkt, setPlusPunkt] = useState("");
  const [plusTyp, setPlusTyp] = useState<"property" | "document">("property");
  const [plusEbene, setPlusEbene] = useState("");
  /** Ein gerade angelegtes Asset: das Raster springt hin, sobald es im Bestand steht. */
  const [sprungziel, setSprungziel] = useState<string | null>(null);
  /** Kurz hervorgehobene Spalte, nach dem Anlegen. */
  const [hervor, setHervor] = useState<string | null>(null);
  /** Eine gezogene Spalte und die Fuge unter dem Zeiger, von 0 (vor der ersten) an. */
  const [zug, setZug] = useState<{ itemId: string; luecke: number } | null>(null);
  /** Der Entwurf einer Zelle, bevor ihre Bearbeitung begann; Escape stellt ihn wieder her. */
  const vorBearbeitung = useRef<{ schluessel: string; wert: string | undefined } | null>(null);
  /**
   * Die aktive Zelle und die Gegenecke der Auswahl, in Zeile und Teilspalte (seit dem
   * 11.12.2026). Ein Klick wählt, bearbeitet wird erst mit Doppelklick, Enter, F2 oder Tippen.
   */
  const [aktiv, setAktiv] = useState<Punkt | null>(null);
  const [ecke, setEcke] = useState<Punkt | null>(null);
  /** Eine kurze Rückmeldung des Rasters, etwa übersprungene Dokumentzellen beim Einfügen. */
  const [meldung, setMeldung] = useState<string | null>(null);
  const ziehtAuswahl = useRef(false);
  /*
   * Rückgängig und Wiederholen über die Entwurfsstände. Gemerkt wird ein Stand, sobald keine
   * Zelle mehr bearbeitet wird: eine Eingabe ist ein Schritt, nicht jeder Tastendruck darin.
   */
  const verlauf = useRef<Verlauf<Entwurfsstand>>({ zurueck: [], vor: [] });
  const letzterStand = useRef<Entwurfsstand>({ entwurf, hEntwurf, dokEntwurf });

  const scroller = useRef<HTMLDivElement | null>(null);
  const kopfzeile = useRef<HTMLDivElement | null>(null);
  const kopfspalte = useRef<HTMLDivElement | null>(null);
  const fokus = useRef<string | null>(null);
  const [sichtfenster, setSichtfenster] = useState({ top: 0, left: 0, h: 600, w: 900 });

  const sprachen = bestand?.sprachen ?? [];
  const nebeneinander = sprache === "alle" && sprachen.length > 1;
  const breite = nebeneinander ? SPALTE_BREIT : SPALTE;
  const bereit = bestand !== null;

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
  }, [bereit]);

  // --- Spalten ---
  const items = bestand?.items;
  const spalten = useMemo(() => (items ?? []).map((i) => i.itemId), [items]);
  const pfadNach = useMemo(
    () => new Map((items ?? []).map((i) => [i.itemId, i.hierarchiePfad])),
    [items],
  );

  // --- Werte, nach Schlüssel ---
  const werte = bestand?.werte;
  const werteNach = useMemo(() => {
    const karte = new Map<string, BestandWert>();
    for (const w of werte ?? []) karte.set(`${w.propertyId}|${w.itemId}|${w.sprache}`, w);
    return karte;
  }, [werte]);
  /*
   * Für welche Assets die Werte da sind. Eine Spalte ohne Werte ist kein leeres Asset,
   * sondern eines, dessen Werte noch unterwegs sind; sie bekommt einen Platzhalter statt
   * leerer Zellen, die einen leeren Bestand behaupten.
   */
  const werteFuer = bestand?.werteFuer;
  const geladen = useMemo(() => new Set(werteFuer ?? []), [werteFuer]);

  // --- Suche ---
  const suchtext = suche.trim().toLowerCase();
  /** Das Asset, zu dem die Suche springt: ein genauer Treffer vor dem ersten teilweisen. */
  const assetTreffer = useMemo(() => {
    if (suchtext === "") return null;
    let erster: string | null = null;
    for (const a of spalten) {
      const klein = a.toLowerCase();
      if (klein === suchtext) return a;
      if (erster === null && klein.includes(suchtext)) erster = a;
    }
    return erster;
  }, [spalten, suchtext]);

  // --- Zeilen ---
  const eigenschaften = bestand?.eigenschaften;
  const passend = useMemo(
    () =>
      (eigenschaften ?? []).filter((e) => {
        if (zeilenart === "prop" && e.typ === "document") return false;
        if (zeilenart === "dok" && e.typ !== "document") return false;
        // `belegt` zählt über alle Assets, nicht nur über die geladenen: sonst hinge das
        // Ergebnis davon ab, wohin gerade gescrollt ist.
        if (nurBelegt && e.belegt === 0) return false;
        return true;
      }),
    [eigenschaften, zeilenart, nurBelegt],
  );
  const gesucht = useMemo(
    () =>
      suchtext === ""
        ? passend
        : passend.filter(
            (e) =>
              e.propertyId.toLowerCase().includes(suchtext) ||
              e.name.toLowerCase().includes(suchtext),
          ),
    [passend, suchtext],
  );
  /*
   * Trifft die Suche nur ein Asset und keinen Datenpunkt, bleiben die Zeilen stehen: gesucht
   * war dann die Spalte, und ein leeres Raster mit hervorgehobener Spalte zeigte nichts.
   */
  const eigenschaftsZeilen = gesucht.length === 0 && assetTreffer !== null ? passend : gesucht;

  const ebenen = bestand?.ebenen;
  const zeilen = useMemo<Zeile[]>(() => {
    const liste: Zeile[] = [];
    if (hierarchieAn) {
      for (const eb of ebenen ?? []) liste.push({ art: "ebene", level: eb.level, name: eb.name });
      liste.push({ art: "plusEbene" });
    }
    for (const e of eigenschaftsZeilen) liste.push({ art: "punkt", e });
    liste.push({ art: "plusPunkt" });
    return liste;
  }, [hierarchieAn, ebenen, eigenschaftsZeilen]);
  const ebenenAnzahl = ebenen?.length ?? 0;

  const vonZeile = Math.max(0, Math.floor(sichtfenster.top / ZEILENHOEHE) - VORLAUF_Z);
  const bisZeile = Math.min(
    zeilen.length,
    Math.ceil((sichtfenster.top + sichtfenster.h) / ZEILENHOEHE) + VORLAUF_Z,
  );
  const vonSpalte = Math.max(0, Math.floor(sichtfenster.left / breite) - VORLAUF_S);
  const bisSpalte = Math.min(
    spalten.length,
    Math.ceil((sichtfenster.left + sichtfenster.w) / breite) + VORLAUF_S,
  );

  /*
   * Die sichtbaren Spalten an den Rahmen melden, der lädt die Werte genau dafür nach. Kurz
   * verzögert: beim schnellen Scrollen zählt, wo man ankommt, nicht jede Spalte unterwegs.
   */
  const sichtVon = Math.max(0, vonSpalte - VORLAUF_WERTE);
  const sichtBis = Math.min(spalten.length, bisSpalte + VORLAUF_WERTE);
  useEffect(() => {
    if (!bereit) return;
    const uhr = window.setTimeout(() => {
      setAssetauswahl(spalten.slice(sichtVon, sichtBis));
    }, 80);
    return () => {
      window.clearTimeout(uhr);
    };
  }, [bereit, spalten, sichtVon, sichtBis, setAssetauswahl]);

  // --- Springen ---
  const springeZuSpalte = useCallback(
    (itemId: string) => {
      const k = spalten.indexOf(itemId);
      const el = scroller.current;
      if (k < 0 || el === null) return;
      const links = k * breite;
      if (links < el.scrollLeft || links + breite > el.scrollLeft + el.clientWidth) {
        el.scrollTo({ left: Math.max(0, links - (el.clientWidth - breite) / 2), behavior: "smooth" });
      }
    },
    [spalten, breite],
  );

  useEffect(() => {
    if (assetTreffer !== null) springeZuSpalte(assetTreffer);
    // Nur beim neuen Treffer springen, nicht nach jedem Nachladen ein zweites Mal.
  }, [assetTreffer]);

  useEffect(() => {
    if (sprungziel === null || !spalten.includes(sprungziel)) return;
    springeZuSpalte(sprungziel);
    setHervor(sprungziel);
    setSprungziel(null);
  }, [sprungziel, spalten, springeZuSpalte]);

  useEffect(() => {
    if (hervor === null) return;
    const uhr = window.setTimeout(() => {
      setHervor(null);
    }, 1800);
    return () => {
      window.clearTimeout(uhr);
    };
  }, [hervor]);

  const hervorgehoben = hervor ?? assetTreffer;

  // --- Bearbeiten ---
  const schluesselVon = (propertyId: string, itemId: string, s: string) =>
    `${propertyId}|${itemId}|${s}`;

  /**
   * Änderungen, die **sofort** hinausgehen statt in den Entwurf.
   *
   * Ebenen, Assets und Datenpunkte anlegen oder entfernen ändert die Achsen des Rasters. Läge
   * das im Entwurf, zeigte das Raster eine Struktur, die es serverseitig noch nicht gibt, und
   * jede weitere Zelländerung stünde an der falschen Stelle.
   *
   * Nachgeladen wird still: was dasteht, bleibt stehen, bis der neue Stand da ist.
   */
  async function sofort(liste: Aenderung[]): Promise<boolean> {
    setFehler(null);
    setSpeichert(true);
    try {
      await senden(liste);
      await neuLaden(true);
      return true;
    } catch (ursache) {
      setFehler(ursache instanceof Error ? ursache.message : t("assets.aenderungGescheitert"));
      return false;
    } finally {
      setSpeichert(false);
    }
  }

  /**
   * Die Spaltenfuge unter dem Zeiger. Gerechnet über die Scrollfläche, deren linke Kante auch
   * die des Kopfes ist; so stimmt sie trotz Virtualisierung für jede Spalte.
   */
  function fugeUnter(clientX: number): number | null {
    const el = scroller.current;
    if (el === null) return null;
    const x = clientX - el.getBoundingClientRect().left + el.scrollLeft;
    return Math.max(0, Math.min(spalten.length, Math.round(x / breite)));
  }

  function ziehenUeber(e: DragEvent) {
    if (zug === null || scroller.current === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    randRollen(scroller.current, e, "x");
    const luecke = fugeUnter(e.clientX);
    if (luecke !== null && luecke !== zug.luecke) setZug({ ...zug, luecke });
  }

  function ablegen(e: DragEvent) {
    if (zug === null) return;
    e.preventDefault();
    // Die Fuge vom letzten `dragover`, das ist die, an der die Linie stand.
    const stelle = stelleAusLuecke(spalten.indexOf(zug.itemId), zug.luecke);
    setZug(null);
    if (stelle !== null) void sofort([{ art: "item-verschieben", itemId: zug.itemId, stelle }]);
  }

  /** Die Linie zeigt nur eine Fuge, an der sich etwas ändern würde. */
  const zugLinie =
    zug !== null && stelleAusLuecke(spalten.indexOf(zug.itemId), zug.luecke) !== null
      ? zug.luecke * breite - 1
      : null;

  /** Der Pfad eines Assets, mit den offenen Änderungen darin. */
  const pfadMitEntwurf = useCallback(
    (itemId: string): string[] => {
      const stufen = ebenenAnzahl;
      const roh = pfadNach.get(itemId) ?? [];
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
    [ebenenAnzahl, pfadNach, hEntwurf],
  );

  // --- Auswahl und Zellen (Raster wie Excel, 11.12.2026) ---

  /** Teilspalten je Asset: eine je Sprache, wenn die Sprachen nebeneinander stehen. */
  const jeAsset = nebeneinander ? sprachen.length : 1;
  const teilspalten = spalten.length * jeAsset;

  /** Steht die Zeile in Teilfeldern je Sprache? Sonst füllt ein Feld die ganze Assetspalte. */
  function geteilt(j: number): boolean {
    const z = zeilen[j];
    return nebeneinander && z?.art === "punkt" && z.e.mlp;
  }

  /** Die Zelle in Zeile `j`, Teilspalte `c`; `null`, wo keine ist (Plus-Zeilen, MLP ohne Sprache). */
  function zelleBei(j: number, c: number): Zellort | null {
    const z = zeilen[j];
    const a = spalten[Math.floor(c / jeAsset)];
    if (z === undefined || a === undefined) return null;
    if (z.art === "ebene") return { schluessel: `${a}|${String(z.level - 1)}`, art: "hier", itemId: a };
    if (z.art !== "punkt") return null;
    let s = "";
    if (z.e.mlp) {
      if (sprachen.length === 0) return null;
      s = nebeneinander
        ? (sprachen[c % jeAsset] ?? "")
        : sprache === "alle"
          ? (sprachen[0] ?? "")
          : sprache;
    }
    return {
      schluessel: schluesselVon(z.e.propertyId, a, s),
      art: z.e.typ === "document" ? "dok" : "wert",
      itemId: a,
    };
  }

  /** Zeilen, in denen eine Zelle gewählt werden kann. */
  function waehlbar(j: number): boolean {
    const z = zeilen[j];
    if (z === undefined) return false;
    if (z.art === "ebene") return true;
    return z.art === "punkt" && !(z.e.mlp && sprachen.length === 0);
  }

  /** Was gespeichert ist, ohne Entwurf und ohne Rückfall auf eine andere Sprache. */
  function gespeichert(o: Zellort): string {
    if (o.art === "hier") return pfadNach.get(o.itemId)?.[Number(o.schluessel.split("|")[1])] ?? "";
    return werteNach.get(o.schluessel)?.wert ?? "";
  }

  /** Was die Zelle zeigt, mit Entwurf: das, was Kopieren mitnimmt. */
  function zellText(o: Zellort): string {
    if (o.art === "hier") return hEntwurf[o.schluessel] ?? gespeichert(o);
    if (o.art === "dok") {
      const d = dokEntwurf[o.schluessel];
      if (d === undefined) return werteNach.get(o.schluessel)?.dateiName ?? "";
      return d === null ? "" : (dateien.find((x) => x.id === d)?.name ?? "");
    }
    return entwurf[o.schluessel] ?? gespeichert(o);
  }

  /**
   * Mehrere Zellen auf einmal setzen: Einfügen, Leeren, Ausfüllen. Ein Wert, der dem
   * gespeicherten gleicht, ist keine Änderung und fällt aus dem Entwurf. Dokumentzellen nehmen
   * keinen Text an; geleert wird dort die Zuordnung.
   */
  function schreibe(liste: { o: Zellort; wert: string }[]) {
    if (liste.length === 0) return;
    const neuW = { ...entwurf };
    const neuH = { ...hEntwurf };
    const neuD = { ...dokEntwurf };
    for (const { o, wert } of liste) {
      if (o.art === "dok") {
        if (wert !== "") continue;
        const hat = werteNach.get(o.schluessel)?.dateiId;
        if (hat === undefined || hat === null) delete neuD[o.schluessel];
        else neuD[o.schluessel] = null;
        continue;
      }
      const ziel = o.art === "hier" ? neuH : neuW;
      if (wert === gespeichert(o)) delete ziel[o.schluessel];
      else ziel[o.schluessel] = wert;
    }
    setEntwurf(neuW);
    setHEntwurf(neuH);
    setDokEntwurf(neuD);
  }

  /** Scrollt so wenig wie möglich, damit die Zelle ganz zu sehen ist. */
  function sichtbarMachen(j: number, c: number) {
    const el = scroller.current;
    if (el === null) return;
    const oben = j * ZEILENHOEHE;
    if (oben < el.scrollTop) el.scrollTop = oben;
    else if (oben + ZEILENHOEHE > el.scrollTop + el.clientHeight) {
      el.scrollTop = oben + ZEILENHOEHE - el.clientHeight;
    }
    const links = Math.floor(c / jeAsset) * breite;
    if (links < el.scrollLeft) el.scrollLeft = links;
    else if (links + breite > el.scrollLeft + el.clientWidth) {
      el.scrollLeft = links + breite - el.clientWidth;
    }
  }

  /** Eine Zelle wählen; mit `erweitern` wandert nur die Gegenecke der Auswahl. */
  function waehle(p: Punkt, erweitern = false) {
    setMeldung(null);
    if (erweitern && aktiv !== null) setEcke(p);
    else {
      setAktiv(p);
      setEcke(p);
    }
    sichtbarMachen(p.z, p.s);
  }

  /** Springt zur Zelle eines Hinweises; ist die Zeile weggefiltert, sagt das Raster es. */
  function springeZuHinweis(h: Hinweis) {
    const z = zeilen.findIndex(
      (r) => r.art === "punkt" && (h.propertyId === null || r.e.propertyId === h.propertyId),
    );
    const k = spalten.indexOf(h.itemId);
    if (z < 0 || k < 0) {
      setMeldung(t("hinweise.nichtSichtbar"));
      return;
    }
    waehle({ z, s: k * jeAsset });
    springeZuSpalte(h.itemId);
  }

  /**
   * Ein Schritt wie mit den Pfeiltasten. Senkrecht werden Plus-Zeilen übersprungen; waagerecht
   * springt eine ungeteilte Zeile um ein ganzes Asset und behält die Sprache.
   */
  function schritt(von: Punkt, richtung: Richtung): Punkt {
    if (richtung === "oben" || richtung === "unten") {
      return { z: naechsteZeile(von.z, richtung === "unten" ? 1 : -1, zeilen.length, waehlbar), s: von.s };
    }
    const d = richtung === "rechts" ? 1 : -1;
    if (geteilt(von.z)) return { z: von.z, s: Math.max(0, Math.min(teilspalten - 1, von.s + d)) };
    const k = Math.floor(von.s / jeAsset) + d;
    if (k < 0 || k >= spalten.length) return von;
    return { z: von.z, s: k * jeAsset + (von.s % jeAsset) };
  }

  function oeffneDokwahl(o: Zellort) {
    const el = scroller.current?.querySelector<HTMLElement>(`[data-zelle="${CSS.escape(o.schluessel)}"]`);
    if (el === null || el === undefined) return;
    setDokSuche("");
    setDokWahl({
      schluessel: o.schluessel,
      anker: ankerVon(el, 360, 340),
      name: o.schluessel.split("|")[0] ?? "",
    });
  }

  /**
   * Die Bearbeitung einer Zelle beginnen. Mit `ersatz` ersetzt das getippte Zeichen den Inhalt,
   * wie in einer Tabellenkalkulation; ohne bleibt er stehen (Doppelklick, Enter, F2).
   */
  function beginne(o: Zellort, ersatz?: string) {
    if (o.art === "dok") {
      oeffneDokwahl(o);
      return;
    }
    const hier = o.art === "hier";
    vorBearbeitung.current = {
      schluessel: o.schluessel,
      wert: hier ? hEntwurf[o.schluessel] : entwurf[o.schluessel],
    };
    if (ersatz !== undefined) {
      (hier ? setHEntwurf : setEntwurf)((v) => ({ ...v, [o.schluessel]: ersatz }));
    }
    setBearbeitung(o.schluessel);
  }

  /** Ein Entwurf, der wieder dem gespeicherten Wert gleicht, ist keine Änderung mehr. */
  function bereinige(schluessel: string) {
    if (istHierarchieSchluessel(schluessel)) {
      const [a = "", stufe = "0"] = schluessel.split("|");
      const gespeichert = pfadNach.get(a)?.[Number(stufe)] ?? "";
      setHEntwurf((v) => (v[schluessel] === gespeichert ? ohne(v, schluessel) : v));
    } else {
      const gespeichert = werteNach.get(schluessel)?.wert ?? "";
      setEntwurf((v) => (v[schluessel] === gespeichert ? ohne(v, schluessel) : v));
    }
  }

  /**
   * Das Ende einer Bearbeitung. Enter und Tab übernehmen und rücken die **Auswahl** weiter,
   * ohne gleich die nächste Zelle zu öffnen; Escape nimmt die Eingabe zurück. Bei diesen
   * dreien geht der Fokus ans Raster zurück, damit die Pfeiltasten weiter wirken. Verlässt der
   * Fokus das Feld anders, bleibt er, wo er hinwollte.
   */
  function beendeBei(schluessel: string, wie: Ende) {
    if (wie === "abbruch") {
      const vor = vorBearbeitung.current;
      if (vor?.schluessel === schluessel) {
        const setzer = istHierarchieSchluessel(schluessel) ? setHEntwurf : setEntwurf;
        setzer((v) =>
          vor.wert === undefined ? ohne(v, schluessel) : { ...v, [schluessel]: vor.wert },
        );
      }
      setBearbeitung((b) => (b === schluessel ? null : b));
      scroller.current?.focus({ preventScroll: true });
      return;
    }
    bereinige(schluessel);
    // Nur die eigene Bearbeitung beenden: das Blur der alten Zelle kann nach einer neuen kommen.
    setBearbeitung((b) => (b === schluessel ? null : b));
    if (wie === "fertig") return;
    scroller.current?.focus({ preventScroll: true });
    if (aktiv !== null) waehle(schritt(aktiv, wie));
  }

  const auswahl: Bereich | null = aktiv === null ? null : bereichVon(aktiv, ecke ?? aktiv);

  /** Die wählbaren Zeilen eines Bereichs. */
  function zeilenIm(b: Bereich): number[] {
    return zeilenAb(b.z0, b.z1 - b.z0 + 1, b.z1 + 1, waehlbar);
  }

  /** Jede Zelle des Bereichs genau einmal, auch wo eine ungeteilte Zeile mehrere Teilspalten deckt. */
  function zellenIm(b: Bereich): Zellort[] {
    const liste: Zellort[] = [];
    const gesehen = new Set<string>();
    for (const z of zeilenIm(b)) {
      for (let s = b.s0; s <= b.s1; s += 1) {
        const o = zelleBei(z, s);
        if (o === null || gesehen.has(o.schluessel)) continue;
        gesehen.add(o.schluessel);
        liste.push(o);
      }
    }
    return liste;
  }

  function leeren() {
    if (auswahl !== null) schreibe(zellenIm(auswahl).map((o) => ({ o, wert: "" })));
  }

  /** Die Auswahl als Text für die Zwischenablage, Tabulator und Zeilenumbruch wie in Excel. */
  function alsText(): string | null {
    if (auswahl === null) return null;
    const b = auswahl;
    return tsvSchreiben(
      zeilenIm(b).map((z) => {
        const zeile: string[] = [];
        for (let s = b.s0; s <= b.s1; s += 1) {
          // Eine ungeteilte Zeile trägt ihren Wert nur einmal je Asset, nicht in jeder Sprache.
          const einmal = geteilt(z) || s % jeAsset === 0 || s === b.s0;
          const o = zelleBei(z, s);
          zeile.push(o === null || !einmal ? "" : zellText(o));
        }
        return zeile;
      }),
    );
  }

  /**
   * Einfügen ab der oberen linken Ecke der Auswahl, am Rand abgeschnitten. Ein einzelner Wert
   * füllt eine größere Auswahl ganz. Assets und Datenpunkte entstehen dabei nicht, und
   * Dokumentzellen werden übersprungen: eine Datei wählt man, man tippt sie nicht.
   */
  function einfuegen(text: string) {
    if (auswahl === null) return;
    const b = auswahl;
    const block = tsvLesen(text);
    if (block.length === 0) return;
    const liste: { o: Zellort; wert: string }[] = [];
    const gesehen = new Set<string>();
    let dokZellen = 0;
    const setze = (z: number, s: number, wert: string) => {
      const o = zelleBei(z, s);
      if (o === null || gesehen.has(o.schluessel)) return;
      gesehen.add(o.schluessel);
      if (o.art === "dok") dokZellen += 1;
      else liste.push({ o, wert });
    };
    const einzeln = block.length === 1 && block[0]?.length === 1;
    if (einzeln && (b.z0 !== b.z1 || b.s0 !== b.s1)) {
      const wert = block[0]?.[0] ?? "";
      for (const z of zeilenIm(b)) for (let s = b.s0; s <= b.s1; s += 1) setze(z, s, wert);
    } else {
      const ziele = zeilenAb(b.z0, block.length, zeilen.length, waehlbar);
      let sMax = b.s0;
      ziele.forEach((z, i) => {
        (block[i] ?? []).forEach((wert, n) => {
          const s = b.s0 + n;
          if (s >= teilspalten) return;
          setze(z, s, wert);
          sMax = Math.max(sMax, s);
        });
      });
      setAktiv({ z: b.z0, s: b.s0 });
      setEcke({ z: ziele.at(-1) ?? b.z0, s: sMax });
    }
    schreibe(liste);
    setMeldung(dokZellen > 0 ? t("assets.rasterUebersprungen", { count: dokZellen }) : null);
  }

  /** Strg+D und Strg+R: die erste Zeile oder Spalte der Auswahl in den Rest. */
  function ausfuellen(richtung: "unten" | "rechts") {
    if (auswahl === null) return;
    const davor = (p: Punkt): Punkt | null => {
      if (richtung === "unten") {
        const z = naechsteZeile(p.z, -1, zeilen.length, waehlbar);
        return z === p.z ? null : { z, s: p.s };
      }
      const n = schritt(p, "links");
      return n.s === p.s ? null : n;
    };
    const liste: { o: Zellort; wert: string }[] = [];
    const gesehen = new Set<string>();
    let dokZellen = 0;
    for (const { von, nach } of fuellPaare(auswahl, richtung, zeilenIm(auswahl), davor)) {
      const quelle = zelleBei(von.z, von.s);
      const ziel = zelleBei(nach.z, nach.s);
      if (quelle === null || ziel === null || ziel.schluessel === quelle.schluessel) continue;
      if (gesehen.has(ziel.schluessel)) continue;
      gesehen.add(ziel.schluessel);
      if (ziel.art === "dok" || quelle.art === "dok") dokZellen += 1;
      else liste.push({ o: ziel, wert: zellText(quelle) });
    }
    schreibe(liste);
    setMeldung(dokZellen > 0 ? t("assets.rasterUebersprungen", { count: dokZellen }) : null);
  }

  function stelle(stand: Entwurfsstand) {
    letzterStand.current = stand;
    setEntwurf(stand.entwurf);
    setHEntwurf(stand.hEntwurf);
    setDokEntwurf(stand.dokEntwurf);
  }

  function rueckgaengig() {
    const r = zurueck(verlauf.current, letzterStand.current);
    if (r === null) return;
    verlauf.current = r.verlauf;
    stelle(r.stand);
  }

  function wiederholen() {
    const r = wiederhole(verlauf.current, letzterStand.current);
    if (r === null) return;
    verlauf.current = r.verlauf;
    stelle(r.stand);
  }

  // Einen Stand merken, sobald keine Zelle mehr in Bearbeitung ist und sich etwas geändert hat.
  useEffect(() => {
    if (bearbeitung !== null) return;
    const vor = letzterStand.current;
    const jetzt = { entwurf, hEntwurf, dokEntwurf };
    if (
      !gleicheEintraege(vor.entwurf, entwurf) ||
      !gleicheEintraege(vor.hEntwurf, hEntwurf) ||
      !gleicheEintraege(vor.dokEntwurf, dokEntwurf)
    ) {
      verlauf.current = merke(verlauf.current, vor);
    }
    letzterStand.current = jetzt;
  }, [entwurf, hEntwurf, dokEntwurf, bearbeitung]);

  // Andere Zeilen, andere Spalten: eine Auswahl von vorher zeigte auf etwas anderes.
  useEffect(() => {
    setAktiv(null);
    setEcke(null);
  }, [zeilenart, nurBelegt, hierarchieAn, suchtext, sprache]);

  /*
   * Kopieren, Ausschneiden und Einfügen über die Ereignisse des Browsers und nicht über
   * `navigator.clipboard`: Lesen verlangte dort eine Erlaubnis, und Excel schreibt genau
   * diese Ereignisse. Sie gelten nur, solange das Raster selbst den Fokus hat; in einem
   * Eingabefeld bleibt alles, wie der Browser es macht.
   */
  const ablage = useRef({ alsText, einfuegen, leeren });
  useLayoutEffect(() => {
    ablage.current = { alsText, einfuegen, leeren };
  });
  useEffect(() => {
    const imRaster = () => scroller.current !== null && document.activeElement === scroller.current;
    const kopieren = (e: ClipboardEvent, ausschneiden: boolean) => {
      if (!imRaster()) return;
      const text = ablage.current.alsText();
      if (text === null || e.clipboardData === null) return;
      e.clipboardData.setData("text/plain", text);
      e.preventDefault();
      if (ausschneiden) ablage.current.leeren();
    };
    const beiKopieren = (e: ClipboardEvent) => {
      kopieren(e, false);
    };
    const beiAusschneiden = (e: ClipboardEvent) => {
      kopieren(e, true);
    };
    const beiEinfuegen = (e: ClipboardEvent) => {
      if (!imRaster()) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (text === "") return;
      e.preventDefault();
      ablage.current.einfuegen(text);
    };
    const losgelassen = () => {
      ziehtAuswahl.current = false;
    };
    document.addEventListener("copy", beiKopieren);
    document.addEventListener("cut", beiAusschneiden);
    document.addEventListener("paste", beiEinfuegen);
    window.addEventListener("mouseup", losgelassen);
    return () => {
      document.removeEventListener("copy", beiKopieren);
      document.removeEventListener("cut", beiAusschneiden);
      document.removeEventListener("paste", beiEinfuegen);
      window.removeEventListener("mouseup", losgelassen);
    };
  }, []);

  /** Die Tastatur des Rasters, solange es selbst den Fokus hat und keine Zelle bearbeitet wird. */
  function tasten(e: KeyboardEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget) return;
    // AltGr meldet sich unter Windows als Strg+Alt; damit getippte Zeichen sind Text.
    const altGr = e.ctrlKey && e.altKey;
    const strg = (e.ctrlKey || e.metaKey) && !altGr;
    const richtung: Richtung | null =
      e.key === "ArrowDown"
        ? "unten"
        : e.key === "ArrowUp"
          ? "oben"
          : e.key === "ArrowRight"
            ? "rechts"
            : e.key === "ArrowLeft"
              ? "links"
              : null;

    if (aktiv === null) {
      if (richtung === null) return;
      e.preventDefault();
      const z = naechsteZeile(vonZeile - 1, 1, zeilen.length, waehlbar);
      if (waehlbar(z)) waehle({ z, s: vonSpalte * jeAsset });
      return;
    }

    if (richtung !== null) {
      e.preventDefault();
      let p = e.shiftKey ? (ecke ?? aktiv) : aktiv;
      if (strg) {
        // Bis an den Rand, wie Strg+Pfeil in Excel.
        for (let n = schritt(p, richtung); n.z !== p.z || n.s !== p.s; n = schritt(p, richtung)) p = n;
      } else p = schritt(p, richtung);
      waehle(p, e.shiftKey);
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      waehle(schritt(aktiv, e.shiftKey ? "links" : "rechts"));
      return;
    }
    if (e.key === "Escape") {
      setEcke(aktiv);
      setMeldung(null);
      return;
    }
    const o = zelleBei(aktiv.z, aktiv.s);
    if (e.key === "Enter" || e.key === "F2") {
      e.preventDefault();
      if (o !== null) beginne(o);
      return;
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      leeren();
      return;
    }
    if (strg) {
      const taste = e.key.toLowerCase();
      const tun =
        taste === "z" && !e.shiftKey
          ? rueckgaengig
          : taste === "y" || (taste === "z" && e.shiftKey)
            ? wiederholen
            : taste === "d"
              ? () => {
                  ausfuellen("unten");
                }
              : taste === "r"
                ? () => {
                    ausfuellen("rechts");
                  }
                : taste === "a"
                  ? () => {
                      const oben = naechsteZeile(-1, 1, zeilen.length, waehlbar);
                      const unten = naechsteZeile(zeilen.length, -1, zeilen.length, waehlbar);
                      setAktiv({ z: oben, s: 0 });
                      setEcke({ z: unten, s: teilspalten - 1 });
                    }
                  : null;
      if (tun !== null) {
        e.preventDefault();
        tun();
      }
      return;
    }
    if (e.key.length === 1 && (!e.altKey || altGr) && o !== null && o.art !== "dok") {
      e.preventDefault();
      beginne(o, e.key);
    }
  }

  /** Linke Kante einer Teilspalte in der Scrollfläche. */
  const xVon = (c: number) => Math.floor(c / jeAsset) * breite + (c % jeAsset) * (breite / jeAsset);
  const aktivK = aktiv === null ? -1 : Math.floor(aktiv.s / jeAsset);

  const offeneAenderungen =
    Object.keys(entwurf).length +
    Object.keys(dokEntwurf).length +
    Object.keys(assetEntwurf).filter((k) => assetEntwurf[k] !== k).length +
    Object.keys(ebeneEntwurf).length +
    new Set(Object.keys(hEntwurf).map((k) => k.split("|")[0])).size;

  // Dem Wächter im Rahmen melden, damit ein Bereichswechsel nicht still verwirft.
  useMeldeOffen(offeneAenderungen);

  function verwerfen() {
    // Verworfen oder gespeichert: beides ist kein Schritt, den man zurücknehmen könnte.
    const leer: Entwurfsstand = { entwurf: {}, hEntwurf: {}, dokEntwurf: {} };
    verlauf.current = { zurueck: [], vor: [] };
    letzterStand.current = leer;
    setEntwurf(leer.entwurf);
    setHEntwurf(leer.hEntwurf);
    setEbeneEntwurf({});
    setDokEntwurf(leer.dokEntwurf);
    setAssetEntwurf({});
    setBearbeitung(null);
    setFehler(null);
  }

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
      /*
       * Erst nachladen, dann die Entwürfe leeren. Andersherum stünde für einen Augenblick
       * der alte Wert in der Zelle, bis der neue Stand da ist, und das sieht aus, als hätte
       * das Speichern nicht gegriffen.
       */
      await neuLaden(true);
      verwerfen();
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

  // --- Plus-Spalte und Plus-Zeilen ---
  const plusAssetText = plusAsset.trim();
  const plusAssetFehler =
    plusAssetText === ""
      ? null
      : verboteneZeichen(plusAssetText).length > 0
        ? t("assets.itemIdVerboten", { zeichen: verboteneZeichen(plusAssetText).join(" ") })
        : spalten.includes(plusAssetText)
          ? t("assets.itemIdBelegt")
          : null;
  const plusPunktText = plusPunkt.trim();
  const plusPunktFehler =
    plusPunktText === ""
      ? null
      : verboteneZeichen(plusPunktText).length > 0
        ? t("assets.itemIdVerboten", { zeichen: verboteneZeichen(plusPunktText).join(" ") })
        : (eigenschaften ?? []).some((e) => e.propertyId === plusPunktText)
          ? t("assets.propertyIdBelegt")
          : null;

  async function assetAnlegen(kennung: string) {
    if (await sofort([{ art: "item-neu", itemId: kennung }])) {
      setPlusAsset("");
      setSprungziel(kennung);
    }
  }

  async function punktAnlegen() {
    if (plusPunktText === "" || plusPunktFehler !== null || speichert) return;
    const ok = await sofort([{ art: "eigenschaft-neu", propertyId: plusPunktText, typ: plusTyp }]);
    if (ok) {
      setPlusPunkt("");
      const el = scroller.current;
      if (el !== null) el.scrollTop = el.scrollHeight;
    }
  }

  async function ebeneAnlegen() {
    const name = plusEbene.trim();
    if (name === "" || speichert) return;
    if (await sofort([{ art: "ebene-neu", level: ebenenAnzahl + 1, name }])) setPlusEbene("");
  }

  if (bestand === null) {
    /*
     * **Auch ohne `laedt`.** Ein Bestand, der noch nicht da ist, ist kein leerer Bestand;
     * beides gleich zu behandeln zeigt dem Nutzer einen Leerzustand über Daten, die eine
     * Sekunde später dastehen.
     */
    return <Ladeanzeige text={t("assets.laedt")} />;
  }

  const leer = bestand.eigenschaften.length === 0 && bestand.items.length === 0;
  const inhaltBreite = spalten.length * breite + PLUSSPALTE;
  const hinweis =
    plusAssetFehler ??
    plusPunktFehler ??
    (suchtext === ""
      ? null
      : gesucht.length === 0 && assetTreffer !== null
        ? t("assets.assetGefunden", { id: assetTreffer })
        : gesucht.length === 0
          ? t("assets.keineTreffer")
          : t("assets.treffer", { count: gesucht.length }));
  const hinweisIstFehler = plusAssetFehler !== null || plusPunktFehler !== null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, minHeight: 0, flex: 1 }}>
      <Bereichskopf
        titel={t("assets.titel")}
        untertitel={t("assets.ueberblick", {
          assets: bestand.items.length.toLocaleString(),
          punkte: bestand.eigenschaften.length.toLocaleString(),
        })}
        rechts={<Hinweise konnektorId={konnektor.id} stand={bestand} springen={springeZuHinweis} />}
      />

      {leer ? (
        <Glaskarte style={{ flex: 1 }}>
          <Leerzustand
            titel={t("assets.leerTitel")}
            text={t("assets.leerText")}
            aktion={
              <span style={{ display: "flex", gap: 8 }}>
                <Knopf art="haupt" onClick={excel.waehlen}>
                  {t("assets.excelImport")}
                </Knopf>
                <Knopf
                  onClick={() => {
                    setNeuesAsset("");
                  }}
                >
                  {t("assets.assetAnlegen")}
                </Knopf>
                {/* Das Dateifeld des Excel-Wegs; sichtbar sind nur die beiden Knöpfe. */}
                <span hidden>{excel.knoepfe}</span>
              </span>
            }
          />
        </Glaskarte>
      ) : (
        <>
          <Werkzeugleiste>
            <Suchfeld
              wert={suche}
              setzen={setSuche}
              platzhalter={t("assets.suchen")}
              breite={{ flex: "1 1 260px", maxWidth: 400 }}
            />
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
            <Kippschalter an={nurBelegt} setzen={setNurBelegt} text={t("assets.nurBelegte")} />
            <Kippschalter an={hierarchieAn} setzen={setHierarchieAn} text={t("assets.hierarchie")} />
            <span
              role={hinweisIstFehler ? "alert" : "status"}
              style={{
                marginLeft: "auto",
                fontSize: "var(--t-ui)",
                color: hinweisIstFehler ? "var(--c-fehler-text)" : "var(--c-schrift-still)",
              }}
            >
              {meldung ?? hinweis}
            </span>
            <Hinweiszeichen text={t("assets.rasterTasten")} breite={340} />
          </Werkzeugleiste>

          {fehler !== null && (
            <span role="alert" style={{ color: "var(--c-fehler-text)", fontSize: "var(--t-ui)" }}>
              {fehler} {offeneAenderungen > 0 ? t("assets.fehlerNachsatz") : ""}
            </span>
          )}

          <Glaskarte
            style={{ flex: 1, minHeight: 0, position: "relative", overflow: "hidden" }}
            onDragOver={ziehenUeber}
            onDrop={ablegen}
          >
            {/* Ecke */}
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: KOPFSPALTE,
                height: KOPFZEILE,
                zIndex: 4,
                background: "#fff",
                borderRight: "1px solid var(--glas-rand)",
                borderBottom: "1px solid var(--c-rand-feld)",
                display: "flex",
                alignItems: "flex-end",
                padding: "0 14px 10px",
                boxSizing: "border-box",
              }}
            >
              <span className="mikro">{t("assets.datenpunkt")}</span>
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
                background: "#fff",
                borderBottom: "1px solid var(--c-rand-feld)",
              }}
            >
              <div ref={kopfzeile} style={{ position: "absolute", top: 0, left: 0, height: "100%" }}>
                {zugLinie !== null && (
                  <div
                    className="einfuegelinie"
                    data-einfuegelinie
                    style={{ left: zugLinie, top: 0, width: 2, height: KOPFZEILE }}
                  />
                )}
                {spalten.slice(vonSpalte, bisSpalte).map((a, i) => {
                  const pfad = pfadNach.get(a) ?? [];
                  const k = vonSpalte + i;
                  return (
                    <div
                      key={a}
                      className="kopfzelle"
                      data-asset={a}
                      style={{
                        position: "absolute",
                        top: 0,
                        left: k * breite,
                        width: breite,
                        height: KOPFZEILE,
                        opacity: zug?.itemId === a ? 0.45 : 1,
                        padding: "8px 12px 0",
                        borderRight: "1px solid var(--glas-rand)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 3,
                        overflow: "hidden",
                        boxSizing: "border-box",
                        background:
                          hervorgehoben === a
                            ? "var(--c-akzent-flaeche)"
                            : aktivK === k
                              ? "var(--c-auswahl-flaeche)"
                              : "#fff",
                        transition: "background var(--dauer) var(--kurve)",
                      }}
                    >
                      {/*
                        **Umbenennen ist der gefährlichste Handgriff des Bildschirms**, deshalb
                        geht er in den Entwurf und nicht sofort hinaus: die DTI findet das Asset
                        danach unter der alten Kennung nicht mehr.
                      */}
                      <div style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0 }}>
                        <Griff
                          titel={t("assets.spalteZiehen")}
                          bild={(g) => g.closest(".kopfzelle")}
                          beimStart={() => {
                            setZug({ itemId: a, luecke: k });
                          }}
                          beimEnde={() => {
                            setZug(null);
                          }}
                        />
                        <AssetName
                          id={assetEntwurf[a] ?? a}
                          geaendert={assetEntwurf[a] !== undefined && assetEntwurf[a] !== a}
                          setzen={(w) => {
                            setAssetEntwurf((v) => ({ ...v, [a]: w }));
                          }}
                        />
                        <Menue
                          titel={t("assets.assetMenue", { id: a })}
                          punkte={[
                            {
                              text: t("verschieben.nachLinks"),
                              aus: k === 0 || speichert,
                              tun: () => {
                                void sofort([{ art: "item-verschieben", itemId: a, stelle: k - 1 }]);
                              },
                            },
                            {
                              text: t("verschieben.nachRechts"),
                              aus: k === spalten.length - 1 || speichert,
                              tun: () => {
                                void sofort([{ art: "item-verschieben", itemId: a, stelle: k + 1 }]);
                              },
                            },
                            {
                              text: t("assets.assetEntfernen"),
                              gefahr: true,
                              tun: (el) => {
                                setFrage({
                                  anker: ankerVon(el, 340, 220),
                                  titel: t("assets.assetEntfernenTitel", { id: a }),
                                  text: t("assets.assetEntfernenText"),
                                  ja: () => {
                                    void sofort([{ art: "item-weg", itemId: a }]);
                                  },
                                });
                              },
                            },
                          ]}
                        />
                      </div>
                      {nebeneinander ? (
                        <div style={{ display: "flex", margin: "auto -12px 0", height: 17 }}>
                          {sprachen.map((s, n) => (
                            <span
                              key={s}
                              className="mikro"
                              style={{
                                flex: 1,
                                padding: "0 12px",
                                borderLeft: n === 0 ? "0" : "1px solid var(--glas-rand)",
                              }}
                            >
                              {s.toUpperCase()}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span
                          title={pfad.join(" / ")}
                          style={{
                            fontSize: 11.5,
                            color: "var(--c-schrift-stiller)",
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {pfad.at(-1) ?? ""}
                        </span>
                      )}
                    </div>
                  );
                })}

                {/*
                  Die Plus-Spalte. Hier entsteht ein Asset: Item ID tippen, Enter. Bis zum
                  11.12.2026 ging das über einen Dialog, erreichbar über einen Knopf oder eine
                  bis zum Überfahren unsichtbare Marke in der Spaltenfuge.
                */}
                <div
                  style={{
                    position: "absolute",
                    top: 0,
                    left: spalten.length * breite,
                    width: PLUSSPALTE,
                    height: KOPFZEILE,
                    padding: "10px 10px 0",
                    boxSizing: "border-box",
                  }}
                >
                  <input
                    className="plus-feld font-mono"
                    value={plusAsset}
                    aria-invalid={plusAssetFehler !== null}
                    aria-label={t("assets.plusAssetHinweis")}
                    title={plusAssetFehler ?? t("assets.plusAssetHinweis")}
                    placeholder={t("assets.plusAsset")}
                    disabled={speichert}
                    onChange={(e) => {
                      setPlusAsset(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setPlusAsset("");
                      if (e.key === "Enter" && plusAssetText !== "" && plusAssetFehler === null) {
                        void assetAnlegen(plusAssetText);
                      }
                    }}
                  />
                </div>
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
                background: "#fff",
                borderRight: "1px solid var(--glas-rand)",
                boxShadow: "8px 0 16px -14px rgb(27 29 38 / 0.18)",
              }}
            >
              <div ref={kopfspalte} style={{ position: "absolute", top: 0, left: 0, right: 0 }}>
                {Array.from({ length: bisZeile - vonZeile }, (_, n) => {
                  const j = vonZeile + n;
                  const z = zeilen[j];
                  if (z === undefined) return null;
                  return (
                    <div
                      key={j}
                      className="kopfzelle"
                      style={{
                        position: "absolute",
                        left: 0,
                        right: 0,
                        top: j * ZEILENHOEHE,
                        height: ZEILENHOEHE,
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "0 10px 0 14px",
                        boxSizing: "border-box",
                        borderBottom:
                          z.art === "plusEbene"
                            ? "1px solid var(--c-rand-feld)"
                            : "1px solid var(--glas-rand)",
                        background:
                          aktiv?.z === j
                            ? "var(--c-auswahl-flaeche)"
                            : z.art === "ebene" || z.art === "plusEbene"
                              ? "var(--c-mulde)"
                              : "#fff",
                      }}
                    >
                      <Zeilenkopf
                        zeile={z}
                        sprachen={sprachen}
                        ebeneEntwurf={ebeneEntwurf}
                        setEbeneEntwurf={setEbeneEntwurf}
                        ebenenAnzahl={ebenenAnzahl}
                        fragen={setFrage}
                        sofort={(liste) => void sofort(liste)}
                        plusEbene={plusEbene}
                        setPlusEbene={setPlusEbene}
                        ebeneAnlegen={() => void ebeneAnlegen()}
                        plusPunkt={plusPunkt}
                        setPlusPunkt={setPlusPunkt}
                        plusPunktFehler={plusPunktFehler}
                        plusTyp={plusTyp}
                        setPlusTyp={setPlusTyp}
                        punktAnlegen={() => void punktAnlegen()}
                        gesperrt={speichert}
                      />
                    </div>
                  );
                })}

                {/*
                  Einfügemarken an den Zeilenfugen der Hierarchie, unsichtbar bis zum Überfahren.
                  Ans Ende geht es über die Plus-Zeile; die Marken sind für den Fall dazwischen.
                */}
                {hierarchieAn &&
                  (ebenen ?? []).slice(0, -1).map((ebene, n) => (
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
              onKeyDown={tasten}
              tabIndex={0}
              aria-label={t("assets.raster")}
              data-raster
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
                  width: inhaltBreite,
                  // Luft unter der letzten Zeile, solange die Speicherleiste darüber schwebt.
                  height: zeilen.length * ZEILENHOEHE + (offeneAenderungen > 0 ? 72 : 0),
                }}
              >
                {Array.from({ length: bisZeile - vonZeile }, (_, n) => {
                  const j = vonZeile + n;
                  const z = zeilen[j];
                  if (z === undefined) return null;
                  const muldig = z.art === "ebene" || z.art === "plusEbene";
                  return (
                    <div
                      key={j}
                      style={{
                        position: "absolute",
                        left: 0,
                        top: j * ZEILENHOEHE,
                        height: ZEILENHOEHE,
                        width: inhaltBreite,
                        borderBottom:
                          z.art === "plusEbene"
                            ? "1px solid var(--c-rand-feld)"
                            : "1px solid var(--glas-rand)",
                        background: muldig ? "var(--c-mulde)" : "transparent",
                        boxSizing: "border-box",
                      }}
                    >
                      {(z.art === "ebene" || z.art === "punkt") &&
                        spalten.slice(vonSpalte, bisSpalte).map((a, i) => {
                          const k = vonSpalte + i;
                          const links = k * breite;
                          if (z.art === "ebene") {
                            /*
                             * Die Stelle im Pfad kommt aus `level - 1`, nicht aus der
                             * Zeilennummer: die stimmen heute überein, aber ein Filter über den
                             * Zeilen würde das stillschweigend zerreißen.
                             */
                            const stufe = z.level - 1;
                            const hSchluessel = `${a}|${String(stufe)}`;
                            const ort: Zellort = { schluessel: hSchluessel, art: "hier", itemId: a };
                            const punkt = { z: j, s: k * jeAsset };
                            return (
                              <Zelle key={a} links={links} breite={breite}>
                                <Teilfeld
                                  erster
                                  schluessel={hSchluessel}
                                  wert={undefined}
                                  grundwert={pfadNach.get(a)?.[stufe] ?? ""}
                                  rueckfallWert={() => ""}
                                  sprache=""
                                  istDokument={false}
                                  entwurf={hEntwurf[hSchluessel]}
                                  inBearbeitung={bearbeitung === hSchluessel}
                                  aktiv={aktiv?.z === j && aktivK === k}
                                  waehlen={(erweitern) => {
                                    ziehtAuswahl.current = true;
                                    waehle(punkt, erweitern);
                                  }}
                                  ziehen={() => {
                                    if (ziehtAuswahl.current) waehle(punkt, true);
                                  }}
                                  oeffnen={() => {
                                    beginne(ort);
                                  }}
                                  beende={(wie) => {
                                    beendeBei(hSchluessel, wie);
                                  }}
                                  setzen={(w) => {
                                    setHEntwurf((v) => ({ ...v, [hSchluessel]: w }));
                                  }}
                                  fokusWaechter={fokus}
                                />
                              </Zelle>
                            );
                          }
                          const e = z.e;
                          if (!geladen.has(a)) {
                            return (
                              <Zelle key={a} links={links} breite={breite}>
                                <span aria-hidden className="platzhalter-balken" />
                              </Zelle>
                            );
                          }
                          /*
                           * Eine mehrsprachige Eigenschaft **ohne jede Sprache** hat kein Feld,
                           * in das etwas gehörte. Statt der stummen Leerfläche steht der Weg
                           * dorthin.
                           */
                          if (e.mlp && sprachen.length === 0) {
                            return (
                              <Zelle key={a} links={links} breite={breite}>
                                <span
                                  title={t("assets.ohneSpracheHinweis")}
                                  style={{
                                    padding: "0 12px",
                                    fontSize: "var(--t-mikro)",
                                    color: "var(--c-warn-text)",
                                    alignSelf: "center",
                                  }}
                                >
                                  {t("assets.ohneSprache")}
                                </span>
                              </Zelle>
                            );
                          }
                          const teile = nebeneinander && e.mlp ? sprachen : [e.mlp ? (sprache === "alle" ? (sprachen[0] ?? "") : sprache) : ""];
                          return (
                            <Zelle key={a} links={links} breite={breite}>
                              {teile.map((s, ti) => {
                                const sch = schluesselVon(e.propertyId, a, s);
                                const ort: Zellort = {
                                  schluessel: sch,
                                  art: e.typ === "document" ? "dok" : "wert",
                                  itemId: a,
                                };
                                // Geteilt eine Teilspalte je Sprache, sonst die erste des Assets.
                                const punkt = { z: j, s: k * jeAsset + (teile.length > 1 ? ti : 0) };
                                const istAktiv =
                                  aktiv?.z === j &&
                                  aktivK === k &&
                                  (teile.length === 1 || aktiv.s % jeAsset === ti);
                                return (
                                  <Teilfeld
                                    key={s === "" ? "-" : s}
                                    erster={ti === 0}
                                    schluessel={sch}
                                    wert={werteNach.get(sch)}
                                    rueckfall={
                                      e.mlp && !werteNach.has(sch)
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
                                    dokEntwurf={dokEntwurf[sch]}
                                    dateiNameVon={(id) => dateien.find((d) => d.id === id)?.name ?? ""}
                                    entwurf={entwurf[sch]}
                                    inBearbeitung={bearbeitung === sch}
                                    aktiv={istAktiv}
                                    waehlen={(erweitern) => {
                                      ziehtAuswahl.current = true;
                                      waehle(punkt, erweitern);
                                    }}
                                    ziehen={() => {
                                      if (ziehtAuswahl.current) waehle(punkt, true);
                                    }}
                                    oeffnen={() => {
                                      beginne(ort);
                                    }}
                                    beende={(wie) => {
                                      beendeBei(sch, wie);
                                    }}
                                    setzen={(w) => {
                                      setEntwurf((v) => ({ ...v, [sch]: w }));
                                    }}
                                    fokusWaechter={fokus}
                                  />
                                );
                              })}
                            </Zelle>
                          );
                        })}
                    </div>
                  );
                })}

                {zugLinie !== null && (
                  <div
                    className="einfuegelinie"
                    style={{ left: zugLinie, top: 0, width: 2, height: zeilen.length * ZEILENHOEHE }}
                  />
                )}
                {hervorgehoben !== null && spalten.includes(hervorgehoben) && (
                  <div
                    aria-hidden
                    style={{
                      position: "absolute",
                      top: 0,
                      left: spalten.indexOf(hervorgehoben) * breite,
                      width: breite,
                      height: zeilen.length * ZEILENHOEHE,
                      background: "rgb(0 165 135 / 0.07)",
                      boxShadow: "inset 2px 0 0 var(--c-akzent), inset -2px 0 0 var(--c-akzent)",
                      pointerEvents: "none",
                    }}
                  />
                )}

                {/*
                  Die Auswahl als eigene Schicht über den Zellen: so bleibt sie stehen, während
                  die Virtualisierung Zellen ein- und aushängt. Das Eingabefeld liegt darüber.
                */}
                {auswahl !== null && (auswahl.z0 !== auswahl.z1 || auswahl.s0 !== auswahl.s1) && (
                  <div
                    aria-hidden
                    className="raster-bereich"
                    style={{
                      top: auswahl.z0 * ZEILENHOEHE,
                      height: (auswahl.z1 - auswahl.z0 + 1) * ZEILENHOEHE - 1,
                      left: xVon(auswahl.s0),
                      width: xVon(auswahl.s1) + breite / jeAsset - xVon(auswahl.s0),
                    }}
                  />
                )}
                {aktiv !== null && waehlbar(aktiv.z) && (
                  <div
                    aria-hidden
                    className="raster-aktiv"
                    style={{
                      top: aktiv.z * ZEILENHOEHE,
                      height: ZEILENHOEHE - 1,
                      left: geteilt(aktiv.z) ? xVon(aktiv.s) : aktivK * breite,
                      width: geteilt(aktiv.z) ? breite / jeAsset : breite,
                    }}
                  />
                )}
              </div>
            </div>
          </Glaskarte>
        </>
      )}

      <Aenderungszaehler
        anzahl={offeneAenderungen}
        speichern={() => void speichern()}
        verwerfen={verwerfen}
        laeuft={speichert}
      />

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
            scroller.current?.focus({ preventScroll: true });
          }}
          schliessen={() => {
            setDokWahl(null);
            scroller.current?.focus({ preventScroll: true });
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
            if (spalten.includes(w)) return t("assets.itemIdBelegt");
            return null;
          }}
          wert={neuesAsset}
          setzen={setNeuesAsset}
          abbrechen={() => {
            setNeuesAsset(null);
          }}
          bestaetigen={() => {
            const kennung = neuesAsset.trim();
            if (kennung === "") return;
            setNeuesAsset(null);
            void assetAnlegen(kennung);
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

      {(excel.gelesen !== null || excel.fehler !== null) && <Excelvorschau weg={excel} />}
    </div>
  );
}

/** Der Kopf einer Zeile: Ebene, Datenpunkt oder eine der Plus-Zeilen. */
function Zeilenkopf({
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
  fragen: (f: { anker: { x: number; y: number }; titel: string; text: string; ja: () => void }) => void;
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
        title={e.name !== "" && e.name !== e.propertyId ? `${e.propertyId}\n${e.name}` : e.propertyId}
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
        borderRight: "1px solid var(--glas-rand)",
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
  inBearbeitung,
  aktiv,
  waehlen,
  ziehen,
  oeffnen,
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
  inBearbeitung: boolean;
  /** Die aktive Zelle der Auswahl. */
  aktiv: boolean;
  /** Maustaste gedrückt: wählen, mit Umschalt die Auswahl bis hierher erweitern. */
  waehlen: (erweitern: boolean) => void;
  /** Mit gedrückter Taste darübergezogen: die Auswahl wächst mit. */
  ziehen: () => void;
  /** Doppelklick: bearbeiten, bei Dokumenten die Dateiwahl. */
  oeffnen: () => void;
  /** Enter, Tab, Escape oder Blur: wie die Bearbeitung endet, entscheidet das Raster. */
  beende: (wie: Ende) => void;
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
   * Bei Dokumenten steht in der Zelle der **Dateiname**, nicht der Wert. Eine Datei wird
   * gewählt und nicht geschrieben, deshalb ein Popover statt eines Eingabefelds.
   */
  const dateiName =
    dokEntwurf === undefined
      ? (wert?.dateiName ?? null)
      : dokEntwurf === null
        ? null
        : (dateiNameVon?.(dokEntwurf) ?? null);
  const geaendert = entwurf !== undefined || dokEntwurf !== undefined;

  return (
    <div
      /*
       * Der Griff für die Abnahme. Ein Teilfeld ist ein `div` ohne Rolle und ohne Text,
       * solange nichts darin steht, und über seine Lage im virtualisierten Raster zu greifen
       * hieße, die Prüfung an die Geometrie zu binden statt an die Zelle.
       */
      data-zelle={schluessel}
      data-geaendert={geaendert || undefined}
      data-aktiv={aktiv || undefined}
      className="teilfeld"
      onMouseDown={(e) => {
        if (e.button !== 0 || inBearbeitung) return;
        waehlen(e.shiftKey);
      }}
      onMouseEnter={(e) => {
        if (e.buttons === 1) ziehen();
      }}
      onDoubleClick={() => {
        if (!inBearbeitung) oeffnen();
      }}
      title={
        istRueckfall
          ? t("assets.rueckfall", {
              sprache: sprache.toUpperCase(),
              andere: rueckfall.toUpperCase(),
            })
          : undefined
      }
      style={{
        cursor: "cell",
        borderLeft: erster ? "0" : "1px solid var(--glas-rand)",
      }}
    >
      {inBearbeitung && !istDokument ? (
        /*
         * **Das Feld wächst über die Zelle hinaus, solange es bearbeitet wird.** Ein langer
         * Wert liest sich sonst nur als Ausschnitt; so legt sich das Feld über die Nachbarn,
         * wie es eine Tabellenkalkulation auch tut.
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
            const wie: Ende | null =
              e.key === "Enter"
                ? e.shiftKey
                  ? "oben"
                  : "unten"
                : e.key === "Tab"
                  ? e.shiftKey
                    ? "links"
                    : "rechts"
                  : e.key === "Escape"
                    ? "abbruch"
                    : null;
            if (wie === null) return;
            e.preventDefault();
            fokusWaechter.current = null;
            beende(wie);
          }}
          onBlur={() => {
            if (fokusWaechter.current === schluessel) fokusWaechter.current = null;
            beende("fertig");
          }}
          className="zellfeld"
          style={{ width: `${String(Math.max(text.length + 4, 26))}ch` }}
        />
      ) : istDokument ? (
        dateiName === null ? (
          <span className="dok-leer">{t("assets.dokumentWaehlen")}</span>
        ) : (
          <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <span className="marke" data-dokument>
              {(dateiName.split(".").pop() ?? "").toUpperCase().slice(0, 4)}
            </span>
            <span
              style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
            >
              {dateiName}
            </span>
          </span>
        )
      ) : (
        <span
          style={{
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            // Kursiv und blasser heißt: dieser Wert steht in einer anderen Sprache.
            color: istRueckfall ? "var(--c-schrift-stiller)" : "var(--c-schrift)",
            fontStyle: istRueckfall ? "italic" : "normal",
          }}
        >
          {text}
        </span>
      )}
    </div>
  );
}
