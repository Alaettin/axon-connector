import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyRequest } from "fastify";
import type { ServerEnv } from "../env.js";
import {
  baueAnmeldeadresse,
  neuerVerifizierer,
  neuerZufall,
  pruefeIdToken,
  tauscheCode,
  type Konfiguration,
} from "./oidc.js";
import { readSession } from "./session.js";

/**
 * Die gesamte Anmeldelogik liegt hinter diesem Interface, in genau dieser Datei.
 *
 * **Keine Route und kein Bauteil der Oberflaeche weiss, wie angemeldet wird.** Das
 * Interface hat zwei Spielarten, weil ein Formular und eine Umleitung mit Rueckweg nicht
 * in dieselbe Form passen:
 *
 *   passwort  Ein Benutzer, Zugangsdaten aus der .env, keine Benutzertabelle. Die
 *             Rueckfallebene, nicht aus Bequemlichkeit: geht am Hub etwas schief, ist die
 *             Verwaltung sonst fuer niemanden mehr erreichbar. Die oeffentliche
 *             Konnektor-API laeuft davon unberuehrt weiter, sie haengt am Schluessel.
 *   oidc      AXON Studio ist der Aussteller. Dieser Dienst haelt weiterhin sein eigenes
 *             Sitzungscookie; getauscht wird nur, **woher** die Identitaet kommt.
 */

export interface AuthUser {
  readonly id: string;
  readonly name: string;
}

/** Was ein Anmeldeversuch fuer die Dauer der Umleitung mitfuehren muss. */
export interface AnmeldeAnlauf {
  readonly adresse: string;
  readonly state: string;
  readonly verifizierer: string;
  readonly nonce: string;
}

interface Gemeinsam {
  getUserFromRequest(req: FastifyRequest): Promise<AuthUser | null>;
}

export interface PasswortProvider extends Gemeinsam {
  readonly art: "passwort";
  verifyCredentials(user: string, password: string): Promise<AuthUser | null>;
}

export interface OidcProvider extends Gemeinsam {
  readonly art: "oidc";
  beginneAnmeldung(): Promise<AnmeldeAnlauf>;
  schliesseAnmeldung(
    code: string,
    verifizierer: string,
    nonce: string,
  ): Promise<{ benutzer: AuthUser; zugriffstoken: string | null }>;
}

export type AuthProvider = PasswortProvider | OidcProvider;

/**
 * `timingSafeEqual` verlangt gleich lange Puffer und wirft sonst. Ein zu kurzes Passwort
 * gaebe damit einen 500er statt eines 401. Beide Seiten laufen deshalb vorher durch
 * sha256, das ergibt immer 32 Bytes.
 */
function equalsConstantTime(a: string, b: string): boolean {
  const left = createHash("sha256").update(a, "utf8").digest();
  const right = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(left, right);
}

/** Ein Benutzer, Zugangsdaten aus der .env, keine Benutzertabelle. */
export class EnvAuthProvider implements PasswortProvider {
  readonly art = "passwort" as const;

  constructor(private readonly env: ServerEnv) {}

  private get user(): AuthUser {
    return { id: "einzelbenutzer", name: this.env.authUsername };
  }

  verifyCredentials(user: string, password: string): Promise<AuthUser | null> {
    // Beide Vergleiche immer ausfuehren, nicht kurzschliessen: sonst verraet die Laufzeit,
    // ob der Benutzername stimmte.
    const userOk = equalsConstantTime(user, this.env.authUsername);
    const passwordOk = equalsConstantTime(password, this.env.authPassword);
    return Promise.resolve(userOk && passwordOk ? this.user : null);
  }

  getUserFromRequest(req: FastifyRequest): Promise<AuthUser | null> {
    const session = readSession(req);
    if (session === null) return Promise.resolve(null);
    return Promise.resolve(session.sub === this.user.id ? this.user : null);
  }
}

/**
 * AXON Studio als Aussteller.
 *
 * `getUserFromRequest` fragt **nicht** beim Hub nach. Die Sitzung ist das eigene signierte
 * Cookie; das ID-Token wird einmal beim Anmelden geprueft und danach nicht mehr gebraucht.
 * Die Folge gehoert benannt: nimmt der Hub einem Nutzer die Freischaltung, wirkt das erst,
 * wenn dessen Sitzung hier ablaeuft. Eine Nachfrage bei jedem Aufruf waere die Alternative
 * und kostete einen Netzaufruf je Anfrage. Bis das entschieden ist, gilt die kurze
 * Antwort: der Hub entscheidet, wer **hereinkommt**, nicht im Minutentakt, wer drinnen
 * bleibt.
 *
 * Was hier ebenfalls **nicht** passiert: Rolle und Freischaltung aus dem ID-Token lesen.
 * Sie stehen nicht darin, sie liegen in `profiles` und `user_tool_access` beim Hub.
 */
export class OidcAuthProvider implements OidcProvider {
  readonly art = "oidc" as const;

  constructor(private readonly konf: Konfiguration) {}

  async beginneAnmeldung(): Promise<AnmeldeAnlauf> {
    const { verifizierer, abdruck } = neuerVerifizierer();
    const state = neuerZufall();
    const nonce = neuerZufall();
    const adresse = await baueAnmeldeadresse(this.konf, state, abdruck, nonce);
    return { adresse, state, verifizierer, nonce };
  }

  async schliesseAnmeldung(
    code: string,
    verifizierer: string,
    nonce: string,
  ): Promise<{ benutzer: AuthUser; zugriffstoken: string | null }> {
    const { idToken, zugriffstoken } = await tauscheCode(this.konf, code, verifizierer);
    const anspruch = await pruefeIdToken(this.konf, idToken, nonce);
    return {
      benutzer: {
        id: anspruch.sub,
        // Der Anzeigename, mit absteigender Genauigkeit. Die Kennung ist der letzte Ausweg,
        // aber besser als ein leeres Feld in der Kopfzeile.
        name: anspruch.name ?? anspruch.email ?? anspruch.sub,
      },
      zugriffstoken,
    };
  }

  getUserFromRequest(req: FastifyRequest): Promise<AuthUser | null> {
    const session = readSession(req);
    if (session === null) return Promise.resolve(null);
    return Promise.resolve({ id: session.sub, name: session.name ?? session.sub });
  }
}
