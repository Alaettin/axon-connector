import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { konnektoren, zaehler } from "../db/schema.steuer.js";
import {
  abrufe,
  abrufeTage,
  dateien,
  ebenen,
  eigenschaften,
  inhalte,
  items,
  knoten,
  verlauf,
  werte,
} from "../db/schema.mandant.js";
import { badRequest, conflict, kontingentErschoepft, notFound } from "../errors.js";
import type { Kontext } from "../kontext.js";
import { vergiss } from "../konnektorapi/aufloesung.js";
import { fuehreAssetsNach, kontingentstand } from "./mandanten.js";

/**
 * Nur `A-Za-z0-9_-`. Der Name ist das zweite Segment der Basis-Adresse
 * (`/c/{schluessel}/{name}`), er landet also unverschluesselt in einer URL, in Protokollen
 * und in der Konfiguration der Gegenseite.
 */
const NAME_ERLAUBT = /^[A-Za-z0-9_-]+$/;

/** Hoechstlaenge des Anzeigenamens. */
const ANZEIGENAME_HOECHSTENS = 80;

/**
 * Leitet aus einem Anzeigenamen ein Adresskuerzel ab: "Pumpen Demo Ö" wird "pumpen-demo-oe".
 * Leer bleibt nichts uebrig, dann heisst es "konnektor".
 */
export function kuerzelAus(anzeigename: string): string {
  const k = anzeigename
    .toLowerCase()
    .replaceAll("ä", "ae")
    .replaceAll("ö", "oe")
    .replaceAll("ü", "ue")
    .replaceAll("ß", "ss")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return k === "" ? "konnektor" : k;
}

function pruefeAnzeigename(anzeigename: string): string {
  const n = anzeigename.trim();
  if (n === "") throw badRequest("name-fehlt", "A connector name is required.");
  if (n.length > ANZEIGENAME_HOECHSTENS) {
    throw badRequest("name-zu-lang", `A connector name has at most ${String(ANZEIGENAME_HOECHSTENS)} characters.`);
  }
  return n;
}

/** Wirft 409, wenn ein anderer Konnektor des Bereichs schon so heisst (ohne Gross/klein). */
function pruefeNameFrei(ctx: Kontext, mandantId: string, anzeigename: string, ausser?: string) {
  const klein = anzeigename.toLowerCase();
  const belegt = listeKonnektoren(ctx, mandantId).some(
    (k) => k.id !== ausser && k.anzeigename.toLowerCase() === klein,
  );
  if (belegt) throw conflict("name-belegt", "A connector with this name already exists.");
}

export interface Konnektor {
  readonly id: string;
  readonly schluessel: string;
  /** Das Adresskuerzel, zweites Segment der Basis-Adresse. */
  readonly name: string;
  /** Der Name in der Oberflaeche; bei alten Konnektoren gleich dem Kuerzel. */
  readonly anzeigename: string;
  readonly status: string;
  readonly angelegtAm: number;
  readonly geaendertAm: number;
}

export function listeKonnektoren(ctx: Kontext, mandantId: string): Konnektor[] {
  return ctx.steuer
    .select({
      id: konnektoren.id,
      schluessel: konnektoren.schluessel,
      name: konnektoren.name,
      anzeigename: sql<string>`coalesce(${konnektoren.anzeigename}, ${konnektoren.name})`,
      status: konnektoren.status,
      angelegtAm: konnektoren.angelegtAm,
      geaendertAm: konnektoren.geaendertAm,
    })
    .from(konnektoren)
    .where(and(eq(konnektoren.mandantId, mandantId), isNull(konnektoren.entferntAm)))
    .all();
}

/**
 * Assets je Konnektor eines Arbeitsbereichs, in einer Abfrage. Für die Liste und den
 * Umschalter: dort steht die Zahl unter dem Namen.
 */
export function assetsJeKonnektor(ctx: Kontext, mandantId: string): Map<string, number> {
  const db = ctx.mandanten.hole(mandantId);
  const zeilen = db
    .select({ konnektorId: items.konnektorId, anzahl: sql<number>`count(*)` })
    .from(items)
    .groupBy(items.konnektorId)
    .all();
  return new Map(zeilen.map((z) => [z.konnektorId, Number(z.anzahl)]));
}

