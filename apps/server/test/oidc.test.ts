import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { holeEntdeckung, pruefeIdToken, pruefeJwt, vergissVorrat } from "../src/auth/oidc.js";
import {
  AUSSTELLER,
  CLIENT_ID,
  KID,
  baueAussteller,
  haengeFetchAn,
  type Testaussteller,
} from "./helpers/aussteller.js";

/**
 * Die Prüfung des ID-Tokens.
 *
 * **Die eine Schicht, in der ein Fehler alles betrifft.** Wer hier durchkommt, ist
 * angemeldet, und zwar als wer er will. Bis zum 12.08.2026 gab es dafür keinen einzigen
 * Test; die Absicherung war ein Kommentar über die Herkunft der Datei. Eine kopierte Datei
 * driftet, und ein Anmeldeweg, der nur woanders geprüft ist, ist hier ungeprüft.
 *
 * Gemessen wird gegen einen Aussteller im Prozess, siehe `helpers/aussteller.ts`.
 */

let a: Testaussteller;
let netz: ReturnType<typeof haengeFetchAn>;

beforeEach(async () => {
  a = await baueAussteller();
  netz = haengeFetchAn(a);
  // Entdeckung und JWKS liegen als Modulzustand eine Stunde lang; ohne das Vergessen
  // arbeitete der zweite Test mit dem Schlüssel des ersten.
  vergissVorrat();
});

afterEach(() => {
  netz.zurueck();
  vergissVorrat();
});

const konfiguration = {
  aussteller: AUSSTELLER,
  clientId: CLIENT_ID,
  clientSecret: "",
  rueckweg: "",
};

describe("Entdeckung", () => {
  it("nimmt ein stimmiges Dokument an", async () => {
    const e = await holeEntdeckung(AUSSTELLER);
    expect(e.token_endpoint).toBe(`${AUSSTELLER}/oauth/token`);
  });

  it("weist ein Dokument zurück, das einen fremden issuer nennt", async () => {
    /*
     * Sonst bestimmte das Dokument selbst, gegen welchen `iss` der Token später geprüft
     * wird. Ein untergeschobenes Dokument dürfte den Aussteller dann frei erklären.
     */
    netz.zurueck();
    netz = haengeFetchAn(
      { ...a, entdeckung: { ...a.entdeckung, issuer: "https://woanders.invalid/auth/v1" } },
      () => null,
    );
    await expect(holeEntdeckung(AUSSTELLER)).rejects.toThrow(/issuer/);
  });

  it("weist einen Endpunkt zurück, der nicht https ist", async () => {
    // Das Client-Geheimnis geht per Basic-Auth an den token_endpoint. Über http ginge es
    // im Klartext hinaus.
    netz.zurueck();
    netz = haengeFetchAn({
      ...a,
      entdeckung: { ...a.entdeckung, token_endpoint: "http://aussteller.pruefstand.invalid/t" },
    });
    await expect(holeEntdeckung(AUSSTELLER)).rejects.toThrow(/nicht https/);
  });

  it("weist ein unvollständiges Dokument zurück", async () => {
    netz.zurueck();
    netz = haengeFetchAn({
      ...a,
      entdeckung: { issuer: AUSSTELLER, authorization_endpoint: `${AUSSTELLER}/a` },
    });
    await expect(holeEntdeckung(AUSSTELLER)).rejects.toThrow(/unvollstaendig/);
  });
});

describe("Signatur und Kopf", () => {
  it("lässt ein gültiges Token durch", async () => {
    const token = await a.signiere(a.ansprueche());
    const geprueft = await pruefeJwt(AUSSTELLER, token);
    expect(geprueft.sub).toBe("11111111-2222-3333-4444-555555555555");
  });

  it("weist eine fremde Signatur zurück", async () => {
    // Derselbe Kopf, dasselbe kid, ein anderes Schlüsselpaar.
    const fremd = await baueAussteller();
    const token = await fremd.signiere(fremd.ansprueche());
    await expect(pruefeJwt(AUSSTELLER, token)).rejects.toThrow(/Signatur/i);
  });

  it("weist HS256 zurück, auch wenn die Signatur dazu passt", async () => {
    /*
     * Die klassische Verwechslung: der Angreifer signiert symmetrisch mit dem **öffentlichen**
     * Schlüssel als Geheimnis. Wer `alg` aus dem Kopf übernimmt, prüft dann gegen etwas, das
     * jeder kennt. Deshalb eine feste Liste, kein Übernehmen.
     */
    const token = await a.signiere(a.ansprueche(), { alg: "HS256" });
    await expect(pruefeJwt(AUSSTELLER, token)).rejects.toThrow(/alg|HS256/i);
  });

  it("weist ein Token ohne kid zurück", async () => {
    const token = await a.signiere(a.ansprueche(), { kid: undefined });
    await expect(pruefeJwt(AUSSTELLER, token)).rejects.toThrow(/Schluesselkennung/);
  });

  it("weist etwas zurück, das kein Token ist", async () => {
    await expect(pruefeJwt(AUSSTELLER, "kein.token")).rejects.toThrow();
  });

  it("lädt bei unbekanntem kid genau einmal nach", async () => {
    /*
     * Ein erfundenes `kid` wäre sonst eine Einladung, den Aussteller im Takt der Anfragen
     * zu befragen. Die Zahl ist der ganze Beleg: zwei Aufrufe, nicht drei, nicht bei jedem
     * Versuch neu.
     */
    const token = await a.signiere(a.ansprueche(), { kid: "gibt-es-nicht" });
    await expect(pruefeJwt(AUSSTELLER, token)).rejects.toThrow(/gibt-es-nicht/);
    expect(netz.jwksAufrufe()).toBe(2);

    await expect(pruefeJwt(AUSSTELLER, token)).rejects.toThrow();
    // Der zweite Versuch holt wieder genau einmal nach, nicht unbegrenzt.
    expect(netz.jwksAufrufe()).toBe(3);
  });
});

