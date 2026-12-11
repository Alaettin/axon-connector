import logo from "@/assets/axon-connector.png";

/**
 * Das Logolockup: Signet, Wortmarke, Herausgeber, Trenner, Produktname.
 *
 * Die Datei ist aus `logo axon connector.png` abgeleitet (`scripts/marke-aufbereiten.mjs`).
 * Fuer die dunkle Oberflaeche bis 11.12.2026 war alles Unbunte auf Weiss umgefaerbt; seit
 * dem hellen Neoception-Stil ist es wieder Off-Black `#1B1D26`, das Gruen blieb immer.
 *
 * Nur die Hoehe wird gesetzt, das Seitenverhaeltnis steht fest im Bild.
 */
export function Marke({ gross = false }: { gross?: boolean }) {
  return (
    <img
      src={logo}
      alt="AXON Connector"
      style={{ height: gross ? 40 : 28, width: "auto", display: "block" }}
    />
  );
}
