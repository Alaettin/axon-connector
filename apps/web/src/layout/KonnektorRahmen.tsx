import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Outlet, useBlocker, useParams, type Location } from "react-router";
import { api, ApiError } from "@/api/client";
import { Dialog, Knopf } from "@/bausteine/Bausteine";
import { Rahmen } from "@/layout/Rahmen";
import { Startleiste } from "@/layout/Startleiste";
import { useEntwuerfe } from "@/store/entwuerfe";
import type { Aenderung, Bestand, BestandWert, DateiEintrag, Konnektor } from "@/daten/typen";
import type { BereichKontext } from "@/daten/kontext";

/** So viele Assets nimmt `/werte` je Anfrage an. */
const JE_ANFRAGE = 500;
/*
 * Wie viele Assets der Wertespeicher höchstens hält. Wer durch 5000 Assets scrollt, soll
 * nicht 5000 mal 250 Werte im Speicher behalten; über der Grenze fällt, was gerade nicht zu
 * sehen ist, und kommt beim nächsten Vorbeiscrollen neu.
 */
const SPEICHER_HOECHSTENS = 600;
const SPEICHER_NACH_RAEUMEN = 400;

/** Holt die Werte genau dieser Assets; ein Asset ohne Werte steht mit leerer Liste da. */
async function holeWerte(konnektorId: string, assets: string[]): Promise<Map<string, BestandWert[]>> {
  const teile: string[][] = [];
  for (let i = 0; i < assets.length; i += JE_ANFRAGE) teile.push(assets.slice(i, i + JE_ANFRAGE));
  const antworten = await Promise.all(
    teile.map((teil) =>
      api<{ werte: BestandWert[] }>(
        `/api/konnektoren/${konnektorId}/werte?assets=${teil.map(encodeURIComponent).join(",")}`,
      ),
    ),
  );
  const je = new Map<string, BestandWert[]>(assets.map((a) => [a, []]));
  for (const a of antworten) for (const w of a.werte) je.get(w.itemId)?.push(w);
  return je;
}

/**
 * Lädt den Bestand einmal und gibt ihn an alle sechs Bereiche weiter.
 *
 * Sechsmal dieselbe Ladelogik wäre sechsmal dieselbe Gelegenheit, sie unterschiedlich zu
 * bauen. Und der Bestand ist der Teil, den alle Bereiche teilen.
 *
 * **Struktur und Werte kommen getrennt.** Die Struktur (Ebenen, Datenpunkte, Assets) lädt
 * mit `?werte=keine` und ist klein. Die Werte hält ein Speicher je Asset, und er lädt nur,
 * was das Raster gerade zeigt und noch nicht hat. Bis zum 11.12.2026 löste jede neue
 * Spaltenauswahl ein komplettes Nachladen aus, Konnektor, Bestand und Dateien; beim freien
 * Scrollen durch alle Assets wäre das bei jeder Bewegung geschehen.
 */
