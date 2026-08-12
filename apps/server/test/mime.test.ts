import { describe, expect, it } from "vitest";
import { istInlineBild, mimeAusName } from "../src/services/mime.js";

describe("MIME aus der Endung", () => {
  it("erkennt die gewoehnlichen Faelle", () => {
    expect(mimeAusName("bild.png")).toBe("image/png");
    expect(mimeAusName("datenblatt.pdf")).toBe("application/pdf");
    expect(mimeAusName("Tabelle.XLSX")).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
  });

  it("faellt ohne Endung auf octet-stream zurueck", () => {
    expect(mimeAusName("readme")).toBe("application/octet-stream");
    expect(mimeAusName("punkt.")).toBe("application/octet-stream");
  });
});

describe("CAD ist kein Bild", () => {
  /*
   * `image/vnd.dwg` und `image/vnd.dxf` sind bei IANA unter `image/` registriert. Ein
   * `startsWith("image/")` liefert eine 40-MB-Zeichnung als Base64 inline aus. Global
   * Connector und Connector Proxy haben diese Luecke bis heute.
   */
  it("nennt DWG und DXF nicht inline-faehig, obwohl sie image/ tragen", () => {
    expect(mimeAusName("zeichnung.dwg")).toBe("image/vnd.dwg");
    expect(mimeAusName("zeichnung.dxf")).toBe("image/vnd.dxf");
    expect(istInlineBild("image/vnd.dwg")).toBe(false);
    expect(istInlineBild("image/vnd.dxf")).toBe(false);
  });

  it("laesst echte Bilder inline", () => {
    expect(istInlineBild("image/png")).toBe(true);
    expect(istInlineBild("image/jpeg")).toBe(true);
  });

  it("nennt nichts inline, was gar kein Bild ist", () => {
    expect(istInlineBild("application/pdf")).toBe(false);
  });
});
