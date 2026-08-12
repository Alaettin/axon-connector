import logo from "@/assets/axon-connector.png";

/**
 * Das Logolockup: Signet, Wortmarke, Herausgeber, Trenner, Produktname.
 *
 * Bis zum 12.08.2026 war das hier aus drei Textelementen **nachgebaut**, weil keine Grafik
 * vorlag. Der Nachbau traf die Schriften, aber nicht das Signet, und die Wortmarke ist eine
 * Marke und keine Schriftsatzübung.
 *
 * Die Datei ist aus `logo axon connector.png` abgeleitet, siehe
 * `scripts/marke-aufbereiten.mjs`: durchsichtige Ränder abgeschnitten, auf 88 px Höhe
 * verkleinert (die doppelte Anzeigehöhe), und **auf weiß umgefärbt**, was unbunt und dunkel
 * war. Die Vorlage ist für einen hellen Grund gezeichnet; Signet und Schriftzug AXON sind
 * dort schwarz und verschwinden auf dem Blau der Anwendung fast vollständig. Das Türkis
 * bleibt unangetastet.
 *
 * Das Seitenverhältnis steht fest im Bild, deshalb wird nur die Höhe gesetzt: eine zweite
 * Angabe würde die Marke verzerren, sobald jemand die eine ändert.
 */
export function Marke({ gross = false }: { gross?: boolean }) {
  return (
    <img
      src={logo}
      alt="AXON Connector"
      style={{ height: gross ? 46 : 34, width: "auto", display: "block" }}
    />
  );
}
