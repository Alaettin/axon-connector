/**
 * Duenne Huelle um fetch. Kein Cache, keine zweite Zustandsverwaltung: bei einer Handvoll
 * Endpunkten waere eine Abfragebibliothek ein zweites Paradigma ohne Gewinn.
 *
 * Die Sitzung steckt im httpOnly-Cookie, deshalb `same-origin` statt eines Tokens im
 * Browser.
 */

import i18n from "@/i18n";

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
   * Der Satz in der Sprache der Oberfläche.
   *
   * Der Server liefert einen stabilen `code` und eine englische Meldung für Protokolle,
   * übersetzt wird hier über `serverfehler.<code>`. Kennt das Wörterbuch den Code nicht,
   * bleibt die Rohmeldung stehen: eine erfundene Übersetzung wäre schlechter als eine
   * englische, die stimmt.
   */
  get text(): string {
    const schluessel = `serverfehler.${this.code}`;
    return i18n.exists(schluessel) ? i18n.t(schluessel) : this.message;
  }
}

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
