import { useEffect, useState } from "react";

/**
 * Die Fußleiste aus den Entwürfen: 28 px, eigener dunkler Ton, Datum und Uhrzeit.
 *
 * Zwei Dinge waren bis zum 12.08.2026 falsch, und das zweite fiel erst auf dem Bildschirm
 * auf:
 *
 * - **Der Akzentbalken geht über die volle Höhe** und sitzt bündig am linken Rand
 *   (`Assets und Werte.dc.html:290`, `width:2px;height:100%`). Als 2 × 12-Stummel mit
 *   Abstand davor sah er aus wie ein verirrtes Zeichen, nicht wie eine Kante.
 * - **Es steht keine Fassungsnummer darin.** In keinem der sieben Entwürfe gibt es eine, und
 *   die Fußzeile ist der falsche Ort dafür: sie beantwortet die Frage „wann war das?", nicht
 *   „welcher Stand?". Die Fassung steht weiterhin auf der Anmeldeseite, dort wird sie
 *   gebraucht, wenn jemand einen Fehler meldet.
 */
export function Fussleiste({
  rechts,
  sprache = "de-DE",
}: {
  rechts?: React.ReactNode;
  /** Die Zeitangabe folgt der gewählten Oberflächensprache, nicht dem Rechner. */
  sprache?: string;
}) {
  const [jetzt, setJetzt] = useState(() => new Date());

  useEffect(() => {
    // Jede Minute genügt, die Anzeige kennt keine Sekunden.
    const takt = setInterval(() => {
      setJetzt(new Date());
    }, 60_000);
    return () => {
      clearInterval(takt);
    };
  }, []);

  return (
    <footer
      className="flex items-center"
      style={{
        /*
         * **Fest am unteren Rand und über die volle Breite**, wie im Entwurf
         * (`position:fixed;left:0;right:0;bottom:0;z-index:5`).
         *
         * Als letztes Kind des Rasters landete sie in der **Spalte der Seitenleiste** und war
         * damit 208 px breit, während der reservierte Streifen daneben leer blieb. Das sah
         * aus wie ein abgeschnittener Balken. Den Platz reservieren die Seiten weiterhin über
         * `padding-bottom: var(--h-fussleiste)`; die Fußzeile legt sich darüber.
         */
        position: "fixed",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 5,
        height: "var(--h-fussleiste)",
        background: "var(--c-fussleiste)",
        borderTop: "1px solid rgb(255 255 255 / 0.14)",
      }}
    >
      <div aria-hidden style={{ width: 2, height: "100%", background: "var(--c-akzent)", flex: "none" }} />
      <div className="flex flex-1 items-center gap-4" style={{ padding: "0 16px", minWidth: 0 }}>
        <span
          className="font-mono"
          style={{ fontSize: 10.5, letterSpacing: ".02em", color: "var(--c-schrift-stiller)" }}
        >
          {jetzt.toLocaleDateString(sprache, { day: "numeric", month: "long", year: "numeric" })}
          {", "}
          {jetzt.toLocaleTimeString(sprache, { hour: "2-digit", minute: "2-digit" })}
        </span>
        <div className="ml-auto flex items-center gap-4">{rechts}</div>
      </div>
    </footer>
  );
}
