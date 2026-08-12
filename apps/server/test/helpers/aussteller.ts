import { webcrypto } from "node:crypto";

/**
 * Ein Aussteller im Prozess: eigenes Schlüsselpaar, echtes JWKS, echt signierte Tokens.
 *
 * **Warum kein Testserver, sondern ein Stub auf `fetch`:** `oidc.ts` verlangt, dass alle drei
 * Endpunkte der Entdeckung `https://` sind. Ein Server auf `http://localhost` fiele durch
 * genau die Prüfung, die hier gemessen werden soll, und ein Zertifikat für einen Testlauf
 * aufzusetzen hieße, den Aufbau zum Gegenstand zu machen. So tragen die Antworten
 * https-Adressen, und **jede** Prüfung in `oidc.ts` läuft echt: Signatur, `alg`-Auswahl,
 * `iss`, `aud`, `azp`, `nonce`, `exp`, `iat`.
 *
 * Signiert wird mit ES256, wie AXON Studio.
 */

export const AUSSTELLER = "https://aussteller.pruefstand.invalid/auth/v1";
export const CLIENT_ID = "pruef-client";
export const KID = "pruef-schluessel-1";

const b64url = (daten: ArrayBuffer | Uint8Array): string =>
  Buffer.from(daten instanceof Uint8Array ? daten : new Uint8Array(daten)).toString("base64url");

export interface Testaussteller {
  /** Das Entdeckungsdokument, wie der Aussteller es ausliefern würde. */
  entdeckung: Record<string, unknown>;
  /** Der öffentliche Schlüssel als JWKS-Eintrag, mit `kid`. */
  jwk: Record<string, unknown>;
  /** Signiert einen Anspruchssatz. `kopf` überschreibt Teile des JOSE-Kopfes. */
  signiere: (ansprueche: Record<string, unknown>, kopf?: Record<string, unknown>) => Promise<string>;
  /** Ein vollständiger, gültiger Anspruchssatz. Einzelne Felder überschreiben. */
  ansprueche: (teil?: Record<string, unknown>) => Record<string, unknown>;
}

export async function baueAussteller(kid = KID): Promise<Testaussteller> {
  const paar = (await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as webcrypto.CryptoKeyPair;

  const oeffentlich = (await webcrypto.subtle.exportKey("jwk", paar.publicKey)) as {
    kty: string;
    crv: string;
    x: string;
    y: string;
  };

  return {
    entdeckung: {
      issuer: AUSSTELLER,
      authorization_endpoint: `${AUSSTELLER}/oauth/authorize`,
      token_endpoint: `${AUSSTELLER}/oauth/token`,
      jwks_uri: `${AUSSTELLER}/.well-known/jwks.json`,
    },
    jwk: { kid, alg: "ES256", use: "sig", ...oeffentlich },
    signiere: async (ansprueche, kopf = {}) => {
      const j = (o: unknown) => b64url(Buffer.from(JSON.stringify(o)));
      const kopfTeil = j({ alg: "ES256", typ: "JWT", kid, ...kopf });
      const rumpfTeil = j(ansprueche);
      const unterschrift = await webcrypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        paar.privateKey,
        Buffer.from(`${kopfTeil}.${rumpfTeil}`),
      );
      return `${kopfTeil}.${rumpfTeil}.${b64url(unterschrift)}`;
    },
    ansprueche: (teil = {}) => {
      const jetzt = Math.floor(Date.now() / 1000);
      return {
        iss: AUSSTELLER,
        aud: CLIENT_ID,
        sub: "11111111-2222-3333-4444-555555555555",
        exp: jetzt + 300,
        iat: jetzt,
        email: "pruefer@beispiel.invalid",
        name: "Prüfer",
        ...teil,
      };
    },
  };
}

/**
 * Hängt `fetch` an den Testaussteller.
 *
 * Gibt einen Zähler zurück: an ihm wird gemessen, dass ein unbekanntes `kid` das JWKS
 * **genau einmal** nachlädt und nicht bei jeder Anfrage. Ohne diese Zahl ließe sich die
 * Sperre gegen ein erfundenes `kid` nicht belegen.
 */
export function haengeFetchAn(
  aussteller: Testaussteller,
  zusatz: (url: string) => Response | null = () => null,
): { jwksAufrufe: () => number; zurueck: () => void } {
  const echt = globalThis.fetch;
  let jwks = 0;

  globalThis.fetch = ((eingabe: unknown) => {
    const url = typeof eingabe === "string" ? eingabe : String(eingabe);

    const eigene = zusatz(url);
    if (eigene !== null) return Promise.resolve(eigene);

    if (url === `${AUSSTELLER}/.well-known/openid-configuration`) {
      return Promise.resolve(Response.json(aussteller.entdeckung));
    }
    if (url === aussteller.entdeckung.jwks_uri) {
      jwks += 1;
      return Promise.resolve(Response.json({ keys: [aussteller.jwk] }));
    }
    return Promise.resolve(new Response("nicht gefunden", { status: 404 }));
  }) as typeof fetch;

  return {
    jwksAufrufe: () => jwks,
    zurueck: () => {
      globalThis.fetch = echt;
    },
  };
}