export function holeKonnektor(ctx: Kontext, mandantId: string, id: string): Konnektor {
  const treffer = ctx.steuer
    .select({
      id: konnektoren.id,
      schluessel: konnektoren.schluessel,
      name: konnektoren.name,
      anzeigename: sql<string>`coalesce(${konnektoren.anzeigename}, ${konnektoren.name})`,
      status: konnektoren.status,
      angelegtAm: konnektoren.angelegtAm,
      geaendertAm: konnektoren.geaendertAm,
    })
    .from(konnektoren)
    .where(
      and(
        eq(konnektoren.mandantId, mandantId),
        eq(konnektoren.id, id),
        isNull(konnektoren.entferntAm),
      ),
    )
    .get();
  if (treffer === undefined) throw notFound("konnektor-unbekannt", "Unknown connector.");
  return treffer;
}

/** Wie `holeKonnektor`, findet aber auch einen im Papierkorb. */
function holeAuchEntfernt(
  ctx: Kontext,
  mandantId: string,
  id: string,
): { schluessel: string; anzeigename: string; entferntAm: number | null } {
  const treffer = ctx.steuer
    .select({
      schluessel: konnektoren.schluessel,
      anzeigename: sql<string>`coalesce(${konnektoren.anzeigename}, ${konnektoren.name})`,
      entferntAm: konnektoren.entferntAm,
    })
    .from(konnektoren)
    .where(and(eq(konnektoren.mandantId, mandantId), eq(konnektoren.id, id)))
    .get();
  if (treffer === undefined) throw notFound("konnektor-unbekannt", "Unknown connector.");
  return treffer;
}

/** Alle Kürzel des Bereichs, auch die im Papierkorb: die bleiben für die Wiederherstellung reserviert. */
function belegteKuerzel(ctx: Kontext, mandantId: string): Set<string> {
  return new Set(
    ctx.steuer
      .select({ name: konnektoren.name })
      .from(konnektoren)
      .where(eq(konnektoren.mandantId, mandantId))
      .all()
      .map((k) => k.name),
  );
}

/**
 * Legt einen Konnektor an. Der Anzeigename ist frei; das Adresskuerzel kommt aus `kuerzel`
 * oder wird aus dem Anzeigenamen abgeleitet und bei Bedarf mit -2, -3 eindeutig gemacht.
 */
export function legeKonnektorAn(
  ctx: Kontext,
  mandantId: string,
  anzeigenameRoh: string,
  kuerzel?: string,
): Konnektor {
  const anzeigename = pruefeAnzeigename(anzeigenameRoh);
  if (kuerzel !== undefined && !NAME_ERLAUBT.test(kuerzel)) {
    throw badRequest(
      "name-unzulaessig",
      "Only letters, digits, hyphen and underscore are allowed in a connector address name.",
    );
  }
  pruefeNameFrei(ctx, mandantId, anzeigename);

  const stand = kontingentstand(ctx, mandantId);
  if (stand.konnektoren.belegt >= stand.konnektoren.grenze) {
    throw kontingentErschoepft(
      `The quota of ${String(stand.konnektoren.grenze)} connectors is used up.`,
      { wert: "konnektoren", ...stand.konnektoren },
    );
  }

  const kuerzelBelegt = belegteKuerzel(ctx, mandantId);
  let name: string;
  if (kuerzel !== undefined) {
    if (kuerzelBelegt.has(kuerzel)) {
      throw conflict("kuerzel-belegt", "A connector with this address name already exists.");
    }
    name = kuerzel;
  } else {
    const basis = kuerzelAus(anzeigename);
    name = basis;
    for (let n = 2; kuerzelBelegt.has(name); n += 1) name = `${basis}-${String(n)}`;
  }

  const id = randomUUID();
  /*
   * Der Schluessel adressiert **und** authentifiziert (Entscheidung vom 12.08.2026). Eine
   * UUID v4 traegt 122 zufaellige Bit und ist damit nicht durchprobierbar; das ist der
   * Grund, warum die Vermischung hier tragbar ist, und nicht, dass sie huebsch waere.
   */
  const schluessel = randomUUID();

  ctx.steuer.transaction((tx) => {
    tx.insert(konnektoren).values({ id, schluessel, mandantId, name, anzeigename }).run();
    tx.update(zaehler)
      .set({ konnektoren: sql`${zaehler.konnektoren} + 1` })
      .where(eq(zaehler.mandantId, mandantId))
      .run();
  });

  return holeKonnektor(ctx, mandantId, id);
}

/** Aendert den Anzeigenamen. Das Adresskuerzel bleibt, die Basis-Adresse also auch. */
export function benenneKonnektorUm(
  ctx: Kontext,
  mandantId: string,
  id: string,
  anzeigenameRoh: string,
): Konnektor {
  holeKonnektor(ctx, mandantId, id);
  const anzeigename = pruefeAnzeigename(anzeigenameRoh);
  pruefeNameFrei(ctx, mandantId, anzeigename, id);
  ctx.steuer
    .update(konnektoren)
    .set({ anzeigename, geaendertAm: Date.now() })
    .where(and(eq(konnektoren.mandantId, mandantId), eq(konnektoren.id, id)))
    .run();
  return holeKonnektor(ctx, mandantId, id);
}

