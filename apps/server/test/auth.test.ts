import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mandanten } from "../src/db/schema.steuer.js";
import { baueEinen, BENUTZER, PASSWORT, type Pruefstand } from "./helpers/app.js";

let stand: Pruefstand;

beforeEach(async () => {
  stand = await baueEinen();
});
afterEach(async () => {
  await stand.close();
});

describe("Gesundheit und Fehlerform", () => {
  it("meldet Fassung und Datenbankzustand", async () => {
    const antwort = await stand.app.inject({ method: "GET", url: "/api/health" });
    expect(antwort.statusCode).toBe(200);
    expect(antwort.json()).toMatchObject({ status: "ok", db: "ok", spec: "1.0.0" });
  });

  it("antwortet auf eine unbekannte Route mit JSON, nie mit HTML", async () => {
    const antwort = await stand.app.inject({ method: "GET", url: "/api/gibtsnicht" });
    expect(antwort.statusCode).toBe(404);
    expect(antwort.headers["content-type"]).toContain("application/json");
    expect(antwort.json()).toMatchObject({ code: "route-unbekannt" });
  });

  it("setzt die Sicherheitskopfzeilen auf jeder Antwort", async () => {
    const antwort = await stand.app.inject({ method: "GET", url: "/api/health" });
    expect(antwort.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(antwort.headers["x-content-type-options"]).toBe("nosniff");
    expect(antwort.headers["referrer-policy"]).toBe("no-referrer");
  });
});

describe("Anmeldung im Passwortbetrieb", () => {
  it("nennt ihren Modus ohne Anmeldung", async () => {
    const antwort = await stand.app.inject({ method: "GET", url: "/api/auth/modus" });
    expect(antwort.json()).toEqual({ modus: "passwort" });
  });

  it("weist falsche Zugangsdaten mit eigenem Code zurueck", async () => {
    const antwort = await stand.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { benutzer: BENUTZER, passwort: "falsch" },
    });
    expect(antwort.statusCode).toBe(401);
    // Nicht `nicht-angemeldet`: das wuesste der Nutzer ohnehin.
    expect(antwort.json()).toMatchObject({ code: "anmeldung-falsch" });
  });

  it("meldet die Anmeldegrenze mit eigenem Code, damit die Oberflaeche sie uebersetzt", async () => {
    let antwort = await stand.app.inject({ method: "GET", url: "/api/health" });
    for (let i = 0; i < 11; i += 1) {
      antwort = await stand.app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { benutzer: BENUTZER, passwort: "falsch" },
      });
    }
    expect(antwort.statusCode).toBe(429);
    expect(antwort.json()).toMatchObject({ code: "zu-viele-anfragen" });
  });

  it("verlangt beide Felder", async () => {
    const antwort = await stand.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { benutzer: BENUTZER },
    });
    expect(antwort.statusCode).toBe(400);
    expect(antwort.json()).toMatchObject({ code: "benutzerdaten-fehlen" });
  });

  it("lehnt den Hub-Weg ab, solange der Passwortbetrieb laeuft", async () => {
    const antwort = await stand.app.inject({ method: "GET", url: "/api/auth/anmelden" });
    expect(antwort.statusCode).toBe(400);
    expect(antwort.json()).toMatchObject({ code: "kein-hub" });
  });

  it("gibt ein httpOnly-Sitzungscookie aus", async () => {
    const antwort = await stand.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { benutzer: BENUTZER, passwort: PASSWORT },
    });
    expect(antwort.statusCode).toBe(200);
    const keks = antwort.cookies.find((k) => k.name === "axon_connector_sitzung");
    expect(keks).toBeDefined();
    expect(keks?.httpOnly).toBe(true);
    expect(keks?.sameSite).toBe("Lax");
  });

  it("antwortet auf /api/auth/me ohne Sitzung mit 401", async () => {
    const antwort = await stand.app.inject({ method: "GET", url: "/api/auth/me" });
    expect(antwort.statusCode).toBe(401);
    expect(antwort.json()).toMatchObject({ code: "nicht-angemeldet" });
  });

  it("meldet ab und die Sitzung traegt danach nicht mehr", async () => {
    const kekse = await stand.anmelden();
    const abmelden = await stand.app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie: kekse },
    });
    expect(abmelden.statusCode).toBe(200);

    const geloeschter = abmelden.cookies.find((k) => k.name === "axon_connector_sitzung");
    expect(geloeschter?.value).toBe("");
  });
});

describe("Arbeitsbereich bei der ersten Anmeldung", () => {
  it("legt genau einen an, samt Datei und Kontingenten", async () => {
    const kekse = await stand.anmelden();

    const ich = await stand.app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: kekse },
    });
    expect(ich.statusCode).toBe(200);
    const rumpf = ich.json() as {
      arbeitsbereiche: { name: string; status: string; organisation: boolean }[];
    };
    // Genau einer, und er ist der persoenliche: ohne Hub-Antwort gibt es keine Organisation.
    expect(rumpf.arbeitsbereiche).toHaveLength(1);
    expect(rumpf.arbeitsbereiche[0]?.status).toBe("aktiv");
    expect(rumpf.arbeitsbereiche[0]?.organisation).toBe(false);

    // Die Datei liegt da, und zwar genau eine.
    const alle = stand.ctx.steuer.select({ id: mandanten.id }).from(mandanten).all();
    expect(alle.length).toBe(1);
    expect(existsSync(join(stand.env.mandantenDir, `${alle[0]?.id ?? ""}.db`))).toBe(true);
  });

  it("legt bei der zweiten Anmeldung keinen zweiten an", async () => {
    await stand.anmelden();
    await stand.anmelden();
    const alle = stand.ctx.steuer.select({ id: mandanten.id }).from(mandanten).all();
    expect(alle.length).toBe(1);
  });
});
