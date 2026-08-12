import { resolve } from "node:path";

/**
 * Konfiguration aus der Umgebung, einmal gelesen und geprueft.
 *
 * Fehlt ein Pflichtwert, bricht der **Start** ab, nicht der erste Anmeldeversuch. Ein
 * Server, der mit leerem SESSION_SECRET laeuft, signiert Sitzungen mit nichts und faellt
 * erst auf, wenn jemand das Cookie faelscht.
 */

export interface ServerEnv {
  readonly port: number;
  readonly host: string;
  readonly logLevel: string;
  readonly production: boolean;
  /** Wurzel fuer Steuer-DB, Mandanten-DBs und Ablage. */
  readonly dataDir: string;
  /** Die eine Steuer-DB. */
  readonly steuerDbPfad: string;
  /** Ordner mit einer SQLite-Datei je Mandant. */
  readonly mandantenDir: string;
  /** Ordner der inhaltsadressierten Ablage. */
  readonly ablageDir: string;
  /**
   * Woher die Identitaet kommt.
   *
   * `passwort` ist die Rueckfallebene: geht am Hub etwas schief, ist die Verwaltung sonst
   * fuer niemanden mehr erreichbar. Die oeffentliche Konnektor-API ist davon unberuehrt,
   * sie haengt am Schluessel in der Adresse.
   */
  readonly authModus: "passwort" | "oidc";
  readonly authUsername: string;
  readonly authPassword: string;
  /** Nur bei `authModus === "oidc"` gesetzt. */
  readonly oidc: {
    readonly aussteller: string;
    readonly clientId: string;
    readonly clientSecret: string;
    readonly rueckweg: string;
  } | null;
  readonly sessionSecret: string;
  readonly sessionTtlMs: number;
  readonly maxUploadBytes: number;
  /**
   * Ab dieser Groesse liegt eine Datei in der Ablage statt in der Mandanten-DB.
   *
   * SQLite ist bei Datensaetzen unter etwa 100 KB schneller als das Dateisystem, darueber
   * verliert es, und diese Grenze verlaeuft mitten durch unseren Bestand: Vorschaubild
   * 8 KB, Datenblatt 2 MB, CAD-Zeichnung 40 MB. 64 KB ist der gewaehlte Wert und **eine
   * benannte Konstante, keine Glaubensfrage**: er wird an echten Kundendaten nachgemessen.
   */
  readonly ablageSchwelleBytes: number;
  /**
   * Die oeffentliche Basis-Adresse ohne abschliessenden Schraegstrich, oder `null`.
   *
   * Sie schlaegt den `Host`-Kopf, denn der kommt vom Klienten und ist damit Nutzerdaten.
   * Ein untergeschobener Aufruf bekaeme sonst Adressen auf eine fremde Domain angezeigt,
   * und genau diese Adresse traegt spaeter den Schluessel eines Konnektors.
   */
  readonly publicBaseUrl: string | null;
}

export class ConfigError extends Error {}

function required(name: string, value: string | undefined): string {
  if (value === undefined || value.trim() === "") {
    throw new ConfigError(
      `${name} fehlt. Ohne diesen Wert startet der Server nicht, siehe .env.example.`,
    );
  }
  return value;
}

function number(name: string, value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new ConfigError(`${name} muss eine positive Zahl sein, gelesen wurde "${value}".`);
  }
  return parsed;
}

export function readEnv(source: NodeJS.ProcessEnv = process.env): ServerEnv {
  const dataDir = resolve(source["DATA_DIR"] ?? "./data");
  const ttlHours = number("SESSION_TTL_HOURS", source["SESSION_TTL_HOURS"], 12);
  const maxUploadMb = number("MAX_UPLOAD_MB", source["MAX_UPLOAD_MB"], 50);

  const rohModus = source["AUTH_MODE"] ?? "passwort";
  if (rohModus !== "passwort" && rohModus !== "oidc") {
    throw new ConfigError(
      `AUTH_MODE muss "passwort" oder "oidc" sein, gelesen wurde "${rohModus}".`,
    );
  }
  const authModus = rohModus;

  /*
   * Im OIDC-Betrieb sind die vier Werte Pflicht, und zwar hier. Ein Server, der ohne
   * Client-Geheimnis startet, sieht gesund aus und scheitert erst, wenn sich jemand
   * anmelden will.
   */
  const oidc =
    authModus === "oidc"
      ? {
          aussteller: required("OIDC_ISSUER", source["OIDC_ISSUER"]),
          clientId: required("OIDC_CLIENT_ID", source["OIDC_CLIENT_ID"]),
          clientSecret: required("OIDC_CLIENT_SECRET", source["OIDC_CLIENT_SECRET"]),
          rueckweg: required("OIDC_REDIRECT_URI", source["OIDC_REDIRECT_URI"]),
        }
      : null;

  /*
   * Benutzername und Passwort sind nur im Passwortbetrieb Pflicht. Sie im OIDC-Betrieb
   * weiter zu verlangen hiesse, ein Passwort zu pflegen, das niemand mehr benutzt, und das
   * ist genau die Art Zugangsdatum, die jahrelang unveraendert stehen bleibt.
   */
  const authUsername =
    authModus === "passwort"
      ? required("AUTH_USERNAME", source["AUTH_USERNAME"])
      : (source["AUTH_USERNAME"] ?? "");
  const authPassword =
    authModus === "passwort"
      ? required("AUTH_PASSWORD", source["AUTH_PASSWORD"])
      : (source["AUTH_PASSWORD"] ?? "");

  /*
   * Ein kurzes Geheimnis ist kein Geheimnis. Der Wert signiert jedes Sitzungscookie; wer
   * ihn erraet, meldet sich selbst an. 32 Zeichen sind die Untergrenze, und ein
   * `SESSION_SECRET=test` soll den Start abbrechen statt jahrelang offen zu stehen.
   */
  const sessionSecret = required("SESSION_SECRET", source["SESSION_SECRET"]);
  if (sessionSecret.length < 32) {
    throw new ConfigError(
      `SESSION_SECRET ist mit ${String(sessionSecret.length)} Zeichen zu kurz, ` +
        "mindestens 32 sind noetig.",
    );
  }

  return {
    port: number("PORT", source["PORT"], 3210),
    host: source["HOST"] ?? "0.0.0.0",
    logLevel: source["LOG_LEVEL"] ?? "info",
    production: source["NODE_ENV"] === "production",
    dataDir,
    steuerDbPfad: resolve(dataDir, "steuer.db"),
    mandantenDir: resolve(dataDir, "mandanten"),
    ablageDir: resolve(dataDir, "ablage"),
    authModus,
    authUsername,
    authPassword,
    oidc,
    sessionSecret,
    sessionTtlMs: ttlHours * 60 * 60 * 1000,
    maxUploadBytes: maxUploadMb * 1024 * 1024,
    ablageSchwelleBytes: number(
      "ABLAGE_SCHWELLE_BYTES",
      source["ABLAGE_SCHWELLE_BYTES"],
      64 * 1024,
    ),
    publicBaseUrl: (() => {
      const roh = source["PUBLIC_BASE_URL"]?.trim();
      return roh === undefined || roh === "" ? null : roh.replace(/\/+$/, "");
    })(),
  };
}
