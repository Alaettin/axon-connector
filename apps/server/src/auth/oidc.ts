import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
// `JsonWebKey` steht global nur in lib.dom, und die hat der Server nicht. Node fuehrt den
// Typ unter `webcrypto`, nicht auf der obersten Ebene des Moduls.
import type { webcrypto } from "node:crypto";

/**
 * Der OpenID-Connect-Teil: Entdeckung, Codetausch und Pruefung des ID-Tokens.
 *
 * Uebernommen aus dem AXON Editor, wo dieser Weg ausgeliefert und geprueft ist. Nicht neu
 * entworfen: es ist die eine Schicht, in der ein Fehler alles betrifft.
 *
 * **Ohne neue Abhaengigkeit.** Node bringt `crypto.subtle` mit, und mehr braucht die
 * Pruefung einer ES256-Signatur nicht. Eine Bibliothek fuer JOSE waere ein grosses Paket
 * fuer dreissig Zeilen.
 *
 * Der Aussteller ist AXON Studio. Er signiert mit ES256; das ist keine Annahme, es steht
 * in seinem JWKS und wird unten am `kid` festgemacht.
 */

/** Was die Entdeckung liefert, soweit es hier gebraucht wird. */
interface Entdeckung {
  readonly issuer: string;
  readonly authorization_endpoint: string;
  readonly token_endpoint: string;
  readonly jwks_uri: string;
}

interface Jwk {
  readonly kid: string;
  readonly alg?: string;
  readonly kty: string;
  readonly crv?: string;
  readonly x?: string;
  readonly y?: string;
  readonly n?: string;
  readonly e?: string;
}

/** Die Ansprueche, die uns interessieren. */
export interface IdToken {
  readonly iss: string;
  readonly aud: string | readonly string[];
  readonly azp?: string;
  readonly sub: string;
  readonly exp: number;
  readonly iat: number;
  readonly nonce?: string;
  readonly email?: string;
  readonly name?: string;
}

export class OidcFehler extends Error {}

/**
 * Entdeckung und JWKS werden gemerkt.
 *
 * Nicht aus Sparsamkeit: ohne das holte **jede** Anmeldung zwei Dokumente vom Hub, und
 * faellt er kurz aus, kommt niemand mehr herein, obwohl sich an den Schluesseln nichts
 * geaendert hat. Die Frist ist kurz genug, dass ein Schluesselwechsel binnen einer Stunde
 * ankommt.
 */
const GEDAECHTNIS_MS = 60 * 60 * 1000;

let entdeckung: { wert: Entdeckung; bis: number } | null = null;
let schluessel: { wert: Jwk[]; bis: number } | null = null;

async function holeJson(url: string): Promise<unknown> {
  const antwort = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!antwort.ok) throw new OidcFehler(`${url} antwortete mit ${String(antwort.status)}.`);
  return await antwort.json();
}

export async function holeEntdeckung(aussteller: string): Promise<Entdeckung> {
  if (entdeckung && entdeckung.bis > Date.now()) return entdeckung.wert;
  const erwartet = aussteller.replace(/\/$/, "");
  // Der OIDC-Pfad, nicht der OAuth-Pfad: nur er nennt das jwks_uri verlaesslich.
  const wert = (await holeJson(`${erwartet}/.well-known/openid-configuration`)) as Entdeckung;
  if (!wert.token_endpoint || !wert.jwks_uri || !wert.authorization_endpoint) {
    throw new OidcFehler("Die Entdeckung des Ausstellers ist unvollstaendig.");
  }
  /*
   * Der `issuer` des Dokuments muss der konfigurierte sein. Sonst prueft der Token spaeter
   * seinen `iss` gegen einen Wert, den das Dokument selbst bestimmt, und ein
   * untergeschobenes Entdeckungsdokument koennte den Aussteller frei erklaeren.
   */
  if (wert.issuer.replace(/\/$/, "") !== erwartet) {
    throw new OidcFehler(
      `Der issuer der Entdeckung (${wert.issuer}) ist nicht der konfigurierte (${erwartet}).`,
    );
  }
  /*
   * Alle Endpunkte muessen https sein, das Client-Geheimnis geht per Basic-Auth an
   * token_endpoint. Ein manipuliertes Dokument leitete es sonst im Klartext um.
   */
  for (const punkt of [wert.authorization_endpoint, wert.token_endpoint, wert.jwks_uri]) {
    if (!punkt.startsWith("https://")) {
      throw new OidcFehler(`Ein Endpunkt der Entdeckung ist nicht https: ${punkt}.`);
    }
  }
  entdeckung = { wert, bis: Date.now() + GEDAECHTNIS_MS };
  return wert;
}

