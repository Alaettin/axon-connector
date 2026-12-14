import { readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { inhalte } from "../src/db/schema.mandant.js";
import { kontingente, mandanten, zaehler } from "../src/db/schema.steuer.js";
import { entferneDatei, nimmDatei } from "../src/services/dateien.js";
import { entferneKonnektor, kehreAblage, legeKonnektorAn } from "../src/services/konnektoren.js";
import { baueEinen, type Pruefstand } from "./helpers/app.js";

let stand: Pruefstand;
let kekse: string;

beforeEach(async () => {
  stand = await baueEinen();
  kekse = await stand.anmelden();
});
afterEach(async () => {
  await stand.close();
});

function mandantId(): string {
  const treffer = stand.ctx.steuer.select({ id: mandanten.id }).from(mandanten).all();
  return treffer[0]?.id ?? "";
}

/** Wie viele Dateien liegen wirklich unter `DATA_DIR/ablage/<mandant>`? Gezaehlt, nicht geglaubt. */
function dateienAufDerPlatte(m: string): string[] {
  const wurzel = join(stand.env.ablageDir, m);
  let faecher: string[];
  try {
    faecher = readdirSync(wurzel);
  } catch {
    return [];
  }
  return faecher.flatMap((fach) => {
    try {
      return readdirSync(join(wurzel, fach));
    } catch {
      return [];
    }
  });
}

describe("Konnektoren ueber die Schnittstelle", () => {
  it("verlangt eine Sitzung", async () => {
    const antwort = await stand.app.inject({ method: "GET", url: "/api/konnektoren" });
    expect(antwort.statusCode).toBe(401);
  });

  it("legt einen an und gibt die Basis-Adresse samt Schluessel zurueck", async () => {
    const antwort = await stand.app.inject({
      method: "POST",
      url: "/api/konnektoren",
      headers: { cookie: kekse },
      payload: { name: "vn-produktdaten-01" },
    });
    expect(antwort.statusCode).toBe(201);
    const k = antwort.json() as { schluessel: string; basisAdresse: string; name: string };
    expect(k.name).toBe("vn-produktdaten-01");
    // Der Schluessel adressiert und authentifiziert zugleich, er steht also im Pfad.
    expect(k.basisAdresse).toContain(`/c/${k.schluessel}/vn-produktdaten-01`);
  });

  it("nimmt einen freien Namen und leitet das Adresskuerzel daraus ab", async () => {
    const antwort = await stand.app.inject({
      method: "POST",
      url: "/api/konnektoren",
      headers: { cookie: kekse },
      payload: { name: "Pumpen Übersicht Süd" },
    });
    expect(antwort.statusCode).toBe(201);
    const k = antwort.json() as { name: string; anzeigename: string; basisAdresse: string; schluessel: string };
    expect(k.anzeigename).toBe("Pumpen Übersicht Süd");
    expect(k.name).toBe("pumpen-uebersicht-sued");
    expect(k.basisAdresse).toContain(`/c/${k.schluessel}/pumpen-uebersicht-sued`);
  });

  it("macht ein abgeleitetes Kuerzel eindeutig, statt abzulehnen", async () => {
    const anlegen = (name: string) =>
      stand.app.inject({
        method: "POST",
        url: "/api/konnektoren",
        headers: { cookie: kekse },
        payload: { name },
      });
    expect((await anlegen("Pumpe A")).json()).toMatchObject({ name: "pumpe-a" });
    expect((await anlegen("pumpe-a")).json()).toMatchObject({ name: "pumpe-a-2" });
  });

  it("weist unzulaessige Zeichen in einem ausdruecklichen Kuerzel zurueck", async () => {
    const antwort = await stand.app.inject({
      method: "POST",
      url: "/api/konnektoren",
      headers: { cookie: kekse },
      payload: { name: "Mit Kuerzel", kuerzel: "mit leerzeichen" },
    });
    expect(antwort.statusCode).toBe(400);
    expect(antwort.json()).toMatchObject({ code: "name-unzulaessig" });
  });

  it("benennt um, ohne dass sich die Basis-Adresse aendert", async () => {
    const erst = (
      await stand.app.inject({
        method: "POST",
        url: "/api/konnektoren",
        headers: { cookie: kekse },
        payload: { name: "Alt" },
      })
    ).json() as { id: string; basisAdresse: string };
    const neu = await stand.app.inject({
      method: "PUT",
      url: `/api/konnektoren/${erst.id}`,
      headers: { cookie: kekse },
      payload: { name: "Neu und schöner" },
    });
    expect(neu.statusCode).toBe(200);
    expect(neu.json()).toMatchObject({ anzeigename: "Neu und schöner", basisAdresse: erst.basisAdresse });
  });

  it("laesst denselben Namen nicht zweimal zu", async () => {
    const anlegen = () =>
      stand.app.inject({
        method: "POST",
        url: "/api/konnektoren",
        headers: { cookie: kekse },
        payload: { name: "doppelt" },
      });
    expect((await anlegen()).statusCode).toBe(201);
    const zweiter = await anlegen();
    expect(zweiter.statusCode).toBe(409);
    expect(zweiter.json()).toMatchObject({ code: "name-belegt" });
  });

  it("erzeugt beim Erneuern einen anderen Schluessel", async () => {
    const erst = await stand.app.inject({
      method: "POST",
      url: "/api/konnektoren",
      headers: { cookie: kekse },
      payload: { name: "erneuern" },
    });
    const alt = erst.json() as { id: string; schluessel: string };
    const neu = await stand.app.inject({
      method: "POST",
      url: `/api/konnektoren/${alt.id}/schluessel`,
      headers: { cookie: kekse },
    });
    expect((neu.json() as { schluessel: string }).schluessel).not.toBe(alt.schluessel);
  });

  it("nimmt eine Datei ueber multipart an", async () => {
    const erst = await stand.app.inject({
      method: "POST",
      url: "/api/konnektoren",
      headers: { cookie: kekse },
      payload: { name: "mit-datei" },
    });
    const k = erst.json() as { id: string };

    const grenze = "----axonpruefung";
    const rumpf = Buffer.concat([
      Buffer.from(
        `--${grenze}\r\n` +
          `Content-Disposition: form-data; name="datei"; filename="zeichnung.dwg"\r\n` +
          // Der Browser meldet fuer CAD-Dateien nichts. Genau deshalb kommt der Typ aus
          // der Endung und nicht von hier.
          `Content-Type: application/octet-stream\r\n\r\n`,
      ),
      Buffer.alloc(1000, 7),
      Buffer.from(`\r\n--${grenze}--\r\n`),
    ]);

    const antwort = await stand.app.inject({
      method: "POST",
      url: `/api/konnektoren/${k.id}/dateien`,
      headers: { cookie: kekse, "content-type": `multipart/form-data; boundary=${grenze}` },
      payload: rumpf,
    });
    expect(antwort.statusCode).toBe(201);
    // Aus der Endung, nicht aus dem Header: der Header sagte octet-stream.
    expect(antwort.json()).toMatchObject({ mimeType: "image/vnd.dwg", wo: "datenbank" });
  });
});

describe("Loeschen raeumt nachweislich auf", () => {
  it("entfernt beim Loeschen des Konnektors auch die Datei auf der Platte", async () => {
    const m = mandantId();
    const k = legeKonnektorAn(stand.ctx, m, "zum-loeschen");

    // Eine grosse Datei geht in die Ablage, eine kleine bleibt in der Datenbank.
    const gross = await nimmDatei(stand.ctx, m, k.id, "datenblatt.pdf", Buffer.alloc(200_000, 1));
    const klein = await nimmDatei(stand.ctx, m, k.id, "vorschau.png", Buffer.alloc(4_000, 2));
    expect(gross.wo).toBe("ablage");
    expect(klein.wo).toBe("datenbank");
    expect(dateienAufDerPlatte(m)).toHaveLength(1);

    const ergebnis = await entferneKonnektor(stand.ctx, m, k.id);
    expect(ergebnis.dateienEntfernt).toBe(1);

    // Der eigentliche Nachweis: gezaehlt auf der Platte, nicht aus einem Rueckgabewert
    // geschlossen.
    expect(dateienAufDerPlatte(m)).toHaveLength(0);
    const rest = stand.ctx.mandanten.hole(m).select().from(inhalte).all();
    expect(rest).toHaveLength(0);
  });

  it("laesst die Datei stehen, solange ein zweiter Verweis auf sie zeigt", async () => {
    const m = mandantId();
    const a = legeKonnektorAn(stand.ctx, m, "konnektor-a");
    const b = legeKonnektorAn(stand.ctx, m, "konnektor-b");

    // **Derselbe Inhalt**, zweimal hochgeladen. Inhaltsadressiert liegt er einmal da.
    const daten = Buffer.alloc(200_000, 42);
    await nimmDatei(stand.ctx, m, a.id, "gemeinsam.pdf", daten);
    await nimmDatei(stand.ctx, m, b.id, "gemeinsam.pdf", daten);
    expect(dateienAufDerPlatte(m)).toHaveLength(1);

    const db = stand.ctx.mandanten.hole(m);
    expect(db.select().from(inhalte).all()[0]?.verweise).toBe(2);

    // Die Gegenprobe zum Test darueber: ohne Verweiszaehler wuerde das Loeschen von A die
    // Datei von B mitreissen.
    await entferneKonnektor(stand.ctx, m, a.id);
    expect(dateienAufDerPlatte(m)).toHaveLength(1);
    expect(db.select().from(inhalte).all()[0]?.verweise).toBe(1);

    await entferneKonnektor(stand.ctx, m, b.id);
    expect(dateienAufDerPlatte(m)).toHaveLength(0);
  });

  it("zaehlt Platz nur einmal, wenn derselbe Inhalt zweimal kommt", async () => {
    const m = mandantId();
    const k = legeKonnektorAn(stand.ctx, m, "doppelter-inhalt");
    const daten = Buffer.alloc(200_000, 9);

    await nimmDatei(stand.ctx, m, k.id, "eins.pdf", daten);
    const nachEins = stand.ctx.steuer.select().from(zaehler).all()[0]?.ablageBytes;
    await nimmDatei(stand.ctx, m, k.id, "zwei.pdf", daten);
    const nachZwei = stand.ctx.steuer.select().from(zaehler).all()[0]?.ablageBytes;

    expect(nachEins).toBe(200_000);
    expect(nachZwei).toBe(200_000);
  });

  it("gibt beim Entfernen einer einzelnen Datei den Platz wieder frei", async () => {
    const m = mandantId();
    const k = legeKonnektorAn(stand.ctx, m, "einzelne-datei");
    const eintrag = await nimmDatei(stand.ctx, m, k.id, "gross.pdf", Buffer.alloc(150_000, 3));
    expect(stand.ctx.steuer.select().from(zaehler).all()[0]?.ablageBytes).toBe(150_000);

    await entferneDatei(stand.ctx, m, k.id, eintrag.id);
    expect(dateienAufDerPlatte(m)).toHaveLength(0);
    expect(stand.ctx.steuer.select().from(zaehler).all()[0]?.ablageBytes).toBe(0);
  });

  it("holt der Kehrlauf, was ein abgebrochener Vorgang liegen liess", async () => {
    const m = mandantId();
    legeKonnektorAn(stand.ctx, m, "kehrlauf");

    // Ein abgebrochener Vorgang: Bytes liegen da, kein Verweis zeigt darauf. Genau der
    // Zustand, fuer den es den Kehrlauf gibt.
    await stand.ctx.ablage.schreibe(m, Buffer.alloc(300_000, 5));
    expect(dateienAufDerPlatte(m)).toHaveLength(1);

    const entfernt = await kehreAblage(stand.ctx, m);
    expect(entfernt).toBe(1);
    expect(dateienAufDerPlatte(m)).toHaveLength(0);
  });
});

describe("Kontingente", () => {
  it("blockiert, wenn die Zahl der Konnektoren erschoepft ist, und sagt welcher Wert", () => {
    const m = mandantId();
    // Die Grenze heruntersetzen, statt zwanzig Konnektoren anzulegen.
    stand.ctx.steuer.update(kontingente).set({ maxKonnektoren: 1 }).run();

    legeKonnektorAn(stand.ctx, m, "der-eine");
    expect(() => legeKonnektorAn(stand.ctx, m, "der-zweite")).toThrow(/quota/);
  });
});
