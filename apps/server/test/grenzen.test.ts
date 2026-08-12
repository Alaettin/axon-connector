import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { baueEinen, type Pruefstand } from "./helpers/app.js";
import { legeProbeAn, type Probe } from "./helpers/konnektor.js";
import { SPEC_VORHANDEN, validiererFuer, vertragsfehler } from "./helpers/vertrag.js";

/**
 * Die Grenzen der oeffentlichen API.
 *
 * Der Schluessel adressiert und authentifiziert zugleich, es gibt also keine zweite
 * Pruefschicht. Was dann noch schuetzt, ist genau das hier: eine Ratenbegrenzung, eine
 * Obergrenze der Anfrage und eine Zeitgrenze.
 */

/*
 * Ohne die Spec danebenliegend gibt es nichts zu messen. Ein roter Test wegen einer
 * fehlenden fremden Datei sagt nichts ueber den Code; ein uebersprungener mit Grund schon.
 */
const beschreibe = describe.skipIf(!SPEC_VORHANDEN);

let stand: Pruefstand;
let probe: Probe;
const ergebnis = validiererFuer("Result");

beforeEach(async () => {
  stand = await baueEinen();
  await stand.anmelden();
  probe = await legeProbeAn(stand);
});
afterEach(async () => {
  await stand.close();
});

beschreibe("Ratenbegrenzung", () => {
  it("laesst 600 Aufrufe je Minute durch und antwortet danach mit 429", async () => {
    let letzte = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/health` });
    // `inject` gibt Kopfzeilen als Zeichenkette zurueck, anders als `fetch`.
    expect(String(letzte.headers["x-ratelimit-limit"])).toBe("600");

    // 600 sind bereits durch, der 601. muss fallen. Nacheinander, damit das Fenster nicht
    // ueberschritten wird: ein Lauf ueber die Fenstergrenze misst zwei Fenster und findet
    // nichts.
    for (let i = 1; i < 601; i += 1) {
      letzte = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/health` });
    }
    expect(letzte.statusCode).toBe(429);
    expect(vertragsfehler(ergebnis, letzte.json())).toBe("");
    // Ein eigener Code: die Gegenseite muss unterscheiden koennen, ob sie ihre Anfrage
    // reparieren oder nur langsamer fragen muss.
    const nachricht = (letzte.json() as { messages: { code: string; messageType: string }[] })
      .messages[0];
    expect(nachricht?.code).toBe("rate-limit");
    expect(nachricht?.messageType).toBe("Warning");
  });

  it("zaehlt je Schluessel, nicht je Adresse", async () => {
    // Eine DTI-Instanz ruft aus einem Rechenzentrum; viele Kunden teilen sich dann eine
    // Adresse, und eine Begrenzung je IP traefe sie alle zusammen.
    const zweiter = await legeProbeAn(stand, "zweiter-konnektor");
    for (let i = 0; i < 601; i += 1) {
      await stand.app.inject({ method: "GET", url: `${probe.wurzel}/health` });
    }
    const gesperrt = await stand.app.inject({ method: "GET", url: `${probe.wurzel}/health` });
    expect(gesperrt.statusCode).toBe(429);

    // Derselbe Absender, anderer Schluessel: unberuehrt.
    const frei = await stand.app.inject({ method: "GET", url: `${zweiter.wurzel}/health` });
    expect(frei.statusCode).toBe(200);
  });
});