async function holeSchluessel(jwksUri: string, kid: string): Promise<Jwk> {
  if (!schluessel || schluessel.bis <= Date.now()) {
    const { keys } = (await holeJson(jwksUri)) as { keys: Jwk[] };
    schluessel = { wert: keys, bis: Date.now() + GEDAECHTNIS_MS };
  }
  const treffer = schluessel.wert.find((k) => k.kid === kid);
  if (treffer) return treffer;

  /*
   * Unbekanntes kid heisst meistens: der Aussteller hat gewechselt und unser Vorrat ist
   * alt. Einmal neu holen, aber nur einmal: sonst waere ein erfundenes kid eine Einladung,
   * den Hub im Takt der Anfragen zu befragen.
   */
  const { keys } = (await holeJson(jwksUri)) as { keys: Jwk[] };
  schluessel = { wert: keys, bis: Date.now() + GEDAECHTNIS_MS };
  const zweiter = schluessel.wert.find((k) => k.kid === kid);
  if (!zweiter) throw new OidcFehler(`Kein Schluessel mit der Kennung ${kid} im JWKS.`);
  return zweiter;
}

/** PKCE: ein Verifizierer und sein Abdruck. */
export function neuerVerifizierer(): { verifizierer: string; abdruck: string } {
  const verifizierer = randomBytes(32).toString("base64url");
  const abdruck = createHash("sha256").update(verifizierer).digest("base64url");
  return { verifizierer, abdruck };
}

export function neuerZufall(): string {
  return randomBytes(16).toString("base64url");
}

/** Zeitunabhaengiger Vergleich fuer `state` und `nonce`. */
export function gleich(a: string, b: string): boolean {
  const links = createHash("sha256").update(a, "utf8").digest();
  const rechts = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(links, rechts);
}

export interface Konfiguration {
  readonly aussteller: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly rueckweg: string;
}

export async function baueAnmeldeadresse(
  konf: Konfiguration,
  state: string,
  abdruck: string,
  nonce: string,
): Promise<string> {
  const { authorization_endpoint } = await holeEntdeckung(konf.aussteller);
  const felder = new URLSearchParams({
    client_id: konf.clientId,
    redirect_uri: konf.rueckweg,
    response_type: "code",
    // Genau diese drei. Der Aussteller kennt nur `openid`, `profile`, `email`, `phone` und
    // `offline_access`; ein eigener Scope wird mit `unsupported scope` abgewiesen.
    scope: "openid email profile",
    code_challenge: abdruck,
    code_challenge_method: "S256",
    state,
    nonce,
  });
  return `${authorization_endpoint}?${felder.toString()}`;
}

/**
 * Codetausch, **vertraulich**: die Zugangsdaten des Clients gehen als Basic-Auth mit, und
 * das geschieht hier im Server. Das Token verlaesst ihn nie, der Browser behaelt sein
 * httpOnly-Sitzungscookie. Ein oeffentlicher Client legte das Token in den Browser und
 * waere gegenueber einem Passwort ein Rueckschritt, kein Fortschritt.
 *
 * Basic und nicht `client_secret_post`: der Aufnahme-Assistent des Hubs vergibt
 * `client_secret_basic` fuer die Umgebungen `produktion`, `test` und `lokal`.
 */