export function KonnektorRahmen() {
  const { t } = useTranslation();
  const { konnektorId } = useParams();
  const [konnektor, setKonnektor] = useState<Konnektor | null>(null);
  const [struktur, setStruktur] = useState<Bestand | null>(null);
  const [werteJe, setWerteJe] = useState<ReadonlyMap<string, BestandWert[]>>(() => new Map());
  const [dateien, setDateien] = useState<DateiEintrag[] | null>(null);
  const [laedt, setLaedt] = useState(true);
  /*
   * Läuft gerade eine Anfrage, die den Bestand verändert? Das ist etwas anderes als `laedt`:
   * `laedt` bedeutet „die Seite hat noch nichts zu zeigen", `laeuft` bedeutet „es steht schon
   * etwas da, aber es arbeitet". Ersteres verlangt einen Ladehinweis, letzteres einen Balken.
   */
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [sicht, setSicht] = useState<string[]>([]);
  /*
   * Dieselbe Liste als Ref, damit `neuLaden` sie lesen kann, ohne von ihr abzuhängen. Hinge
   * es davon ab, löste jede Scrollbewegung ein volles Nachladen aus.
   */
  const sichtRef = useRef<string[]>([]);
  /*
   * Inhaltlich vergleichen, nicht nach Identität. Das Raster leitet seine Spalten aus dem
   * Bestand ab und bekommt nach jedem Laden ein neues Array mit demselben Inhalt; ein
   * Vergleich nach Identität löste daraus das nächste Laden aus, und so fort.
   */
  const setAssetauswahl = useCallback((gemeldet: string[] | null) => {
    const neu = gemeldet ?? [];
    sichtRef.current = neu;
    setSicht((alt) =>
      alt.length === neu.length && alt.every((a, i) => a === neu[i]) ? alt : neu,
    );
  }, []);
  /*
   * Die Nummer des jüngsten Ladelaufs. Laufen zwei gleichzeitig, darf nur der jüngere seine
   * Antwort schreiben; sonst überschreibt eine ältere, langsamere Antwort die neuere.
   */
  const lauf = useRef(0);
  /*
   * Der Stand des Wertespeichers. Jedes volle Nachladen beginnt einen neuen; ein Nachladen
   * einzelner Assets, das noch zum alten gehört, wirft seine Antwort weg. Sonst schriebe eine
   * Antwort von vor dem Speichern den alten Wert zurück in den Speicher.
   */
  const stand = useRef(0);
  /** Assets, deren Werte gerade unterwegs sind; sie werden nicht ein zweites Mal angefragt. */
  const unterwegs = useRef(new Set<string>());

  /**
   * `still` lässt den Ladehinweis weg.
   *
   * Ein Ladehinweis ist beim **ersten** Laden richtig und beim Nachladen falsch: die Daten
   * stehen dann ja schon da, und eine eingeschobene Zeile schiebt die Tabelle um ihre eigene
   * Höhe hin und zurück. Das sieht aus wie ein Fehler in der Grafik.
   *
   * Nachgeladen werden Struktur, Dateien und die Werte der gerade sichtbaren Assets, alles in
   * einem Zug. Was bis dahin zu sehen war, bleibt stehen, bis die Antwort da ist.
   */
  const neuLaden = useCallback(
    async (still = false) => {
      if (konnektorId === undefined) return;
      const nummer = ++lauf.current;
      const meinStand = ++stand.current;
      unterwegs.current.clear();
      const sichtbar = sichtRef.current;
      if (!still) setLaedt(true);
      // Auch das Nachladen zählt: für den Nutzer ist „Asset anlegen" ein Vorgang, nicht zwei.
      setLaeuft(true);
      try {
        const [k, b, d, w] = await Promise.all([
          api<Konnektor>(`/api/konnektoren/${konnektorId}`),
          api<Bestand>(`/api/konnektoren/${konnektorId}/bestand?werte=keine`),
          api<{ dateien: DateiEintrag[] }>(`/api/konnektoren/${konnektorId}/dateien`),
          sichtbar.length > 0 ? holeWerte(konnektorId, sichtbar) : Promise.resolve(new Map()),
        ]);
        if (nummer !== lauf.current) return;
        setKonnektor(k);
        setStruktur(b);
        setDateien(d.dateien);
        // Alles andere im Speicher ist jetzt womöglich veraltet und fällt deshalb weg.
        if (meinStand === stand.current) setWerteJe(w);
        setFehler(null);
      } catch (ursache) {
        if (nummer !== lauf.current) return;
        setFehler(ursache instanceof ApiError ? ursache.text : t("fehler.bestand"));
      } finally {
        if (nummer === lauf.current) {
          setLaedt(false);
          setLaeuft(false);
        }
      }
    },
    [konnektorId],
  );

  useEffect(() => {
    void neuLaden();
  }, [neuLaden]);

  /*
   * Fehlende Werte nachladen. Läuft bei jeder neuen Sicht, fragt aber nur Assets an, die
   * weder im Speicher noch unterwegs sind. Bis zur Struktur wartet es: das erste volle Laden
   * holt die Werte der Sicht ohnehin mit.
   */
  useEffect(() => {
    if (konnektorId === undefined || struktur === null) return;
    const fehlend = sicht.filter((a) => !werteJe.has(a) && !unterwegs.current.has(a));
    if (fehlend.length === 0) return;
    for (const a of fehlend) unterwegs.current.add(a);
    const meinStand = stand.current;
    holeWerte(konnektorId, fehlend)
      .then((neu) => {
        if (meinStand !== stand.current) return;
        setWerteJe((alt) => {
          const zusammen = new Map(alt);
          for (const [a, w] of neu) zusammen.set(a, w);
          if (zusammen.size > SPEICHER_HOECHSTENS) {
            const bleibt = new Set(sichtRef.current);
            for (const a of zusammen.keys()) {
              if (zusammen.size <= SPEICHER_NACH_RAEUMEN) break;
              if (!bleibt.has(a)) zusammen.delete(a);
            }
          }
          return zusammen;
        });
      })
      .catch(() => {
        // Die Zellen bleiben leer gekennzeichnet; das nächste volle Laden versucht es neu.
      })
      .finally(() => {
        if (meinStand !== stand.current) return;
        for (const a of fehlend) unterwegs.current.delete(a);
      });
  }, [konnektorId, struktur, sicht, werteJe]);

  /*
   * Der Bestand, wie die Bereiche ihn kennen: die Struktur mit den Werten aus dem Speicher.
   * `werteFuer` nennt die Assets, deren Werte vollständig da sind.
   */
  const bestand = useMemo<Bestand | null>(
    () =>
      struktur === null
        ? null
        : {
            ...struktur,
            ausschnitt: true,
            werte: [...werteJe.values()].flat(),
            werteFuer: [...werteJe.keys()],
          },
    [struktur, werteJe],
  );

  const senden = useCallback(
    async (aenderungen: Aenderung[]) => {
      if (konnektorId === undefined) return;
      setLaeuft(true);
      try {
        await api(`/api/konnektoren/${konnektorId}/aenderungen`, {
          method: "POST",
          body: { aenderungen },
        });
      } catch (ursache) {
        // Der Server wendet alles oder nichts an. Der Fehler geht deshalb unverändert an
        // den Bereich zurück, der seine Entwürfe stehen lässt.
        throw new Error(ursache instanceof ApiError ? ursache.text : t("fehler.speichern"), {
          cause: ursache,
        });
      } finally {
        setLaeuft(false);
      }
    },
    [konnektorId],
  );

  const kontext: BereichKontext = {
    konnektor: konnektor ?? {
      id: konnektorId ?? "",
      schluessel: "",
      name: "",
      anzeigename: "",
      angelegtAm: 0,
      geaendertAm: 0,
      basisAdresse: "",
    },
    bestand,
    dateien,
    laedt,
    neuLaden,
    senden,
    setAssetauswahl,
  };

  return (
    <Rahmen laeuft={laeuft} name={konnektor?.anzeigename}>
      <Wechselwaechter />
      {fehler !== null ? (
        <div role="alert" style={{ padding: 22, color: "var(--c-fehler-text)" }}>
          {fehler}
        </div>
      ) : (
        <>
          {konnektorId !== undefined && (
            <Startleiste key={konnektorId} konnektorId={konnektorId} bestand={bestand} />
          )}
          <Outlet context={kontext} />
        </>
      )}
    </Rahmen>
  );
}

