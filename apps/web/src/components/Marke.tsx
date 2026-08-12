/**
 * Das Logolockup: Wortmarke, Herausgeber, Trenner, Produktname.
 *
 * Nach dem Entwurf `AXON Connector Login.dc.html`. Die Wortmarke laeuft in Raleway und
 * traegt ihre eigene, engere Laufweite, der Herausgeber steht klein und weit in der
 * Akzentfarbe.
 */
export function Marke({ gross = false }: { gross?: boolean }) {
  return (
    <div className="flex items-end gap-3">
      <div className="flex flex-col">
        <span
          className="font-mark leading-none font-semibold"
          style={{
            fontSize: gross ? "var(--t-mark)" : "29px",
            letterSpacing: "var(--tr-mark)",
          }}
        >
          AXON
        </span>
        <span
          className="font-ui"
          style={{
            fontSize: "12.5px",
            letterSpacing: "0.24em",
            color: "var(--c-akzent)",
            marginTop: "3px",
          }}
        >
          NEOCEPTION
        </span>
      </div>
      <div
        aria-hidden
        style={{ width: 1, height: 34, background: "var(--glas-rand)", marginBottom: 2 }}
      />
      <span
        className="font-mark font-light"
        style={{ fontSize: gross ? "26px" : "22px", color: "var(--c-akzent)", lineHeight: 1.1 }}
      >
        Connector
      </span>
    </div>
  );
}
