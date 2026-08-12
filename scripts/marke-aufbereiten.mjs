import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

/**
 * Macht aus der Logodatei die Marke der Anwendung.
 *
 * Die Vorlage ist 1536 x 1024 mit weiten leeren Raendern und 776 KB gross. So eingebunden
 * waere sie ein Vielfaches des gesamten uebrigen Startbuendels, und die Raender wuerden die
 * Kopfzeile auseinanderziehen. Also: durchsichtige Raender abschneiden, auf die doppelte
 * Anzeigehoehe verkleinern, neu schreiben.
 *
 * **Warum Chromium und keine Bildbibliothek:** `sharp` ist ein natives Paket, das auf Windows
 * eigene Bauwerkzeuge verlangt, und es waere fuer genau einen Handgriff im Bestand. Playwright
 * liegt ohnehin da, weil die Abnahme damit laeuft.
 *
 *   node scripts/marke-aufbereiten.mjs
 *
 * Die Vorlage bleibt draussen, dieses Skript kommt mit, damit der Vorgang nachvollziehbar ist.
 */

const QUELLE = "C:/Users/alaet/OneDrive/Desktop/logo axon connector.png";
const ZIEL = fileURLToPath(new URL("../apps/web/src/assets/axon-connector.png", import.meta.url));
const VORSCHAU = fileURLToPath(new URL("../marke-vorschau.png", import.meta.url));

/** Anzeigehoehe in der Kopfzeile mal zwei, fuer Bildschirme mit doppelter Punktdichte. */
const ZIELHOEHE = 88;

/** Ab dieser Deckkraft zaehlt ein Punkt als belegt. Unter 8 ist nur noch Schleier. */
const SCHWELLE = 8;

const browser = await chromium.launch();
const seite = await browser.newPage();

const ergebnis = await seite.evaluate(
  async ([datei, zielhoehe, schwelle]) => {
    const bild = new Image();
    await new Promise((fertig, fehler) => {
      bild.onload = fertig;
      bild.onerror = () => fehler(new Error("Bild nicht lesbar"));
      bild.src = datei;
    });

    const roh = document.createElement("canvas");
    roh.width = bild.naturalWidth;
    roh.height = bild.naturalHeight;
    const rk = roh.getContext("2d");
    rk.drawImage(bild, 0, 0);
    const punkte = rk.getImageData(0, 0, roh.width, roh.height).data;

    // Rahmen der belegten Flaeche suchen.
    let links = roh.width;
    let rechts = -1;
    let oben = roh.height;
    let unten = -1;
    for (let y = 0; y < roh.height; y += 1) {
      for (let x = 0; x < roh.width; x += 1) {
        if (punkte[(y * roh.width + x) * 4 + 3] < schwelle) continue;
        if (x < links) links = x;
        if (x > rechts) rechts = x;
        if (y < oben) oben = y;
        if (y > unten) unten = y;
      }
    }
    if (rechts < 0) throw new Error("Die Vorlage ist vollstaendig durchsichtig.");

    const breite = rechts - links + 1;
    const hoehe = unten - oben + 1;
    const faktor = zielhoehe / hoehe;
    const zielbreite = Math.round(breite * faktor);

    const ziel = document.createElement("canvas");
    ziel.width = zielbreite;
    ziel.height = zielhoehe;
    const zk = ziel.getContext("2d");
    zk.imageSmoothingQuality = "high";
    zk.drawImage(roh, links, oben, breite, hoehe, 0, 0, zielbreite, zielhoehe);

    /*
     * Die Vorlage ist fuer einen **hellen** Grund gezeichnet: das Signet und der Schriftzug
     * AXON sind schwarz und verschwinden auf dem Blau der Anwendung. Also die weisse Fassung
     * daraus ableiten, so wie der AXON Editor eine eigene Datei dafuer hat.
     *
     * Umgefaerbt wird nur, was **unbunt und dunkel** ist. Das Tuerkis hat eine hohe Buntheit
     * und bleibt unangetastet; ohne diese zweite Bedingung wuerde es mit weiss werden, und
     * uebrig bliebe ein einfarbiges Logo.
     */
    const flaeche = zk.getImageData(0, 0, zielbreite, zielhoehe);
    const p = flaeche.data;
    for (let i = 0; i < p.length; i += 4) {
      if (p[i + 3] === 0) continue;
      const hoch = Math.max(p[i], p[i + 1], p[i + 2]);
      const tief = Math.min(p[i], p[i + 1], p[i + 2]);
      const buntheit = hoch - tief;
      const helligkeit = 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2];
      if (buntheit < 40 && helligkeit < 140) {
        p[i] = 255;
        p[i + 1] = 255;
        p[i + 2] = 255;
      }
    }
    zk.putImageData(flaeche, 0, 0);

    // Dazu eine Vorschau auf dem echten Grund: ein Logo, das auf dem Blau verschwindet,
    // sieht man nur auf dem Blau.
    const probe = document.createElement("canvas");
    probe.width = zielbreite + 80;
    probe.height = zielhoehe + 60;
    const pk = probe.getContext("2d");
    pk.fillStyle = "#071F45";
    pk.fillRect(0, 0, probe.width, probe.height);
    pk.drawImage(ziel, 40, 30);

    return {
      links,
      oben,
      breite,
      hoehe,
      zielbreite,
      zielhoehe,
      png: ziel.toDataURL("image/png"),
      vorschau: probe.toDataURL("image/png"),
    };
  },
  [
    `data:image/png;base64,${(await import("node:fs")).readFileSync(QUELLE).toString("base64")}`,
    ZIELHOEHE,
    SCHWELLE,
  ],
);

await browser.close();

const alsPuffer = (datenUrl) => Buffer.from(datenUrl.split(",")[1], "base64");

mkdirSync(dirname(ZIEL), { recursive: true });
writeFileSync(ZIEL, alsPuffer(ergebnis.png));
writeFileSync(VORSCHAU, alsPuffer(ergebnis.vorschau));

console.log(
  `Belegte Flaeche der Vorlage: ${ergebnis.breite} x ${ergebnis.hoehe}, ` +
    `ab (${ergebnis.links}, ${ergebnis.oben}).`,
);
console.log(`Geschrieben: ${ZIEL} (${ergebnis.zielbreite} x ${ergebnis.zielhoehe})`);
console.log(`Vorschau auf #071F45: ${VORSCHAU}`);
