import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { kontingente, konnektoren, mandanten, mitgliedschaften, zaehler } from "../db/schema.steuer.js";
import { kontingentErschoepft, stillgelegt } from "../errors.js";
import type { Kontext } from "../kontext.js";
import type { Organisation } from "./organisationen.js";

export interface Mandant {
  readonly id: string;
  readonly name: string;
  readonly status: string;
  /** Die Kennung der Organisation aus AXON Studio, oder `null` beim persoenlichen Bereich. */
  readonly organisationId?: string | null;
}

/**
 * Sorgt dafuer, dass es zu diesem Nutzer einen Arbeitsbereich gibt, und gibt ihn zurueck.
 *
 * **Bei der ersten Anmeldung entsteht genau einer je Nutzer**, samt Datei und
 * Kontingenten. Die Oberflaeche kennt keine Umschaltung, das Wort "Mandant" taucht dort
 * nicht auf; wer nur einen hat, soll es gar nicht lernen muessen.
 *
 * Idempotent, und das ist Absicht: aufgerufen wird es bei jeder Anmeldung **und** beim
 * Aufloesen einer bestehenden Sitzung. Ein gueltiges Cookie auf einer leeren Datenbank
 * (frisches Volume, zurueckgesetzte Entwicklungsumgebung) darf nicht in einem 500er enden.
 */
export function sicherstellenMandant(ctx: Kontext, nutzerId: string, anzeigename: string): Mandant {
  const vorhanden = ctx.steuer
    .select({ id: mandanten.id, name: mandanten.name, status: mandanten.status })
    .from(mitgliedschaften)
    .innerJoin(mandanten, eq(mandanten.id, mitgliedschaften.mandantId))
    .where(and(eq(mitgliedschaften.nutzerId, nutzerId), isNull(mandanten.organisationId)))
    .get();
  if (vorhanden !== undefined) {
    // Die Datei wird auch hier angefasst: sie kann fehlen, obwohl die Zeile steht, etwa
    // nach einem Umzug. `hole` legt sie an und migriert sie.
    ctx.mandanten.hole(vorhanden.id);
    return vorhanden;
  }

  const id = randomUUID();
  const name = anzeigename.trim() === "" ? "Arbeitsbereich" : `Arbeitsbereich von ${anzeigename}`;

  ctx.steuer.transaction((tx) => {
    tx.insert(mandanten).values({ id, name }).run();
    tx.insert(mitgliedschaften).values({ mandantId: id, nutzerId }).run();
    tx.insert(kontingente).values({ mandantId: id }).run();
    tx.insert(zaehler).values({ mandantId: id }).run();
  });

  /*
   * Erst die Steuer-DB, dann die Datei. Andersherum bliebe im Fehlerfall eine
   * Mandantendatei ohne Eintrag stehen, die niemand mehr findet. So bleibt im schlimmsten
   * Fall ein Eintrag ohne Datei, und den legt der naechste Zugriff an.
   */
  ctx.mandanten.hole(id);
  return { id, name, status: "aktiv" };
}

/**
 * Der Arbeitsbereich zu einer Sitzung.
 *
 * Wirft 503, wenn er stillgelegt ist. Ein stillgelegter Mandant **behaelt seine Daten**,
 * geloescht wird nichts automatisch; nur antwortet nichts mehr.
 */
export function mandantVon(ctx: Kontext, nutzerId: string, anzeigename: string): Mandant {
  const mandant = sicherstellenMandant(ctx, nutzerId, anzeigename);
  if (mandant.status !== "aktiv") throw stillgelegt();
  return mandant;
}

/**
 * Die Arbeitsbereiche eines Nutzers: sein eigener und die seiner Organisationen.
 *
 * Der persoenliche steht **vorn**. Er ist die Vorgabe beim Anlegen, und eine Liste, deren
 * Reihenfolge sich mit den Namen der Organisationen aendert, waere eine Vorgabe, die wandert.
 */
export function arbeitsbereicheVon(ctx: Kontext, nutzerId: string, anzeigename: string): Mandant[] {
  const eigener = sicherstellenMandant(ctx, nutzerId, anzeigename);
  const weitere = ctx.steuer
    .select({
      id: mandanten.id,
      name: mandanten.name,
      status: mandanten.status,
      organisationId: mandanten.organisationId,
    })
    .from(mitgliedschaften)
    .innerJoin(mandanten, eq(mandanten.id, mitgliedschaften.mandantId))
    .where(eq(mitgliedschaften.nutzerId, nutzerId))
    .all()
    .filter((m) => m.organisationId !== null)
    .sort((a, b) => a.name.localeCompare(b.name, "de"));

  return [{ ...eigener, organisationId: null }, ...weitere];
}

