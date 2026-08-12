/**
 * Die Ablage: wo die Bytes einer grossen Datei liegen.
 *
 * Hinter einer Schnittstelle, obwohl es heute genau eine Umsetzung gibt (Dateisystem auf
 * dem Volume). Der Grund ist nicht Vorratsbau: die Ablage wird beim Hochladen und beim
 * Ausliefern angefasst, und wenn eine zweite Umsetzung je gebraucht wird, ist ein
 * nachtraeglicher Schnitt an genau diesen beiden heissen Stellen teurer als die
 * Schnittstelle heute. Sie kostet eine Datei.
 *
 * **Inhaltsadressiert ueber SHA-256.** Der Speicherort ergibt sich aus dem Hash des
 * Inhalts, nicht aus dem Dateinamen. Dasselbe Datenblatt an 200 Assets liegt einmal da.
 * Wer zaehlt, wie viele Verweise auf einen Inhalt zeigen, ist nicht die Ablage, sondern
 * die Mandanten-DB (`inhalte`): die Ablage kennt keine Fachlichkeit.
 */
export interface Ablage {
  /**
   * Legt den Inhalt ab und gibt seinen Hash zurueck. Liegt er schon da, passiert nichts
   * weiter, und das ist der ganze Gewinn der Inhaltsadressierung.
   */
  schreibe(mandantId: string, daten: Buffer): Promise<{ hash: string; groesse: number }>;
  lies(mandantId: string, hash: string): Promise<Buffer>;
  vorhanden(mandantId: string, hash: string): Promise<boolean>;
  /** Entfernt genau diese Inhalte. Der Aufrufer hat vorher gezaehlt. */
  entferne(mandantId: string, hashes: readonly string[]): Promise<void>;
  /** Entfernt alles eines Mandanten. Ein Dateivorgang, kein Faecherlauf. */
  entferneMandant(mandantId: string): Promise<void>;
  /**
   * Der Kehrlauf: entfernt Inhalte, auf die kein Verweis mehr zeigt.
   *
   * Er ist die **Auffanglinie fuer abgebrochene Vorgaenge**, nicht der eigentliche Weg.
   * Der eigentliche Weg ist `entferne`, aufgerufen nach der Datenbanktransaktion.
   *
   * @param bekannt Alle Hashes, die laut Datenbank noch gebraucht werden.
   * @returns Wie viele Inhalte entfernt wurden.
   */
  kehre(mandantId: string, bekannt: ReadonlySet<string>): Promise<number>;
}
