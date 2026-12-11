import type { Aenderung, Bestand, DateiEintrag, Konnektor } from "./typen";

/**
 * Was jeder Bereich vom Rahmen bekommt.
 *
 * Ein Kontext statt sechsmal derselben Ladelogik: der Bestand wird einmal geholt, die
 * Bereiche zeigen ihn. `senden` ist die Sammeländerung, und sie ist bewusst die **einzige**
 * Schreibstelle der Oberfläche.
 */
export interface BereichKontext {
  konnektor: Konnektor;
  bestand: Bestand | null;
  /**
   * Die hochgeladenen Dateien, an **einer** Stelle geladen.
   *
   * Sie stand bis zum 24.08.2026 zweimal da, in „Dokumente" und in „Assets und Werte", und
   * die zweite lud nur beim Betreten des Bereichs. Wer eine Datei hochlud und sie im Raster
   * zuordnen wollte, fand sie dort nicht, bis er den Bereich verließ und neu betrat.
   * `null` heißt „noch nicht geladen", und das ist etwas anderes als eine leere Liste.
   */
  dateien: DateiEintrag[] | null;
  laedt: boolean;
  /** `still` lässt den Ladehinweis weg, siehe den Kommentar bei `neuLaden`. */
  neuLaden: (still?: boolean) => Promise<void>;
  senden: (aenderungen: Aenderung[]) => Promise<void>;
  /**
   * Die Assets, deren Werte geladen werden sollen. `null` heißt: gar keine Werte.
   *
   * Nur das Raster braucht Werte, und nur für seine sichtbaren Spalten. Es meldet sie hier,
   * der Rahmen lädt nach. Dieselbe Liste ein zweites Mal zu melden löst nichts aus.
   */
  setAssetauswahl: (assets: string[] | null) => void;
}
