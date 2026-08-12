import { describe, expect, it } from "vitest";
import { ConfigError, readEnv } from "../src/env.js";

/**
 * Der Start bricht ab, wenn ein Pflichtwert fehlt.
 *
 * **Geprueft wird der Grund, nicht nur das Scheitern.** Ein Test, der `toThrow()` ohne
 * Argument benutzt, ist nach der naechsten Umbenennung immer noch gruen, auch wenn es dann
 * an etwas ganz anderem scheitert.
 */

const GUELTIG = {
  AUTH_MODE: "passwort",
  AUTH_USERNAME: "admin",
  AUTH_PASSWORD: "geheim",
  SESSION_SECRET: "ein-geheimnis-mit-mehr-als-32-zeichen-laenge",
};

describe("readEnv", () => {
  it("liest eine vollstaendige Umgebung", () => {
    const env = readEnv(GUELTIG);
    expect(env.authModus).toBe("passwort");
    expect(env.port).toBe(3210);
    expect(env.oidc).toBeNull();
    expect(env.ablageSchwelleBytes).toBe(65536);
  });

  it("bricht ohne SESSION_SECRET ab", () => {
    const { SESSION_SECRET: _weg, ...ohne } = GUELTIG;
    expect(() => readEnv(ohne)).toThrow(ConfigError);
    expect(() => readEnv(ohne)).toThrow(/SESSION_SECRET fehlt/);
  });

  it("bricht bei zu kurzem SESSION_SECRET ab", () => {
    expect(() => readEnv({ ...GUELTIG, SESSION_SECRET: "kurz" })).toThrow(/zu kurz/);
  });

  it("bricht bei AUTH_MODE=oidc ohne die vier Werte ab, und nennt den fehlenden", () => {
    const nurModus = { SESSION_SECRET: GUELTIG.SESSION_SECRET, AUTH_MODE: "oidc" };
    expect(() => readEnv(nurModus)).toThrow(/OIDC_ISSUER fehlt/);

    const ohneGeheimnis = {
      ...nurModus,
      OIDC_ISSUER: "https://beispiel.invalid/auth/v1",
      OIDC_CLIENT_ID: "kennung",
      OIDC_REDIRECT_URI: "http://localhost:5283/api/auth/callback",
    };
    expect(() => readEnv(ohneGeheimnis)).toThrow(/OIDC_CLIENT_SECRET fehlt/);
  });

  it("nimmt eine vollstaendige OIDC-Umgebung an, ohne AUTH_USERNAME zu verlangen", () => {
    const env = readEnv({
      SESSION_SECRET: GUELTIG.SESSION_SECRET,
      AUTH_MODE: "oidc",
      OIDC_ISSUER: "https://beispiel.invalid/auth/v1",
      OIDC_CLIENT_ID: "kennung",
      OIDC_CLIENT_SECRET: "geheim",
      OIDC_REDIRECT_URI: "http://localhost:5283/api/auth/callback",
    });
    expect(env.authModus).toBe("oidc");
    expect(env.oidc?.clientId).toBe("kennung");
  });

  it("weist einen unbekannten AUTH_MODE zurueck", () => {
    expect(() => readEnv({ ...GUELTIG, AUTH_MODE: "irgendwas" })).toThrow(/AUTH_MODE muss/);
  });

  it("streift den abschliessenden Schraegstrich von PUBLIC_BASE_URL", () => {
    const env = readEnv({ ...GUELTIG, PUBLIC_BASE_URL: "https://beispiel.invalid/" });
    expect(env.publicBaseUrl).toBe("https://beispiel.invalid");
  });
});
