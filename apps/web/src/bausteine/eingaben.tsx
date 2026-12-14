import { type CSSProperties } from "react";

/**
 * Eine Segmentgruppe, wie sie im Entwurf viermal vorkommt (Zeilenart, Sprache, Zeitraum,
 * Filter). Zwei Größen, sonst identisch.
 */
export function Segmentgruppe<T extends string>({
  label,
  werte,
  gewaehlt,
  setzen,
  klein = false,
}: {
  label?: string;
  werte: { schluessel: T; text: string }[];
  gewaehlt: T;
  setzen: (w: T) => void;
  klein?: boolean;
}) {
  return (
    <div
      style={{
        // inline-flex: in einer Spalte gestreckt sah sie aus wie ein Eingabefeld.
        display: "inline-flex",
        alignSelf: "flex-start",
        alignItems: "center",
        gap: 0,
        padding: 2,
        borderRadius: "var(--radius-knopf)",
        border: "1px solid var(--c-rand-feld)",
        background: "#fff",
      }}
    >
      {label !== undefined && (
        <span className="mikro" style={{ padding: "0 8px 0 6px" }}>
          {label}
        </span>
      )}
      {werte.map((w) => (
        <button
          key={w.schluessel}
          type="button"
          aria-pressed={gewaehlt === w.schluessel}
          onClick={() => {
            setzen(w.schluessel);
          }}
          style={{
            padding: klein ? "4px 11px" : "6px 13px",
            borderRadius: "var(--radius-knopf)",
            border: 0,
            fontFamily: "inherit",
            fontWeight: 600,
            fontSize: klein ? "12px" : "var(--t-ui)",
            cursor: "pointer",
            background: gewaehlt === w.schluessel ? "var(--c-akzent-flaeche)" : "transparent",
            color: gewaehlt === w.schluessel ? "var(--c-akzent-hell)" : "var(--c-schrift-still)",
            transition: "color var(--dauer) var(--kurve), background var(--dauer) var(--kurve)",
          }}
        >
          {w.text}
        </button>
      ))}
    </div>
  );
}

/** Der Kippschalter aus der Werkzeugleiste. */
export function Kippschalter({
  an,
  setzen,
  text,
  titel,
}: {
  an: boolean;
  setzen: (an: boolean) => void;
  text: string;
  titel?: string;
}) {
  return (
    <button
      onClick={() => {
        setzen(!an);
      }}
      title={titel}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "6px 4px",
        borderRadius: "var(--radius-knopf)",
        border: 0,
        background: "transparent",
        fontFamily: "inherit",
        cursor: "pointer",
        color: "var(--c-schrift)",
        fontSize: "var(--t-ui)",
        transition: "color 140ms, border-color 140ms",
      }}
    >
      <span
        aria-hidden
        style={{
          position: "relative",
          width: 32,
          height: 18,
          borderRadius: 9,
          flex: "none",
          background: an ? "var(--c-akzent)" : "var(--c-rand-feld)",
          transition: "background 180ms",
        }}
      >
        <span
          style={{
            position: "absolute",
            top: 2,
            left: an ? 16 : 2,
            width: 14,
            height: 14,
            borderRadius: "50%",
            background: "#fff",
            boxShadow: "0 1px 2px rgb(27 29 38 / 0.2)",
            transition: "left 180ms cubic-bezier(.2,.7,.3,1)",
          }}
        />
      </span>
      {text}
    </button>
  );
}

/** Ein Suchfeld mit dem Präfixzeichen aus den Entwürfen. */
export function Suchfeld({
  wert,
  setzen,
  platzhalter,
  breite,
}: {
  wert: string;
  setzen: (w: string) => void;
  platzhalter: string;
  breite?: CSSProperties;
}) {
  return (
    <div
      className="suchfeld"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "0 12px",
        height: 36,
        borderRadius: 0,
        border: "1px solid var(--c-rand-feld)",
        background: "#fff",
        ...breite,
      }}
    >
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        style={{ flex: "none", color: "var(--c-schrift-stiller)" }}
      >
        <circle cx="7" cy="7" r="4.5" />
        <path d="M10.5 10.5L14 14" strokeLinecap="round" />
      </svg>
      <input
        value={wert}
        onChange={(e) => {
          setzen(e.target.value);
        }}
        placeholder={platzhalter}
        className="outline-none"
        style={{
          border: 0,
          background: "transparent",
          color: "var(--c-schrift)",
          fontFamily: "inherit",
          fontSize: "var(--t-ui)",
          width: "100%",
        }}
      />
    </div>
  );
}