/**
 * Darf dieser Nutzer in diesem Arbeitsbereich arbeiten?
 *
 * Die eine Frage, an der alles haengt, deshalb steht sie hier und nicht in den Routen. Sie
 * fragt die Mitgliedschaft, nicht die Sitzung: wer aus einer Organisation genommen wird,
 * verliert den Zugang mit seiner naechsten Anmeldung, und bis dahin gilt die Zeile in der
 * Steuer-DB.
 */
export function darfNutzen(ctx: Kontext, nutzerId: string, mandantId: string): boolean {
  return (
    ctx.steuer
      .select({ mandantId: mitgliedschaften.mandantId })
      .from(mitgliedschaften)
      .where(
        and(eq(mitgliedschaften.nutzerId, nutzerId), eq(mitgliedschaften.mandantId, mandantId)),
      )
      .get() !== undefined
  );
}

/**
 * Wirft 503, wenn dieser Arbeitsbereich stillgelegt ist.
 *
 * `mandantVon` tut das fuer den persoenlichen Bereich; seit es die der Organisationen gibt,
 * braucht auch der aufgeloeste Bereich dieselbe Frage, sonst gaelte die Stilllegung nur fuer
 * die Haelfte der Bereiche.
 */
export function pruefeAktiv(ctx: Kontext, mandantId: string): void {
  const zeile = ctx.steuer
    .select({ status: mandanten.status })
    .from(mandanten)
    .where(eq(mandanten.id, mandantId))
    .get();
  if (zeile !== undefined && zeile.status !== "aktiv") throw stillgelegt();
}

/** Zu welchem Arbeitsbereich gehoert dieser Konnektor? `null`, wenn es ihn nicht gibt. */
export function mandantVonKonnektor(ctx: Kontext, konnektorId: string): string | null {
  const zeile = ctx.steuer
    .select({ mandantId: konnektoren.mandantId })
    .from(konnektoren)
    .where(eq(konnektoren.id, konnektorId))
    .get();
  return zeile?.mandantId ?? null;
}

/**
 * Zieht die Arbeitsbereiche der Organisationen nach, so wie der Hub sie meldet.
 *
 * Wird bei der Anmeldung aufgerufen, mit `null`, wenn der Hub nicht geantwortet hat: dann
 * bleibt alles, wie es ist. Sonst gilt seine Liste:
 *
 * * eine Organisation ohne Arbeitsbereich bekommt einen, samt Kontingenten und Zaehlern;
 * * ein umbenannter Bereich wird umbenannt, der Hub fuehrt den Namen;
 * * fehlt die Mitgliedschaft, wird sie eingefuegt;
 * * **eine Mitgliedschaft in einem Organisationsbereich, den der Hub nicht mehr nennt, wird
 *   entfernt.** Der Mandant und seine Daten bleiben stehen: hier endet ein Zugang, es wird
 *   nichts geloescht. Der persoenliche Bereich ist davon nie betroffen.
 */
export function sicherstellenArbeitsbereiche(
  ctx: Kontext,
  nutzerId: string,
  anzeigename: string,
  organisationen: readonly Organisation[] | null,
): void {
  sicherstellenMandant(ctx, nutzerId, anzeigename);
  if (organisationen === null) return;

  for (const organisation of organisationen) {
    const vorhanden = ctx.steuer
      .select({ id: mandanten.id, name: mandanten.name })
      .from(mandanten)
      .where(eq(mandanten.organisationId, organisation.id))
      .get();

    const id = vorhanden?.id ?? randomUUID();
    if (vorhanden === undefined) {
      ctx.steuer.transaction((tx) => {
        tx.insert(mandanten)
          .values({ id, name: organisation.name, organisationId: organisation.id })
          .run();
        tx.insert(kontingente).values({ mandantId: id }).run();
        tx.insert(zaehler).values({ mandantId: id }).run();
      });
      // Erst die Steuer-DB, dann die Datei, wie beim persoenlichen Bereich.
      ctx.mandanten.hole(id);
    } else if (vorhanden.name !== organisation.name) {
      ctx.steuer.update(mandanten).set({ name: organisation.name }).where(eq(mandanten.id, id)).run();
    }

    const dabei = ctx.steuer
      .select({ nutzerId: mitgliedschaften.nutzerId })
      .from(mitgliedschaften)
      .where(and(eq(mitgliedschaften.mandantId, id), eq(mitgliedschaften.nutzerId, nutzerId)))
      .get();
    if (dabei === undefined) {
      ctx.steuer.insert(mitgliedschaften).values({ mandantId: id, nutzerId }).run();
    }
  }

  /*
   * Was der Hub nicht mehr nennt, gilt nicht mehr. Ohne diesen Schritt bliebe eine
   * Zugehoerigkeit bestehen, die dort laengst zurueckgenommen wurde, und der gemeinsame
   * Arbeitsbereich stuende jemandem offen, der nicht mehr dazugehoert.
   */
  const bleibende = organisationen.map((o) => o.id);
  const kennungen = ctx.steuer
    .select({ mandantId: mandanten.id, organisationId: mandanten.organisationId })
    .from(mitgliedschaften)
    .innerJoin(mandanten, eq(mandanten.id, mitgliedschaften.mandantId))
    .where(eq(mitgliedschaften.nutzerId, nutzerId))
    .all()
    /*
     * Der persoenliche Bereich traegt keine Organisation und faellt hier **immer** heraus.
     * Das steht als Filter da und nicht als SQL-Bedingung: `organisation_id not in (...)`
     * ist fuer NULL weder wahr noch falsch, und bei einer leeren Liste haette die Bedingung
     * ganz gefehlt. Dann haette der Lauf jede Mitgliedschaft entfernt, auch die eigene.
     */
    .filter((z) => z.organisationId !== null && !bleibende.includes(z.organisationId))
    .map((z) => z.mandantId);
  if (kennungen.length > 0) {
    ctx.steuer
      .delete(mitgliedschaften)
      .where(
        and(eq(mitgliedschaften.nutzerId, nutzerId), inArray(mitgliedschaften.mandantId, kennungen)),
      )
      .run();
  }
}

