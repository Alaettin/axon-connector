/**
 * Der ganze Weg, den die Einheitentests nicht gehen koennen: **von AXON Studio bis in eine
 * Mandantendatei.**
 *
 * Gepruefte Kette: der Hub kennt eine Organisation, dieser Dienst holt sie sich beim
 * Anmelden, legt dafuer einen Arbeitsbereich samt eigener Datei an, ein Konnektor darin
 * traegt sie, und nimmt der Hub die Zugehoerigkeit zurueck, ist der Zugang mit der naechsten
 * Anmeldung weg.
 *
 * Laeuft gegen einen **eigens gestarteten** Server auf einem Wegwerfverzeichnis, nicht gegen
 * den Entwicklungsstand: der Anmeldeweg braucht `AUTH_MODE=oidc`, und die vorhandene `.env`
 * steht auf `passwort`. Voraussetzungen: `pnpm build` ist gelaufen, und in der `.env` stehen
 * die OIDC-Werte der Umgebung `lokal` (Redirect `http://localhost:3210/api/auth/callback`).
 *
 * Aufruf: `node scripts/organisationen-rundlauf.mjs`
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const HUB = "https://acbkhrfzeyixxdbcbnah.supabase.co";
const HUB_KEY = "sb_publishable_O5t63aRmEYmsFQWsC2-8Xw_U_tgVW_3";
const NUTZER = { email: "axon-probe-nutzer@example.invalid", passwort: "ProbeNutzer!2026" };
const ADMIN = { email: "axon-probe-admin@example.invalid", passwort: "ProbeAdmin!2026" };
const DIENST = "http://localhost:3210";
const NAME = `Probe Organisation ${String(Date.now() % 100000)}`;

const env = Object.fromEntries(
  (await import("node:fs")).readFileSync(".env", "utf8")
    .split(/\r?\n/)
    .filter((z) => z.includes("=") && !z.trimStart().startsWith("#"))
    .map((z) => {
      const [k, ...rest] = z.split("=");
      return [k.trim(), rest.join("=").trim()];
    }),
);

const hubAn = async (zugang) =>
  await (
    await fetch(`${HUB}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: HUB_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ email: zugang.email, password: zugang.passwort }),
    })
  ).json();

const hubRest = (token, pfad, init = {}) =>
  fetch(`${HUB}/rest/v1/${pfad}`, {
    ...init,
    headers: {
      apikey: HUB_KEY,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });

const admin = await hubAn(ADMIN);
const nutzer = await hubAn(NUTZER);
if (!admin.access_token || !nutzer.access_token) {
  console.log("Anmeldung am Hub fehlgeschlagen");
  process.exit(1);
}

// 1. Der Hub bekommt eine Organisation, und der Probenutzer gehoert dazu.
const angelegt = await hubRest(admin.access_token, "hub_organisationen", {
  method: "POST",
  headers: { Prefer: "return=representation" },
  body: JSON.stringify({ name: NAME, angelegt_von: admin.user.id }),
});
const [organisation] = await angelegt.json();
console.log("1 Organisation im Hub    :", angelegt.status, organisation?.name ?? "");
if (!organisation) process.exit(1);

await hubRest(admin.access_token, "hub_organisation_mitglieder", {
  method: "POST",
  body: JSON.stringify({ organisation_id: organisation.id, user_id: nutzer.user.id }),
});

const datenverzeichnis = mkdtempSync(join(tmpdir(), "axon-connector-rundlauf-"));
const server = spawn(process.execPath, ["apps/server/dist/index.js"], {
  env: {
    ...process.env,
    NODE_ENV: "production",
    PORT: "3210",
    HOST: "127.0.0.1",
    LOG_LEVEL: "warn",
    DATA_DIR: datenverzeichnis,
    PUBLIC_BASE_URL: DIENST,
    AUTH_MODE: "oidc",
    OIDC_ISSUER: env.OIDC_ISSUER,
    OIDC_CLIENT_ID: env.OIDC_CLIENT_ID,
    OIDC_CLIENT_SECRET: env.OIDC_CLIENT_SECRET,
    OIDC_REDIRECT_URI: env.OIDC_REDIRECT_URI,
    SESSION_SECRET: env.SESSION_SECRET,
  },
  stdio: ["ignore", "pipe", "pipe"],
});
server.stderr.on("data", (d) => process.stderr.write(`[dienst] ${String(d)}`));

const warte = async (ms) => await new Promise((f) => setTimeout(f, ms));
let bereit = false;
for (let i = 0; i < 40 && !bereit; i += 1) {
  bereit = await fetch(`${DIENST}/api/health`).then((r) => r.ok).catch(() => false);
  if (!bereit) await warte(250);
}
console.log("2 Dienst gestartet       :", bereit ? "ja" : "NEIN");

/**
 * Meldet an und gibt die Sitzungskekse zurueck.
 *
 * `bild` legt zusaetzlich ein Bildschirmfoto der Konnektorliste ab. Die Wahl des
 * Arbeitsbereichs zeigt sich **nur** hier: sie erscheint erst ab dem zweiten Bereich, und
 * die Browserabnahme laeuft im Passwortbetrieb, wo es nur einen gibt. Wer sie nicht ansieht,
 * haelt sie fuer richtig.
 */
