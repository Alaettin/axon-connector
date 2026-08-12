/**
 * Duenne Huelle um fetch. Kein Cache, keine zweite Zustandsverwaltung: bei einer Handvoll
 * Endpunkten waere eine Abfragebibliothek ein zweites Paradigma ohne Gewinn.
 *
 * Die Sitzung steckt im httpOnly-Cookie, deshalb `same-origin` statt eines Tokens im
 * Browser.
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }

  /**
   * Der Satz auf Deutsch.
   *
   * Der Server liefert einen stabilen `code` und eine englische Meldung fuer Protokolle,
   * uebersetzt wird hier. Kennt die Tabelle den Code nicht, bleibt die Rohmeldung stehen:
   * eine erfundene Uebersetzung waere schlechter als eine englische, die stimmt.
   *
   * Eine echte Sprachschicht kommt mit dem Umschalter DE und EN in Auftrag 3. Bis dahin
   * ist diese Tabelle der Ort, an dem Fehlermeldungen deutsch werden.
   */
  get text(): string {
    return SAETZE[this.code] ?? this.message;
  }
}

const SAETZE: Readonly<Record<string, string>> = {
  "nicht-angemeldet": "Nicht angemeldet.",
  "anmeldung-falsch": "Benutzername oder Passwort stimmt nicht.",
  "benutzerdaten-fehlen": "Benutzername und Passwort werden gebraucht.",
  "anmeldung-ueber-hub": "Dieser Dienst meldet über AXON Studio an.",
  "kein-hub": "Dieser Dienst meldet mit einem Passwort an.",
  "name-fehlt": "Ein Name wird gebraucht.",
  "name-belegt": "Diesen Namen gibt es schon.",
  "name-unzulaessig": "Erlaubt sind Buchstaben, Ziffern, Bindestrich und Unterstrich.",
  "konnektor-unbekannt": "Diesen Konnektor gibt es nicht.",
  "datei-unbekannt": "Diese Datei gibt es nicht.",
  "kontingent-erschoepft": "Die Grenze dieses Arbeitsbereichs ist erreicht.",
  "mandant-stillgelegt": "Dieser Arbeitsbereich ist stillgelegt.",
  "route-unbekannt": "Diese Adresse gibt es nicht.",
  serverfehler: "Unerwarteter Fehler im Dienst.",
};

interface Optionen {
  readonly method?: "GET" | "POST" | "PUT" | "DELETE";
  readonly body?: unknown;
  /** Bei 401 nicht auf die Anmeldung lenken. Fuer die Frage "bin ich angemeldet". */
  readonly ohneWeiterleitung?: boolean;
}

let aufAnmeldungGelenkt = false;
let beiAbmeldung: (() => void) | null = null;

/** Wird vom Waechter gesetzt, damit der Klient den Router nicht kennen muss. */
export function onSitzungAbgelaufen(handler: (() => void) | null): void {
  beiAbmeldung = handler;
  aufAnmeldungGelenkt = false;
}

async function fehlerAus(antwort: Response): Promise<ApiError> {
  let code = "serverfehler";
  let message = `Der Dienst antwortete mit ${String(antwort.status)}.`;
  let details: Record<string, unknown> = {};
  try {
    const rumpf = (await antwort.json()) as Record<string, unknown>;
    if (typeof rumpf["code"] === "string") code = rumpf["code"];
    if (typeof rumpf["message"] === "string") message = rumpf["message"];
    details = rumpf;
  } catch {
    // Antwort ohne JSON, die Vorgabe oben bleibt stehen.
  }
  return new ApiError(antwort.status, code, message, details);
}

async function pruefe(antwort: Response, ohneWeiterleitung: boolean): Promise<void> {
  if (antwort.ok) return;
  const fehler = await fehlerAus(antwort);
  if (antwort.status === 401 && !ohneWeiterleitung && !aufAnmeldungGelenkt) {
    // Genau einmal lenken: sonst kaempfen mehrere gleichzeitige Anfragen um die Route.
    aufAnmeldungGelenkt = true;
    beiAbmeldung?.();
  }
  throw fehler;
}

export async function api<T>(pfad: string, optionen: Optionen = {}): Promise<T> {
  const antwort = await fetch(pfad, {
    method: optionen.method ?? "GET",
    credentials: "same-origin",
    ...(optionen.body === undefined
      ? {}
      : {
          headers: { "content-type": "application/json" },
          body: JSON.stringify(optionen.body),
        }),
  });

  await pruefe(antwort, optionen.ohneWeiterleitung ?? false);
  aufAnmeldungGelenkt = false;
  if (antwort.status === 204) return undefined as T;
  return (await antwort.json()) as T;
}

export async function apiUpload<T>(pfad: string, form: FormData): Promise<T> {
  const antwort = await fetch(pfad, { method: "POST", credentials: "same-origin", body: form });
  await pruefe(antwort, false);
  return (await antwort.json()) as T;
}
