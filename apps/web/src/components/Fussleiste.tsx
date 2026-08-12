import { useEffect, useState } from "react";

/**
 * Die Fussleiste aus den Entwuerfen: 28 px, eigener dunkler Ton, Akzentbalken links,
 * Datum und Uhrzeit auf Deutsch.
 */
export function Fussleiste({ rechts }: { rechts?: React.ReactNode }) {
  const [jetzt, setJetzt] = useState(() => new Date());

  useEffect(() => {
    // Jede Minute genuegt, die Anzeige kennt keine Sekunden.
    const takt = setInterval(() => {
      setJetzt(new Date());
    }, 60_000);
    return () => {
      clearInterval(takt);
    };
  }, []);

  return (
    <footer
      className="relative z-3 flex items-center gap-4 px-4"
      style={{
        height: "var(--h-fussleiste)",
        background: "var(--c-fussleiste)",
        borderTop: "1px solid rgb(255 255 255 / 0.14)",
      }}
    >
      <div aria-hidden style={{ width: 2, height: 12, background: "var(--c-akzent)" }} />
      <span className="font-mono" style={{ fontSize: "var(--t-mono)", color: "var(--c-schrift-stiller)" }}>
        {jetzt.toLocaleDateString("de-DE", { day: "2-digit", month: "long", year: "numeric" })}
        {", "}
        {jetzt.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}
      </span>
      <div className="ml-auto flex items-center gap-4">{rechts}</div>
    </footer>
  );
}