/** Erzeugt einen neuen Schluessel. Der bisherige wird damit sofort ungueltig. */
export function erneuereSchluessel(ctx: Kontext, mandantId: string, id: string): Konnektor {
  const bisher = holeKonnektor(ctx, mandantId, id);
  ctx.steuer
    .update(konnektoren)
    .set({ schluessel: randomUUID(), geaendertAm: Date.now() })
    .where(and(eq(konnektoren.mandantId, mandantId), eq(konnektoren.id, id)))
    .run();
  // Sofort, nicht nach der Frist des Vorrats: sonst antwortet der alte Schluessel noch
  // fuenf Sekunden lang, und genau das soll das Erneuern verhindern.
  vergiss(bisher.schluessel);
  return holeKonnektor(ctx, mandantId, id);
}

/**
 * Wann die öffentliche Adresse zum ersten Mal gerufen wurde, `null` bei nie. Nach 30 Tagen
 * stehen nur noch Tageswerte da; dann zählt der Beginn des ältesten Tages.
 */
export function ersterAbruf(ctx: Kontext, mandantId: string, konnektorId: string): number | null {
  const db = ctx.mandanten.hole(mandantId);
  const einzeln = db
    .all<{ erster: number | null }>(
      sql`select min(zeitpunkt) as erster from abrufe where konnektor_id = ${konnektorId}`,
    )
    .at(0)?.erster;
  const tag = db
    .all<{ erster: string | null }>(
      sql`select min(tag) as erster from abrufe_tage where konnektor_id = ${konnektorId}`,
    )
    .at(0)?.erster;
  const ausTagen = tag === null || tag === undefined ? null : Date.parse(`${tag}T00:00:00Z`);
  if (ausTagen !== null) return einzeln == null ? ausTagen : Math.min(ausTagen, einzeln);
  return einzeln ?? null;
}

/**
 * Der Wunschname, oder bei Gleichstand „Name (2)“, „Name (3)“: eine Schreibweise für alle
 * Wege, auf denen ein Name doppelt ankommen kann (Beispiel, ZIP, Wiederherstellen).
 */
export function freierAnzeigename(ctx: Kontext, mandantId: string, wunsch: string): string {
  const belegt = new Set(listeKonnektoren(ctx, mandantId).map((k) => k.anzeigename.toLowerCase()));
  let name = wunsch;
  for (let n = 2; belegt.has(name.toLowerCase()); n += 1) {
    const zusatz = ` (${String(n)})`;
    name = `${wunsch.slice(0, ANZEIGENAME_HOECHSTENS - zusatz.length)}${zusatz}`;
  }
  return name;
}

/** Wie lange ein entfernter Konnektor im Papierkorb bleibt. */
export const PAPIERKORB_TAGE = 30;
const PAPIERKORB_MS = PAPIERKORB_TAGE * 24 * 60 * 60 * 1000;

export interface Papierkorbeintrag {
  readonly id: string;
  readonly anzeigename: string;
  readonly entferntAm: number;
  /** Ab dann löscht der Dienst endgültig. */
  readonly endgueltigAm: number;
}

/**
 * Legt einen Konnektor in den Papierkorb. Die Adresse antwortet sofort mit 401, die Daten
 * bleiben 30 Tage, und der Platz in der Konnektorgrenze wird frei. Der Speicher nicht: die
 * Dateien liegen ja noch da.
 */
export function legeInPapierkorb(
  ctx: Kontext,
  mandantId: string,
  id: string,
  jetzt = Date.now(),
): Papierkorbeintrag {
  const k = holeKonnektor(ctx, mandantId, id);
  ctx.steuer.transaction((tx) => {
    tx.update(konnektoren)
      .set({ entferntAm: jetzt })
      .where(and(eq(konnektoren.mandantId, mandantId), eq(konnektoren.id, id)))
      .run();
    tx.update(zaehler)
      .set({ konnektoren: sql`max(0, ${zaehler.konnektoren} - 1)` })
      .where(eq(zaehler.mandantId, mandantId))
      .run();
  });
  vergiss(k.schluessel);
  return { id, anzeigename: k.anzeigename, entferntAm: jetzt, endgueltigAm: jetzt + PAPIERKORB_MS };
}