export async function tauscheCode(
  konf: Konfiguration,
  code: string,
  verifizierer: string,
): Promise<{ idToken: string; zugriffstoken: string | null }> {
  const { token_endpoint } = await holeEntdeckung(konf.aussteller);
  const basic = Buffer.from(`${konf.clientId}:${konf.clientSecret}`).toString("base64");

  const antwort = await fetch(token_endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${basic}`,
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: konf.rueckweg,
      code_verifier: verifizierer,
    }),
    signal: AbortSignal.timeout(15_000),
  });

  const rumpf = (await antwort.json()) as {
    id_token?: string;
    access_token?: string;
    error_description?: string;
  };
  if (!antwort.ok || !rumpf.id_token) {
    throw new OidcFehler(
      rumpf.error_description ?? `Codetausch scheiterte (${String(antwort.status)}).`,
    );
  }
  /*
   * Das Zugriffstoken kommt mit, weil dieser Dienst den Hub **einmal** fragt, wozu der
   * Angemeldete gehoert (`services/organisationen.ts`). Es bleibt im Server, wie das
   * ID-Token auch, und wird nirgends gespeichert: gebraucht wird es genau in dem Moment,
   * in dem die Anmeldung abgeschlossen wird.
   *
   * Fehlt es, ist das kein Grund, die Anmeldung abzubrechen. Ohne die Nachfrage bleibt es
   * bei den Arbeitsbereichen, die der Nutzer schon hat.
   */
  return { idToken: rumpf.id_token, zugriffstoken: rumpf.access_token ?? null };
}

function base64urlZuJson(teil: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(teil, "base64url").toString("utf8")) as Record<string, unknown>;
}

/**
 * Prueft ein JWT des Ausstellers: Signatur, `iss`, `exp`, `iat`. Mehr nicht.
 *
 * Die Reihenfolge ist Absicht. Erst die Signatur, dann der Inhalt: alles andere hiesse,
 * Anspruechen zu glauben, die noch niemand beglaubigt hat.
 */
export async function pruefeJwt(
  aussteller: string,
  token: string,
): Promise<Record<string, unknown>> {
  const teile = token.split(".");
  if (teile.length !== 3) throw new OidcFehler("Das Token hat nicht drei Teile.");
  const [kopfTeil, nutzlastTeil, signaturTeil] = teile as [string, string, string];

  const kopf = base64urlZuJson(kopfTeil) as { alg?: string; kid?: string };
  if (!kopf.kid) throw new OidcFehler("Dem Token fehlt die Schluesselkennung.");
  /*
   * `alg` wird **fest gesetzt und nicht aus dem Kopf uebernommen**. HS256 waere
   * symmetrisch: der Aussteller und wir teilten dann ein Geheimnis, und jeder, der es hat,
   * koennte Token erfinden. Supabase fuehrt HS256 in seinen Metadaten mit, der Hub steht
   * aber auf ES256.
   */
  if (kopf.alg !== "ES256" && kopf.alg !== "RS256") {
    throw new OidcFehler(`Unerwartetes Signaturverfahren: ${String(kopf.alg)}.`);
  }

  const { jwks_uri, issuer } = await holeEntdeckung(aussteller);
  const jwk = await holeSchluessel(jwks_uri, kopf.kid);

  const istEc = kopf.alg === "ES256";
  const schluesselObjekt = await crypto.subtle.importKey(
    "jwk",
    jwk as webcrypto.JsonWebKey,
    istEc
      ? { name: "ECDSA", namedCurve: "P-256" }
      : { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );

  const gueltig = await crypto.subtle.verify(
    istEc ? { name: "ECDSA", hash: "SHA-256" } : { name: "RSASSA-PKCS1-v1_5" },
    schluesselObjekt,
    Buffer.from(signaturTeil, "base64url"),
    Buffer.from(`${kopfTeil}.${nutzlastTeil}`),
  );
  if (!gueltig) throw new OidcFehler("Die Signatur des Tokens stimmt nicht.");

  const nutzlast = base64urlZuJson(nutzlastTeil);

  if (nutzlast["iss"] !== issuer) {
    throw new OidcFehler(`Fremder Aussteller: ${String(nutzlast["iss"])}.`);
  }
  // Eine Minute Nachsicht fuer auseinanderlaufende Uhren, mehr nicht.
  const jetzt = Math.floor(Date.now() / 1000);
  const exp = nutzlast["exp"];
  const iat = nutzlast["iat"];
  if (typeof exp !== "number" || exp + 60 < jetzt) {
    throw new OidcFehler("Das Token ist abgelaufen.");
  }
  if (typeof iat === "number" && iat - 60 > jetzt) {
    throw new OidcFehler("Das Token stammt aus der Zukunft.");
  }
  return nutzlast;
}

/** Prueft das ID-Token vollstaendig: Signatur, Aussteller, Empfaenger, Ablauf und `nonce`. */
export async function pruefeIdToken(
  konf: Konfiguration,
  idToken: string,
  nonce: string,
): Promise<IdToken> {
  const nutzlast = (await pruefeJwt(konf.aussteller, idToken)) as unknown as IdToken;

  const empfaenger = Array.isArray(nutzlast.aud) ? nutzlast.aud : [nutzlast.aud];
  if (!empfaenger.includes(konf.clientId)) {
    throw new OidcFehler("Das ID-Token ist nicht fuer diesen Client ausgestellt.");
  }
  /*
   * Bei mehreren Empfaengern verlangt OIDC Core 3.1.3.7 ein `azp`, das genau dieser Client
   * ist. Ohne die Pruefung wuerde ein Token akzeptiert, das fuer uns **und** einen anderen
   * Client ausgestellt wurde.
   */
  if (empfaenger.length > 1 && nutzlast.azp !== konf.clientId) {
    throw new OidcFehler("Das ID-Token nennt einen anderen berechtigten Client (azp).");
  }
  if (!nutzlast.nonce || !gleich(nutzlast.nonce, nonce)) {
    // Ohne diese Pruefung koennte ein aufgefangenes Token ein zweites Mal eingeloest
    // werden. Der nonce bindet es an genau diesen Anmeldeversuch.
    throw new OidcFehler("Der nonce des ID-Tokens gehoert nicht zu diesem Anmeldeversuch.");
  }
  if (!nutzlast.sub) throw new OidcFehler("Dem ID-Token fehlt die Kennung des Nutzers.");

  return nutzlast;
}

/** Nur fuer Tests: den Vorrat leeren, damit ein Lauf den naechsten nicht beeinflusst. */
export function vergissVorrat(): void {
  entdeckung = null;
  schluessel = null;
}