/** Wie viele Assets liegen in diesem Arbeitsbereich, ueber alle Konnektoren? Gezaehlt, nicht gefuehrt. */
export function zaehleAssets(ctx: Kontext, mandantId: string): number {
  const db = ctx.mandanten.hole(mandantId);
  return db.all<{ n: number }>(sql`select count(*) as n from items`).at(0)?.n ?? 0;
}

/**
 * Setzt den Asset-Zaehler auf den gezaehlten Stand.
 *
 * **Absolut, nicht per Delta.** Der Zaehler wurde bis zum 11.12.2026 nie geschrieben und
 * stand ueberall auf 0; ein Delta haette diesen Fehler mitgeschleppt, ein Nachzaehlen heilt
 * ihn beim ersten Schreiben. Ein `count(*)` ueber `items` ist auch bei fuenfzigtausend
 * Zeilen eine Sache von Millisekunden.
 */
export function fuehreAssetsNach(ctx: Kontext, mandantId: string): void {
  ctx.steuer
    .update(zaehler)
    .set({ assets: zaehleAssets(ctx, mandantId) })
    .where(eq(zaehler.mandantId, mandantId))
    .run();
}

/**
 * Wirft, wenn ein Schreibvorgang den Bestand **ueber** die Asset-Grenze wachsen liesse.
 *
 * Nur Wachstum wird abgelehnt. Ein Bestand, der schon darueber liegt (etwa weil die Grenze
 * gesenkt wurde), bleibt les- und bearbeitbar; sonst saesse jemand vor Daten, die er nicht
 * einmal mehr verkleinern darf.
 */
export function pruefeAssetGrenze(
  ctx: Kontext,
  mandantId: string,
  vorher: number,
  nachher: number,
): void {
  if (nachher <= vorher) return;
  const grenze =
    ctx.steuer
      .select({ max: kontingente.maxAssets })
      .from(kontingente)
      .where(eq(kontingente.mandantId, mandantId))
      .get()?.max ?? Number.POSITIVE_INFINITY;
  if (nachher > grenze) {
    throw kontingentErschoepft(`The quota of ${String(grenze)} assets would be exceeded.`, {
      wert: "assets",
      belegt: vorher,
      grenze,
      angefragt: nachher,
    });
  }
}

export interface Kontingentstand {
  readonly konnektoren: { belegt: number; grenze: number };
  readonly ablageBytes: { belegt: number; grenze: number };
  readonly assets: { belegt: number; grenze: number };
}

/**
 * Der Stand der Kontingente.
 *
 * Aus mitgefuehrten Zaehlern, nicht aus einem Faecherlauf ueber alle Mandantendateien.
 * Das ist der benannte Preis der Trennung, und fuer drei Zahlen ist er billig.
 */
export function kontingentstand(ctx: Kontext, mandantId: string): Kontingentstand {
  const grenzen = ctx.steuer
    .select()
    .from(kontingente)
    .where(eq(kontingente.mandantId, mandantId))
    .get();
  const stand = ctx.steuer.select().from(zaehler).where(eq(zaehler.mandantId, mandantId)).get();
  return {
    konnektoren: { belegt: stand?.konnektoren ?? 0, grenze: grenzen?.maxKonnektoren ?? 0 },
    ablageBytes: { belegt: stand?.ablageBytes ?? 0, grenze: grenzen?.maxAblageBytes ?? 0 },
    assets: { belegt: stand?.assets ?? 0, grenze: grenzen?.maxAssets ?? 0 },
  };
}
