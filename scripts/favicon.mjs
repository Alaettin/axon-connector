// Erzeugt favicon.png (32 px) und apple-touch-icon.png (180 px) aus der X-Marke im Logo.
//   node scripts/favicon.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
const REPO = fileURLToPath(new URL("..", import.meta.url)).replace(/[\\/]$/, "");

const quelle = readFileSync(REPO + "/apps/web/src/assets/axon-connector.png").toString("base64");
const b = await chromium.launch();
const p = await b.newPage();
const ergebnis = await p.evaluate(async (daten) => {
  const img = new Image();
  img.src = "data:image/png;base64," + daten;
  await img.decode();
  // Spalten bis zur ersten ganz leeren Spalte suchen: das ist die X-Marke.
  const c = document.createElement("canvas");
  c.width = img.width; c.height = img.height;
  const x = c.getContext("2d");
  x.drawImage(img, 0, 0);
  const px = x.getImageData(0, 0, img.width, img.height).data;
  const belegt = (sp) => { for (let y = 0; y < img.height; y++) if (px[(y * img.width + sp) * 4 + 3] > 8) return true; return false; };
  let start = 0; while (!belegt(start)) start++;
  let ende = start; while (belegt(ende)) ende++;
  let oben = 0, unten = img.height - 1;
  const zeileBelegt = (y) => { for (let s = start; s < ende; s++) if (px[(y * img.width + s) * 4 + 3] > 8) return true; return false; };
  while (!zeileBelegt(oben)) oben++;
  while (!zeileBelegt(unten)) unten--;
  const w = ende - start, h = unten - oben + 1;
  const out = {};
  for (const groesse of [32, 180]) {
    const o = document.createElement("canvas");
    o.width = groesse; o.height = groesse;
    const g = o.getContext("2d");
    g.fillStyle = "#ffffff";
    const r = groesse * 0.2;
    g.beginPath(); g.roundRect(0, 0, groesse, groesse, r); g.fill();
    const rand = groesse * 0.16;
    const f = Math.min((groesse - 2 * rand) / w, (groesse - 2 * rand) / h);
    g.imageSmoothingQuality = "high";
    g.drawImage(c, start, oben, w, h, (groesse - w * f) / 2, (groesse - h * f) / 2, w * f, h * f);
    out[groesse] = o.toDataURL("image/png").split(",")[1];
  }
  return { out, w, h, start, ende };
}, quelle);
writeFileSync(REPO + "/apps/web/public/favicon.png", Buffer.from(ergebnis.out[32], "base64"));
writeFileSync(REPO + "/apps/web/public/apple-touch-icon.png", Buffer.from(ergebnis.out[180], "base64"));
await b.close();
