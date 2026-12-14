import logo from "@/assets/axon-connector.png";

/**
 * Das Logolockup: Signet, Wortmarke, Herausgeber, Trenner, Produktname.
 *
 * Die Datei ist aus `logo axon connector.png` abgeleitet (`scripts/marke-aufbereiten.mjs`).
 * Alles Unbunte ist Off-Black `#1B1D26`, dazu das Markengruen.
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
