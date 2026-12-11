import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { apiUpload, ApiError } from "@/api/client";
import { Knopf, Tabellenaustausch } from "@/bausteine/Bausteine";

/**
 * Der Weg einer Tabelle herein: wählen, lesen lassen, ansehen, übernehmen.
 *
 * **Zwischen Wählen und Schreiben steht immer die Vorschau.** Bis zum 13.08.2026 lag sie in
 * den Einstellungen, und der Knopf auf dem Arbeitsbildschirm navigierte dorthin. Das war ein
 * Bereichswechsel für einen Zwischenschritt. Jetzt öffnet derselbe Knopf den Dateiwähler, und
 * die Vorschau ist ein Dialog über dem Bildschirm, auf dem gearbeitet wird.
 *
 * Der Hook trägt nur den Ablauf. Was in der Vorschau **steht**, unterscheidet sich je Tabelle
 * (Bestand: Zahlen und Beanstandungen, Datenmodell: ein Abgleich) und kommt von außen.
 */
export interface Tabellenweg<T> {
  /** Die beiden Knöpfe für die Werkzeugleiste. */
  knoepfe: ReactNode;
  /** Öffnet den Dateiwähler, etwa aus einem Leerzustand heraus. */
  waehlen: () => void;
  /** Was der Dienst aus der gewählten Datei gelesen hat, `null` solange nichts ansteht. */
  gelesen: T | null;
  /** Ein Fehler beim Lesen oder Übernehmen, für die Anzeige im Dialog. */
  fehler: string | null;
  /** Läuft gerade eine Übernahme? */
  laeuft: boolean;
  /** Verwirft die Vorschau und schließt damit den Dialog. */
  abbrechen: () => void;
  /** Schickt dieselbe Datei ein zweites Mal, diesmal an den Schreibweg. */
  uebernehmen: () => Promise<void>;
}

export function useTabellenweg<T>({
  herunterPfad,
  vorschauPfad,
  uebernahmePfad,
  textHeraus,
  textHerein,
  titelHeraus,
  titelHerein,
  fehlerLesen,
  fehlerUebernahme,
  fertig,
}: {
  herunterPfad: string;
  vorschauPfad: string;
  /**
   * Der Schreibweg. `null` heißt: diese Tabelle wird nicht durch Hochladen übernommen,
   * sondern von der Aufrufstelle in Änderungen übersetzt (so beim Datenmodell).
   */
  uebernahmePfad: string | null;
  textHeraus: string;
  textHerein: string;
  titelHeraus?: string;
  titelHerein?: string;
  fehlerLesen: string;
  fehlerUebernahme: string;
  /** Nach einer erfolgreichen Übernahme, zum Nachladen des Bestands. */
  fertig: () => Promise<void>;
}): Tabellenweg<T> {
  const feld = useRef<HTMLInputElement>(null);
  const [stand, setStand] = useState<{ datei: File; gelesen: T } | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  async function lesen(datei: File) {
    setFehler(null);
    const form = new FormData();
    form.append("datei", datei);
    try {
      setStand({ datei, gelesen: await apiUpload<T>(vorschauPfad, form) });
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : fehlerLesen);
    }
  }

  async function uebernehmen() {
    if (stand === null || uebernahmePfad === null) return;
    setLaeuft(true);
    setFehler(null);
    const form = new FormData();
    form.append("datei", stand.datei);
    try {
      await apiUpload(uebernahmePfad, form);
      setStand(null);
      await fertig();
    } catch (ursache) {
      setFehler(ursache instanceof ApiError ? ursache.text : fehlerUebernahme);
    } finally {
      setLaeuft(false);
    }
  }

  return {
    knoepfe: (
      <Tabellenaustausch
        feld={feld}
        herunterladen={() => {
          window.location.assign(herunterPfad);
        }}
        einlesen={(d) => void lesen(d)}
        textHeraus={textHeraus}
        textHerein={textHerein}
        titelHeraus={titelHeraus}
        titelHerein={titelHerein}
      />
    ),
    waehlen: () => feld.current?.click(),
    gelesen: stand?.gelesen ?? null,
    fehler,
    laeuft,
    abbrechen: () => {
      setStand(null);
      setFehler(null);
    },
    uebernehmen,
  };
}

/** Die Fußzeile jedes Vorschaudialogs: übernehmen, verwerfen, ein Satz zur Folge. */
export function Vorschaufuss({
  uebernehmen,
  abbrechen,
  gesperrt,
  laeuft,
  laeuftText,
  satz,
  warnend = false,
}: {
  uebernehmen: () => void;
  abbrechen: () => void;
  gesperrt: boolean;
  laeuft: boolean;
  laeuftText: string;
  satz: string;
  warnend?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Knopf art="haupt" disabled={gesperrt || laeuft} onClick={uebernehmen}>
        {laeuft ? laeuftText : t("allgemein.uebernehmen")}
      </Knopf>
      <Knopf onClick={abbrechen} style={{ color: "var(--c-schrift)" }}>
        {t("allgemein.verwerfen")}
      </Knopf>
      <span
        style={{
          fontSize: "var(--t-ui)",
          lineHeight: 1.45,
          color: warnend ? "var(--c-warn-text)" : "var(--c-schrift-still)",
          flex: 1,
          minWidth: 200,
          textWrap: "pretty",
        }}
      >
        {satz}
      </span>
    </>
  );
}