async function meldeAn(bild) {
  const browser = await chromium.launch();
  const seite = await browser.newPage();
  await seite.goto(`${DIENST}/api/auth/anmelden`, { waitUntil: "domcontentloaded" });
  const maske = seite.getByLabel("E-Mail");
  if (await maske.waitFor({ timeout: 15000 }).then(() => true).catch(() => false)) {
    await maske.fill(NUTZER.email);
    await seite.getByLabel("Passwort").fill(NUTZER.passwort);
    await seite.getByRole("button", { name: "Anmelden" }).click();
  }
  const erlauben = seite.getByRole("button", { name: /Erlauben/ });
  if (await erlauben.waitFor({ timeout: 12000 }).then(() => true).catch(() => false)) {
    await erlauben.click().catch(() => undefined);
  }
  await seite.waitForURL(/localhost:3210/, { timeout: 20000 }).catch(() => undefined);
  if (bild !== undefined) {
    await seite.goto(`${DIENST}/konnektoren`, { waitUntil: "networkidle" }).catch(() => undefined);
    await seite.screenshot({ path: bild, fullPage: false }).catch(() => undefined);
  }
  const stand = seite.url();
  const kekse = (await seite.context().cookies())
    .filter((k) => k.name.startsWith("axon_connector"))
    .map((k) => `${k.name}=${k.value}`)
    .join("; ");
  await browser.close();
  if (kekse === "") console.log("   Stand der Anmeldung   :", stand.slice(0, 160));
  return kekse;
}

const hole = async (pfad, kekse, init = {}) => {
  const r = await fetch(`${DIENST}${pfad}`, {
    ...init,
    headers: { cookie: kekse, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  return { status: r.status, body: await r.json().catch(() => null) };
};

try {
  const kekse = await meldeAn();
  console.log("3 Anmeldung ueber den Hub:", kekse === "" ? "KEIN COOKIE" : "ok");
  if (kekse === "") throw new Error("ohne Sitzung geht es nicht weiter");

  const ich = await hole("/api/auth/me", kekse);
  const bereiche = ich.body?.arbeitsbereiche ?? [];
  console.log("4 Arbeitsbereiche        :", ich.status, JSON.stringify(bereiche.map((b) => b.name)));
  /*
   * Gesucht wird **nach Namen dieses Laufs**, nicht nach "der erste mit Organisation": ein
   * Rueckstand aus einem abgebrochenen Lauf ist sonst der Bereich, in dem gearbeitet wird,
   * und der Rundlauf misst danach die falsche Organisation. Genau das ist am 07.09.2026
   * passiert.
   */
  const org = bereiche.find((b) => b.name === NAME);
  console.log("   Organisation dabei    :", org === undefined ? "NEIN" : "ja");
  const fremde = bereiche.filter((b) => b.organisation === true && b.name !== NAME);
  if (fremde.length > 0) {
    console.log("   ACHTUNG, Rueckstaende :", JSON.stringify(fremde.map((b) => b.name)));
  }
  console.log("   Persoenlicher zuerst  :", bereiche[0]?.organisation === false ? "ja" : "NEIN");

  const neu = await hole("/api/konnektoren", kekse, {
    method: "POST",
    body: JSON.stringify({ name: "geteilt", arbeitsbereich: org?.id }),
  });
  console.log("5 Konnektor der Orga     :", neu.status, neu.body?.fehler ?? "ok");

  const liste = await hole("/api/konnektoren", kekse);
  const zeile = (liste.body?.konnektoren ?? []).find((k) => k.id === neu.body?.id);
  console.log("6 Traegt die Organisation:", zeile?.arbeitsbereich?.name === NAME ? "ja" : "NEIN");

  // Jetzt gibt es zwei Bereiche und einen Konnektor darin: das ist der Moment, in dem die
  // Liste etwas zu zeigen hat.
  const bild = join("test-results", "arbeitsbereiche.png");
  await meldeAn(bild);
  console.log("6b Bildschirmfoto        :", bild);

  const dateien = readdirSync(join(datenverzeichnis, "mandanten")).filter((d) => d.endsWith(".db"));
  // Der Kern der Datenhaltung: ein Arbeitsbereich ist **eine Datei**, nicht eine Spalte.
  console.log(
    "7 Datei je Arbeitsbereich:",
    dateien.length === bereiche.length
      ? `ja (${String(dateien.length)})`
      : `NEIN (${String(dateien.length)} Dateien, ${String(bereiche.length)} Bereiche)`,
  );

  // 8. Der Hub nimmt die Zugehoerigkeit zurueck. Wirksam mit der naechsten Anmeldung.
  const weg = await hubRest(
    admin.access_token,
    `hub_organisation_mitglieder?organisation_id=eq.${organisation.id}&user_id=eq.${nutzer.user.id}`,
    { method: "DELETE" },
  );
  console.log("8 Zugehoerigkeit zurueck :", weg.status);

  const zweite = await meldeAn();
  const danach = await hole("/api/auth/me", zweite);
  console.log("9 Nach der Anmeldung     :", JSON.stringify((danach.body?.arbeitsbereiche ?? []).map((b) => b.name)));
  const konnektor = await hole(`/api/konnektoren/${neu.body?.id ?? ""}`, zweite);
  console.log("   Konnektor jetzt       :", konnektor.status, konnektor.status === 404 ? "404, richtig" : "SICHTBAR");
} finally {
  server.kill();
  await hubRest(admin.access_token, `hub_organisationen?id=eq.${organisation.id}`, {
    method: "DELETE",
  });
  rmSync(datenverzeichnis, { recursive: true, force: true });
  console.log("\nAufgeraeumt: Organisation im Hub geloescht, Wegwerfverzeichnis entfernt.");
}
