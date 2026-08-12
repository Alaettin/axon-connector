import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Ablage } from "./ablage.js";

/**
 * Die Ablage auf dem Dateisystem des Volumes.
 *
 * Ein Dateisystem **ist** bereits ein Objektspeicher, und Ausliefern geht ohne Kopie durch
 * den Prozessspeicher. Verworfen wurde eine dritte SQLite fuer Blobs (macht Sicherung und
 * Export langsam und jeden Abruf zu einer Kopie) und MinIO als zweiter Container (loest
 * kein Platzproblem, schreibt auf dieselbe Platte, kostet Arbeitsspeicher).
 *
 * Aufbau: `<wurzel>/<mandantId>/<hash[0:2]>/<hash>`. Die zwei Zeichen als
 * Zwischenverzeichnis halten die Eintraege je Verzeichnis klein; ein Verzeichnis mit
 * hunderttausend Dateien ist auf jedem Dateisystem unangenehm.
 *
 * Die Ablage liegt **je Mandant**, nicht global. Eine gemeinsame Ablage waere wieder eine
 * Grenze auf einer Spalte statt auf einer Datei, und das ist genau das Muster, das dieser
 * Entwurf vermeidet. Der Preis ist doppelte Speicherung derselben Datei in zwei
 * Arbeitsbereichen, und das ist ein guter Preis.
 */
export class DateisystemAblage implements Ablage {
  constructor(private readonly wurzel: string) {}

  private mandantVerzeichnis(mandantId: string): string {
    if (!/^[A-Za-z0-9_-]+$/.test(mandantId)) {
      throw new Error(`Unzulaessige Mandantenkennung: ${mandantId}`);
    }
    return join(this.wurzel, mandantId);
  }

  private pfadVon(mandantId: string, hash: string): string {
    // Ein Hash aus `createHash("sha256").digest("hex")` ist immer 64 Hexzeichen. Wenn
    // hier etwas anderes ankommt, kommt es nicht von uns.
    if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error(`Kein SHA-256-Hash: ${hash}`);
    return join(this.mandantVerzeichnis(mandantId), hash.slice(0, 2), hash);
  }

  async schreibe(mandantId: string, daten: Buffer): Promise<{ hash: string; groesse: number }> {
    const hash = createHash("sha256").update(daten).digest("hex");
    const ziel = this.pfadVon(mandantId, hash);

    if (await this.vorhanden(mandantId, hash)) return { hash, groesse: daten.byteLength };

    await mkdir(join(this.mandantVerzeichnis(mandantId), hash.slice(0, 2)), { recursive: true });
    /*
     * Erst unter einem Wegwerfnamen schreiben, dann umbenennen. `rename` ist innerhalb
     * eines Dateisystems atomar: entweder liegt die Datei vollstaendig da oder gar nicht.
     * Ohne diesen Umweg koennte ein abgebrochener Schreibvorgang eine halbe Datei unter
     * einem Hash hinterlassen, der etwas anderes verspricht, und genau darauf verlaesst
     * sich die Inhaltsadressierung.
     */
    const zwischen = `${ziel}.${randomUUID()}.teil`;
    await writeFile(zwischen, daten);
    await rename(zwischen, ziel);
    return { hash, groesse: daten.byteLength };
  }

  async lies(mandantId: string, hash: string): Promise<Buffer> {
    return readFile(this.pfadVon(mandantId, hash));
  }

  async vorhanden(mandantId: string, hash: string): Promise<boolean> {
    try {
      await stat(this.pfadVon(mandantId, hash));
      return true;
    } catch {
      return false;
    }
  }

  async entferne(mandantId: string, hashes: readonly string[]): Promise<void> {
    for (const hash of hashes) {
      await rm(this.pfadVon(mandantId, hash), { force: true });
    }
  }

  async entferneMandant(mandantId: string): Promise<void> {
    await rm(this.mandantVerzeichnis(mandantId), { recursive: true, force: true });
  }

  async kehre(mandantId: string, bekannt: ReadonlySet<string>): Promise<number> {
    const wurzel = this.mandantVerzeichnis(mandantId);
    let entfernt = 0;
    let faecher: string[];
    try {
      faecher = await readdir(wurzel);
    } catch {
      return 0; // Der Mandant hat noch nie eine grosse Datei abgelegt.
    }

    for (const fach of faecher) {
      let eintraege: string[];
      try {
        eintraege = await readdir(join(wurzel, fach));
      } catch {
        continue;
      }
      for (const eintrag of eintraege) {
        /*
         * Ein `.teil` ist ein abgebrochener Schreibvorgang. Er traegt keinen gueltigen
         * Hash und steht in keiner Datenbank, also faellt er hier mit heraus. Genau
         * dafuer gibt es den Kehrlauf.
         */
        if (bekannt.has(eintrag)) continue;
        await rm(join(wurzel, fach, eintrag), { force: true });
        entfernt += 1;
      }
    }
    return entfernt;
  }
}