export function listePapierkorb(ctx: Kontext, mandantId: string): Papierkorbeintrag[] {
  return ctx.steuer
    .select({
      id: konnektoren.id,
      anzeigename: sql<string>`coalesce(${konnektoren.anzeigename}, ${konnektoren.name})`,
      entferntAm: konnektoren.entferntAm,
    })
    .from(konnektoren)
    .where(and(eq(konnektoren.mandantId, mandantId), isNotNull(konnektoren.entferntAm)))
    .orderBy(sql`${konnektoren.entferntAm} desc`)
    .all()
    .map((z) => {
      const entferntAm = z.entferntAm ?? 0;
      return { id: z.id, anzeigename: z.anzeigename, entferntAm, endgueltigAm: entferntAm + PAPIERKORB_MS };
    });
}

/**
 * Holt einen Konnektor aus dem Papierkorb zurück, mit derselben Adresse und demselben
 * Schlüssel. Ist der Name inzwischen vergeben, bekommt er eine Nummer angehängt.
 */
export function stelleWiederHer(ctx: Kontext, mandantId: string, id: string): Konnektor {
  const k = holeAuchEntfernt(ctx, mandantId, id);
  if (k.entferntAm === null) return holeKonnektor(ctx, mandantId, id);

  const stand = kontingentstand(ctx, mandantId);
  if (stand.konnektoren.belegt >= stand.konnektoren.grenze) {
    throw kontingentErschoepft(
      `The quota of ${String(stand.konnektoren.grenze)} connectors is used up.`,
      { wert: "konnektoren", ...stand.konnektoren },
    );
  }

  const anzeigename = freierAnzeigename(ctx, mandantId, k.anzeigename);

  ctx.steuer.transaction((tx) => {
    tx.update(konnektoren)
      .set({ entferntAm: null, anzeigename, geaendertAm: Date.now() })
      .where(and(eq(konnektoren.mandantId, mandantId), eq(konnektoren.id, id)))
      .run();
    tx.update(zaehler)
      .set({ konnektoren: sql`${zaehler.konnektoren} + 1` })
      .where(eq(zaehler.mandantId, mandantId))
      .run();
  });
  vergiss(k.schluessel);
  return holeKonnektor(ctx, mandantId, id);
}

/** Löscht endgültig, was länger als 30 Tage im Papierkorb liegt. Gibt die Zahl zurück. */
export async function leerePapierkorb(
  ctx: Kontext,
  mandantId: string,
  jetzt = Date.now(),
): Promise<number> {
  const alt = ctx.steuer
    .select({ id: konnektoren.id })
    .from(konnektoren)
    .where(and(eq(konnektoren.mandantId, mandantId), lt(konnektoren.entferntAm, jetzt - PAPIERKORB_MS)))
    .all();
  for (const { id } of alt) await entferneKonnektor(ctx, mandantId, id);
  return alt.length;
}

/**
 * Entfernt einen Konnektor endgültig samt allen Daten und allen Dateien, auch aus dem
 * Papierkorb heraus.
 *
 * **Die Reihenfolge ist der eigentliche Inhalt dieser Funktion**, und sie darf nicht
 * umgedreht werden:
 *
 *  1. Die Zeile in der Steuer-DB. Sie ist es, die den Konnektor **adressierbar** macht.
 *     Faellt der Prozess danach aus, ist er von aussen nicht mehr erreichbar, und was
 *     zurueckbleibt, findet der Kehrlauf.
 *  2. Die Fachdaten in der Mandanten-DB, in **einer** Transaktion. Dabei wird der
 *     Verweiszaehler je Inhalt gesenkt; wer auf null faellt, kommt auf die Liste.
 *  3. Erst dann die Dateien, und nur die von der Liste.
 *
 * Andersherum, also Dateien zuerst, bliebe im Fehlerfall ein Verweis auf eine Datei
 * stehen, die es nicht mehr gibt. Das ist der schlimmere Zustand als ein paar verwaiste
 * Bytes: der eine faellt beim Kunden auf, der andere kostet Platz.
 *
 * Der **Verweiszaehler** ist noetig, weil die Ablage inhaltsadressiert ist: dasselbe
 * Datenblatt haengt an vielen Assets und liegt einmal da. Ein Loeschen ohne Zaehlung
 * risse die anderen mit.
 */
