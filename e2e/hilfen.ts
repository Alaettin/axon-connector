import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type { APIRequestContext } from "@playwright/test";
import { BLATT } from "./umgebung";

/**
 * Legt einen frischen Konnektor an und liest das Blatt ein.
 *
 * Ueber die Schnittstelle, nicht ueber die Oberflaeche: der Aufbau eines Zustands ist nicht
 * der Gegenstand der Pruefung, und ein Aufbau ueber Klicks bricht bei jeder Umbenennung
 * eines Knopfes. Ein Lauf, der stattdessen auf zufaellig vorhandene Daten trifft, ist
 * ueberhaupt keine Abnahme: er misst, was jemand vorher von Hand angelegt hat.
 */
export interface Angelegt {
  id: string;
  name: string;
  basisAdresse: string;
  schluessel: string;
}

export async function legeKonnektorAn(anfrage: APIRequestContext, name: string): Promise<Angelegt> {
  const antwort = await anfrage.post("/api/konnektoren", { data: { name } });
  if (!antwort.ok()) {
    // Mit dem Rumpf, nicht nur mit dem Status: der Dienst nennt den Grund, und ein blankes
    // "400" schickt den naechsten Leser auf die Suche nach etwas, das schon dasteht.
    throw new Error(
      `Konnektor "${name}" liess sich nicht anlegen (${String(antwort.status())}): ${await antwort.text()}`,
    );
  }
  return (await antwort.json()) as Angelegt;
}

/**
 * Ein Name, den der Dienst annimmt und der zwei Laeufe nicht kollidieren laesst.
 *
 * Der Name steht in der oeffentlichen Adresse (`/c/{schluessel}/{name}`), deshalb laesst der
 * Dienst nur Buchstaben, Ziffern, Bindestrich und Unterstrich zu. Ein Leerzeichen kostet
 * einen 400er, und der sieht in der Abnahme wie ein Fehler im Programm aus.
 */
export function abnahmeName(zweck: string): string {
  return `abnahme-${zweck}-${String(Date.now())}`;
}

/** Laedt das Blatt in einen Konnektor und gibt den Bericht des Dienstes zurueck. */
export async function leseBlattEin(
  anfrage: APIRequestContext,
  konnektorId: string,
  datei = BLATT,
): Promise<{ eigenschaften: number; items: number }> {
  const antwort = await anfrage.post(`/api/konnektoren/${konnektorId}/excel`, {
    multipart: {
      datei: {
        name: basename(datei),
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: readFileSync(datei),
      },
    },
  });
  if (!antwort.ok()) {
    throw new Error(`Das Blatt liess sich nicht einlesen: ${await antwort.text()}`);
  }
  return (await antwort.json()) as { eigenschaften: number; items: number };
}

/** Raeumt hinterher auf. Ein Lauf, der Konnektoren liegen laesst, verstopft das Kontingent. */
export async function loescheKonnektor(anfrage: APIRequestContext, id: string): Promise<void> {
  await anfrage.delete(`/api/konnektoren/${id}`);
}
