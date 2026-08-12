import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { vergissVorrat } from "../src/auth/oidc.js";
import { baueEinen, type Pruefstand } from "./helpers/app.js";
import {
  AUSSTELLER,
  CLIENT_ID,
  baueAussteller,
  haengeFetchAn,
  type Testaussteller,
} from "./helpers/aussteller.js";

/**
 * Der Anmeldeweg über den Hub, von den Routen aus gesehen.
 *
 * `oidc.test.ts` misst die Prüfung des Tokens. Hier geht es um das, was ein **Browser**
 * erlebt: der Hinweg mit seinem Anlauf-Cookie, und der Rückweg in allen Fällen, in denen er
 * schiefgeht. Jeder davon endet auf der Anmeldemaske mit einem Grund in der Adresse, und
 * genau diese Gründe liest die Maske aus (`AnmeldungRoute.tsx`).
 *
 * Ein Grund, der sich ändert, ohne dass die Maske davon weiß, zeigt dort den Sammelsatz
 * „Die Anmeldung ist gescheitert" statt der Ursache. Deshalb werden sie hier festgehalten.
 */

const RUECKWEG = "https://konnektor.pruefstand.invalid/api/auth/callback";

let stand: Pruefstand;
let a: Testaussteller;
let netz: ReturnType<typeof haengeFetchAn>;

beforeEach(async () => {
  a = await baueAussteller();
  netz = haengeFetchAn(a);
  vergissVorrat();
  stand = await baueEinen({
    AUTH_MODE: "oidc",
    OIDC_ISSUER: AUSSTELLER,
    OIDC_CLIENT_ID: CLIENT_ID,
    OIDC_CLIENT_SECRET: "geheim",
    OIDC_REDIRECT_URI: RUECKWEG,
  });
});

afterEach(async () => {
  await stand.close();
  netz.zurueck();
  vergissVorrat();
});

/** Holt das Anlauf-Cookie aus einer Antwort, so wie ein Browser es zurückschicken würde. */
function anlaufCookie(kopf: string | string[] | undefined): string {
  const liste = Array.isArray(kopf) ? kopf : [kopf ?? ""];
  const treffer = liste.find((z) => z.startsWith("axon_connector_anlauf="));
  return (treffer ?? "").split(";")[0] ?? "";
}

describe("Im Hub-Betrieb", () => {
  it("nennt den Modus und weist die Passwortanmeldung ab", async () => {
    const modus = await stand.app.inject({ method: "GET", url: "/api/auth/modus" });
    expect(modus.json()).toEqual({ modus: "oidc" });

    const login = await stand.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { benutzer: "admin", passwort: "egal" },
    });
    expect(login.statusCode).toBe(400);
    expect(login.json<{ code: string }>().code).toBe("anmeldung-ueber-hub");
  });

  it("leitet zum Aussteller weiter, mit PKCE und einem Anlauf-Cookie", async () => {
    const antwort = await stand.app.inject({ method: "GET", url: "/api/auth/anmelden" });
    expect(antwort.statusCode).toBe(302);

    const ziel = new URL(antwort.headers.location as string);
    expect(ziel.origin + ziel.pathname).toBe(`${AUSSTELLER}/oauth/authorize`);
    expect(ziel.searchParams.get("client_id")).toBe(CLIENT_ID);
    expect(ziel.searchParams.get("redirect_uri")).toBe(RUECKWEG);
    expect(ziel.searchParams.get("response_type")).toBe("code");
    // S256, nicht `plain`: ohne den Abdruck wäre PKCE ein Feld ohne Wirkung.
    expect(ziel.searchParams.get("code_challenge_method")).toBe("S256");
    expect(ziel.searchParams.get("code_challenge")).toBeTruthy();
    expect(ziel.searchParams.get("scope")).toBe("openid email profile");

    const cookie = anlaufCookie(antwort.headers["set-cookie"]);
    expect(cookie).not.toBe("");
    // httpOnly und auf den Anmeldepfad begrenzt: er wird nirgends sonst gebraucht.
    const roh = String(antwort.headers["set-cookie"]);
    expect(roh).toContain("HttpOnly");
    expect(roh).toContain("Path=/api/auth");
  });
});