describe("Ansprüche", () => {
  const mitNonce = "n-0S6_WzA2Mj";

  it("nimmt ein Token mit passendem aud und nonce an", async () => {
    const token = await a.signiere(a.ansprueche({ nonce: mitNonce }));
    const geprueft = await pruefeIdToken(konfiguration, token, mitNonce);
    expect(geprueft.email).toBe("pruefer@beispiel.invalid");
  });

  it("weist ein Token mit fremdem iss zurück", async () => {
    const token = await a.signiere(a.ansprueche({ iss: "https://woanders.invalid/auth/v1" }));
    await expect(pruefeJwt(AUSSTELLER, token)).rejects.toThrow(/Fremder Aussteller/);
  });

  it("weist ein Token zurück, dessen aud uns nicht nennt", async () => {
    const token = await a.signiere(a.ansprueche({ aud: "ein-anderer-client", nonce: mitNonce }));
    await expect(pruefeIdToken(konfiguration, token, mitNonce)).rejects.toThrow(
      /nicht fuer diesen Client/,
    );
  });

  it("verlangt bei mehreren aud ein azp, das uns nennt", async () => {
    // OIDC Core 3.1.3.7: mehrere Empfänger sind erlaubt, dann muss azp sagen, für wen es
    // ausgestellt wurde. Ohne die Prüfung ließe sich ein Token für einen anderen Client
    // hier einlösen, solange wir irgendwo in der Liste stehen.
    const ohneAzp = await a.signiere(
      a.ansprueche({ aud: [CLIENT_ID, "noch-einer"], nonce: mitNonce }),
    );
    await expect(pruefeIdToken(konfiguration, ohneAzp, mitNonce)).rejects.toThrow(/azp/i);

    const falschesAzp = await a.signiere(
      a.ansprueche({ aud: [CLIENT_ID, "noch-einer"], azp: "noch-einer", nonce: mitNonce }),
    );
    await expect(pruefeIdToken(konfiguration, falschesAzp, mitNonce)).rejects.toThrow(/azp/i);

    const richtig = await a.signiere(
      a.ansprueche({ aud: [CLIENT_ID, "noch-einer"], azp: CLIENT_ID, nonce: mitNonce }),
    );
    await expect(pruefeIdToken(konfiguration, richtig, mitNonce)).resolves.toBeTruthy();
  });

  it("weist einen falschen und einen fehlenden nonce zurück", async () => {
    const falsch = await a.signiere(a.ansprueche({ nonce: "etwas-anderes" }));
    await expect(pruefeIdToken(konfiguration, falsch, mitNonce)).rejects.toThrow(/nonce/i);

    const ohne = await a.signiere(a.ansprueche());
    await expect(pruefeIdToken(konfiguration, ohne, mitNonce)).rejects.toThrow(/nonce/i);
  });

  it("weist ein abgelaufenes Token zurück, lässt aber die Toleranz gelten", async () => {
    const jetzt = Math.floor(Date.now() / 1000);
    const abgelaufen = await a.signiere(a.ansprueche({ exp: jetzt - 120 }));
    await expect(pruefeJwt(AUSSTELLER, abgelaufen)).rejects.toThrow(/abgelaufen|exp/i);

    // 60 Sekunden Toleranz gegen auseinanderlaufende Uhren, siehe oidc.ts.
    const knapp = await a.signiere(a.ansprueche({ exp: jetzt - 30 }));
    await expect(pruefeJwt(AUSSTELLER, knapp)).resolves.toBeTruthy();
  });

  it("weist ein Token zurück, das aus der Zukunft stammt", async () => {
    const jetzt = Math.floor(Date.now() / 1000);
    const token = await a.signiere(a.ansprueche({ iat: jetzt + 600 }));
    await expect(pruefeJwt(AUSSTELLER, token)).rejects.toThrow(/iat|Zukunft/i);
  });

  it("weist ein Token ohne sub zurück", async () => {
    // Ohne `sub` gibt es keine Nutzerkennung, und daran hängt der ganze Arbeitsbereich.
    const token = await a.signiere(a.ansprueche({ sub: undefined, nonce: mitNonce }));
    await expect(pruefeIdToken(konfiguration, token, mitNonce)).rejects.toThrow(
      /Kennung des Nutzers/,
    );
  });
});

describe("Der Vorrat", () => {
  it("holt die Entdeckung nur einmal, solange sie gilt", async () => {
    let entdeckungen = 0;
    netz.zurueck();
    netz = haengeFetchAn(a, (url) => {
      if (url.endsWith("/.well-known/openid-configuration")) {
        entdeckungen += 1;
        return Response.json(a.entdeckung);
      }
      return null;
    });

    await holeEntdeckung(AUSSTELLER);
    await holeEntdeckung(AUSSTELLER);
    expect(entdeckungen).toBe(1);

    // Und nach dem Vergessen wieder: sonst käme ein Schlüsselwechsel nie an.
    vergissVorrat();
    await holeEntdeckung(AUSSTELLER);
    expect(entdeckungen).toBe(2);
  });

  it("kennt das kid des Ausstellers", () => {
    expect(a.jwk.kid).toBe(KID);
  });
});