/**
 * Fragt nach, bevor offene Änderungen durch eine Navigation verlorengehen.
 *
 * **Er steht hier und nicht in den Bereichen.** Die Bereiche sind Kinderrouten; ein Klick in
 * der Seitenleiste hängt ihre Komponente ab und nimmt jeden Entwurf mit, ohne ein Wort. Ein
 * Wächter je Bildschirm wäre sechsmal dieselbe Gelegenheit, ihn zu vergessen, und hier greift
 * er zugleich für den Konnektorwechsel in der Kopfzeile und den Weg zurück zur Liste.
 *
 * Zwei Wege hinaus, zwei Wächter: `useBlocker` fängt, was innerhalb der Anwendung
 * navigiert, `beforeunload` fängt Neuladen und Schließen des Reiters. Der eine kann den
 * anderen nicht ersetzen.
 */
function Wechselwaechter() {
  const { t } = useTranslation();
  const offen = useEntwuerfe((z) => z.offen);
  const setzeOffen = useEntwuerfe((z) => z.setzeOffen);

  const sperre = useBlocker(
    useCallback(
      ({ currentLocation, nextLocation }: { currentLocation: Location; nextLocation: Location }) =>
        offen > 0 && currentLocation.pathname !== nextLocation.pathname,
      [offen],
    ),
  );

  useEffect(() => {
    if (offen === 0) return;
    function frage(e: BeforeUnloadEvent) {
      e.preventDefault();
    }
    window.addEventListener("beforeunload", frage);
    return () => {
      window.removeEventListener("beforeunload", frage);
    };
  }, [offen]);

  if (sperre.state !== "blocked") return null;

  return (
    <Dialog
      titel={t("waechter.titel")}
      breite={440}
      schliessen={() => {
        sperre.reset();
      }}
      fuss={
        <>
          <Knopf
            onClick={() => {
              sperre.reset();
            }}
          >
            {t("waechter.bleiben")}
          </Knopf>
          <Knopf
            art="gefahr"
            onClick={() => {
              /*
               * Die Zahl vor dem Weiterlaufen zurücksetzen. Der Bereich räumt beim Abhängen
               * ohnehin auf, aber das geschieht **nach** dem Navigieren, und bis dahin stünde
               * die alte Zahl noch da.
               */
              setzeOffen(0);
              sperre.proceed();
            }}
          >
            {t("waechter.verwerfen")}
          </Knopf>
        </>
      }
    >
      <span style={{ fontSize: "var(--t-body)", lineHeight: 1.55, textWrap: "pretty" }}>
        {t("waechter.text", { count: offen })}
      </span>
    </Dialog>
  );
}