export async function entferneKonnektor(
  ctx: Kontext,
  mandantId: string,
  id: string,
): Promise<{ dateienEntfernt: number; bytesFrei: number }> {
  const k = holeAuchEntfernt(ctx, mandantId, id);
  const db = ctx.mandanten.hole(mandantId);

  // 1. Nicht mehr adressierbar. Wer im Papierkorb lag, zählt schon nicht mehr mit.
  ctx.steuer.transaction((tx) => {
    tx.delete(konnektoren)
      .where(and(eq(konnektoren.mandantId, mandantId), eq(konnektoren.id, id)))
      .run();
    if (k.entferntAm === null) {
      tx.update(zaehler)
        .set({ konnektoren: sql`max(0, ${zaehler.konnektoren} - 1)` })
        .where(eq(zaehler.mandantId, mandantId))
        .run();
    }
  });
  vergiss(k.schluessel);

  // 2. Die Fachdaten, in einer Transaktion.
  const verwaist: { hash: string; groesse: number }[] = [];
  /*
   * Die kleinen Dateien liegen in der Mandanten-DB und zaehlen trotzdem zum Kontingent.
   * Bis zum 11.12.2026 wurde nur die Ablage freigegeben, und jeder geloeschte Konnektor
   * liess seine kleinen Dateien im Zaehler stehen.
   */
  let inlineBytes = 0;
  db.transaction((tx) => {
    inlineBytes =
      tx
        .all<{ summe: number | null }>(
          sql`select sum(groesse) as summe from dateien where konnektor_id = ${id} and hash is null`,
        )
        .at(0)?.summe ?? 0;
    const eigene = tx
      .select({ hash: dateien.hash })
      .from(dateien)
      .where(eq(dateien.konnektorId, id))
      .all();
    const hashes = eigene.map((d) => d.hash).filter((h): h is string => h !== null);

    for (const hash of hashes) {
      tx.update(inhalte)
        .set({ verweise: sql`max(0, ${inhalte.verweise} - 1)` })
        .where(eq(inhalte.hash, hash))
        .run();
    }

    tx.delete(dateien).where(eq(dateien.konnektorId, id)).run();
    tx.delete(werte).where(eq(werte.konnektorId, id)).run();
    tx.delete(items).where(eq(items.konnektorId, id)).run();
    tx.delete(eigenschaften).where(eq(eigenschaften.konnektorId, id)).run();
    tx.delete(knoten).where(eq(knoten.konnektorId, id)).run();
    tx.delete(ebenen).where(eq(ebenen.konnektorId, id)).run();
    tx.delete(abrufe).where(eq(abrufe.konnektorId, id)).run();
    tx.delete(abrufeTage).where(eq(abrufeTage.konnektorId, id)).run();
    tx.delete(verlauf).where(eq(verlauf.konnektorId, id)).run();

    if (hashes.length > 0) {
      const ohneVerweis = tx
        .select({ hash: inhalte.hash, groesse: inhalte.groesse })
        .from(inhalte)
        .where(and(inArray(inhalte.hash, hashes), eq(inhalte.verweise, 0)))
        .all();
      verwaist.push(...ohneVerweis);
      if (ohneVerweis.length > 0) {
        tx.delete(inhalte)
          .where(
            inArray(
              inhalte.hash,
              ohneVerweis.map((i) => i.hash),
            ),
          )
          .run();
      }
    }
  });

  // 3. Erst jetzt die Bytes.
  await ctx.ablage.entferne(
    mandantId,
    verwaist.map((i) => i.hash),
  );

  const bytesAblage = verwaist.reduce((summe, i) => summe + i.groesse, 0);
  const bytesFrei = bytesAblage + inlineBytes;
  if (bytesFrei > 0) {
    ctx.steuer
      .update(zaehler)
      .set({ ablageBytes: sql`max(0, ${zaehler.ablageBytes} - ${bytesFrei})` })
      .where(eq(zaehler.mandantId, mandantId))
      .run();
  }

  fuehreAssetsNach(ctx, mandantId);
  return { dateienEntfernt: verwaist.length, bytesFrei };
}

/**
 * Der Kehrlauf: entfernt Inhalte in der Ablage, auf die kein Verweis mehr zeigt.
 *
 * **Die Auffanglinie fuer abgebrochene Vorgaenge, nicht der eigentliche Weg.** Der
 * eigentliche Weg ist `entferneKonnektor`. Wer den Kehrlauf zum Hauptweg macht, laesst
 * Bytes so lange liegen, bis jemand aufraeumt, und das ist genau das Verhalten, das die
 * Vorgabe "ungenutzte Dateien werden sofort entfernt" ausschliesst.
 */
export async function kehreAblage(ctx: Kontext, mandantId: string): Promise<number> {
  const db = ctx.mandanten.hole(mandantId);
  const bekannt = new Set(db.select({ hash: inhalte.hash }).from(inhalte).all().map((i) => i.hash));
  return ctx.ablage.kehre(mandantId, bekannt);
}