describe("Der Rückweg, wenn er schiefgeht", () => {
  const gruende: { name: string; url: string; erwartet: string }[] = [
    {
      name: "der Nutzer hat abgelehnt",
      url: "/api/auth/callback?error=access_denied",
      erwartet: "abgelehnt",
    },
    {
      name: "der Aussteller meldet einen anderen Fehler",
      url: "/api/auth/callback?error=server_error",
      erwartet: "hub",
    },
    {
      name: "der Code fehlt",
      url: "/api/auth/callback?state=irgendwas",
      erwartet: "unvollstaendig",
    },
    {
      name: "der state fehlt",
      url: "/api/auth/callback?code=irgendwas",
      erwartet: "unvollstaendig",
    },
    {
      name: "das Anlauf-Cookie fehlt",
      url: "/api/auth/callback?code=c&state=s",
      erwartet: "abgelaufen",
    },
  ];

  for (const fall of gruende) {
    it(`schickt auf die Maske zurück: ${fall.name}`, async () => {
      const antwort = await stand.app.inject({ method: "GET", url: fall.url });
      expect(antwort.statusCode).toBe(302);
      expect(antwort.headers.location).toBe(`/anmeldung?fehler=${fall.erwartet}`);
    });
  }

  it("weist ein Cookie mit gebrochener Signatur ab", async () => {
    const antwort = await stand.app.inject({
      method: "GET",
      url: "/api/auth/callback?code=c&state=s",
      cookies: { axon_connector_anlauf: "gefaelscht.unterschrift" },
    });
    expect(antwort.headers.location).toBe("/anmeldung?fehler=abgelaufen");
  });

  it("weist einen state ab, der nicht zum Anlauf gehört", async () => {
    /*
     * Ohne diese Prüfung könnte ein Fremder eine Anmeldung unterschieben: er startet einen
     * eigenen Anlauf, schickt dem Opfer den Rückweg, und dessen Browser meldet sich mit dem
     * fremden Konto an.
     */
    const hin = await stand.app.inject({ method: "GET", url: "/api/auth/anmelden" });
    const cookie = anlaufCookie(hin.headers["set-cookie"]);

    const antwort = await stand.app.inject({
      method: "GET",
      url: "/api/auth/callback?code=c&state=ein-fremder-state",
      headers: { cookie },
    });
    expect(antwort.headers.location).toBe("/anmeldung?fehler=state");
  });

  it("meldet einen gescheiterten Codetausch als token, ohne Einzelheiten in der Adresse", async () => {
    const hin = await stand.app.inject({ method: "GET", url: "/api/auth/anmelden" });
    const cookie = anlaufCookie(hin.headers["set-cookie"]);
    const state = new URL(hin.headers.location as string).searchParams.get("state") as string;

    // Der Aussteller lehnt den Code ab, wie bei einem abgelaufenen oder fremden Code.
    netz.zurueck();
    netz = haengeFetchAn(a, (url) =>
      url === a.entdeckung.token_endpoint
        ? new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 })
        : null,
    );

    const antwort = await stand.app.inject({
      method: "GET",
      url: `/api/auth/callback?code=falsch&state=${state}`,
      headers: { cookie },
    });
    expect(antwort.headers.location).toBe("/anmeldung?fehler=token");
    // Nichts vom Aussteller steht in der Adresse: der Grund gehört ins Protokoll.
    expect(antwort.headers.location).not.toContain("invalid_grant");
  });
});

describe("Der ganze Rückweg", () => {
  it("meldet an, legt einen Arbeitsbereich an, und derselbe Code gilt nur einmal", async () => {
    const hin = await stand.app.inject({ method: "GET", url: "/api/auth/anmelden" });
    const cookie = anlaufCookie(hin.headers["set-cookie"]);
    const ziel = new URL(hin.headers.location as string);
    const state = ziel.searchParams.get("state") as string;
    const nonce = ziel.searchParams.get("nonce") as string;

    const idToken = await a.signiere(a.ansprueche({ nonce }));
    /*
     * Der Aussteller loest einen Code **genau einmal** ein, wie jeder echte. Das ist wichtig
     * fuer den zweiten Teil dieser Pruefung.
     */
    let eingeloest = false;
    netz.zurueck();
    netz = haengeFetchAn(a, (url) => {
      if (url !== a.entdeckung.token_endpoint) return null;
      if (eingeloest) {
        return new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 });
      }
      eingeloest = true;
      return Response.json({ id_token: idToken });
    });

    const antwort = await stand.app.inject({
      method: "GET",
      url: `/api/auth/callback?code=guter-code&state=${state}`,
      headers: { cookie },
    });
    expect(antwort.statusCode).toBe(302);
    expect(antwort.headers.location).toBe("/konnektoren");

    // Die Sitzung trägt: `/me` antwortet mit dem Nutzer aus dem Token.
    const sitzung = String(antwort.headers["set-cookie"])
      .split(",")
      .map((z) => z.trim())
      .find((z) => z.startsWith("axon_connector_sitzung="))
      ?.split(";")[0] as string;
    const ich = await stand.app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { cookie: sitzung },
    });
    expect(ich.statusCode).toBe(200);
    expect(ich.json<{ benutzer: { name: string } }>().benutzer.name).toBe("Prüfer");

    /*
     * **Derselbe Rückweg ein zweites Mal meldet niemanden an.**
     *
     * Der Callback löscht das Anlauf-Cookie, bevor er irgendetwas prüft, aber das wirkt nur
     * in einem Browser: `inject` schickt es hier wieder mit. Was den Wiedereinsatz wirklich
     * verhindert, ist der Aussteller, der einen Code genau einmal einlöst. Diese Prüfung
     * hielt anfangs das Cookie für die Sperre; sie war grün, weil der Testaussteller
     * großzügiger war als ein echter. Gemessen wird jetzt das, was trägt.
     */
    const nochmal = await stand.app.inject({
      method: "GET",
      url: `/api/auth/callback?code=guter-code&state=${state}`,
      headers: { cookie },
    });
    expect(nochmal.headers.location).toBe("/anmeldung?fehler=token");
  });
});
