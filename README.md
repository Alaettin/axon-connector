# AXON Connector

Aus einer gepflegten Tabelle und hochgeladenen Dokumenten entsteht eine HTTP-Schnittstelle,
die eine DTI-Instanz ohne Nacharbeit abfragen kann. Neun Endpunkte nach dem Connector Guide
der DTI (`connector-1.0.0.json`), ohne dass jemand dafür etwas programmiert.

Teil der AXON-Familie neben AXON Studio (Anmeldung und Kachelwand) und AXON Editor.

## Loslegen

```
pnpm install
cp .env.example .env      # SESSION_SECRET setzen, mindestens 32 Zeichen
pnpm migrationen          # nur nötig, wenn Schemadateien geändert wurden
pnpm dev:server           # Dienst auf 3210
pnpm dev                  # Oberfläche auf 5283
```

Unter Windows tut `start.bat` dasselbe in einem Rutsch. Der Dienst **hält beim Start an**,
wenn `SESSION_SECRET` fehlt oder zu kurz ist, oder wenn `AUTH_MODE=oidc` gesetzt ist und
eine der vier OIDC-Angaben fehlt. Eine Anwendung, die mit halber Konfiguration anläuft und
erst beim ersten Zugriff scheitert, kostet mehr als ein abgebrochener Start.

3210 und 5283 stehen bewusst neben dem AXON Editor (3200 und 5273), damit beide gleichzeitig
laufen können.

## Prüfen

```
pnpm lint
pnpm typecheck
pnpm test                 # Vitest: Dienst und Logik der Oberfläche, keine Bildschirme
pnpm build
pnpm e2e                  # Playwright gegen den gebauten Dienst auf 3210, mit axe (WCAG 2.1 AA)
```

`pnpm e2e` setzt einen laufenden gebauten Dienst voraus (`pnpm build`, dann
`node apps/server/dist/index.js`), **nicht** den Vite-Betrieb: der CSP-Fehler in der
Aufrufkonsole war nur im gebauten Stand zu sehen. Beim ersten Mal einmal
`pnpm exec playwright install chromium`. Die Abnahme meldet sich an; die Anmeldegrenze
(10 Versuche je 15 Minuten) setzt erst ein Neustart des Dienstes zurück.

Die Vertragstests (`apps/server/test/vertrag.test.ts`) messen gegen
`Connector Guide/connector-1.0.0.json`. Der Ordner ist ein fremdes Dokument und liegt
**nicht** im Repo: fehlt er, überspringen sich die Tests mit Grund. In einem frischen Klon
also erst den Guide daneben legen, sonst prüft niemand gegen die Spec.

Die Grenze, ab der eine Excel-Datei zu groß für den Hauptfaden wird, misst
`pnpm --filter @axon-connector/server messung`. Der Lauf dauert Minuten und gehört deshalb
nicht in `pnpm test`.

## Aufbau

| Ort | Inhalt |
|---|---|
| `apps/server` | Fastify 5, better-sqlite3 mit Drizzle, die neun öffentlichen Endpunkte unter `/c/{schlüssel}/{name}` |
| `apps/web` | React 19, Vite, Tailwind 4, sechs Bereiche je Konnektor |
| `e2e` | Browserabnahme |
| `scripts` | Werkzeuge und Rundläufe, etwa `organisationen-rundlauf.mjs` gegen den echten Hub |

Drei Schichten Daten: eine Steuer-DB, je Mandant eine eigene SQLite-Datei, und die Ablage
für Dateien über 64 KB im Dateisystem, inhaltsadressiert über SHA-256.

## Was die Oberfläche bietet

- **Konnektorliste**: Name frei wählbar (Anzeigename), daraus ein Kürzel für die Adresse;
  Beispielkonnektor mit einem Klick; ZIP eines ganzen Konnektors einlesen.
- **Papierkorb**: Entfernte Konnektoren bleiben 30 Tage wiederherstellbar, ihr Kürzel bleibt
  so lange reserviert.
- **Erste Schritte**: Leiste mit drei Schritten (Datenmodell, Assets, erster Abruf), die
  Häkchen kommen aus dem echten Zustand.
- **Hinweise im Raster**: Assets ohne Werte, fehlende Dokumente, Werte ohne Sprache, mit
  Sprung zur Zelle.
- **Verlauf** je Konnektor (wer, wann, was) in den Einstellungen.
- **Import und Export** in den Einstellungen: Excel im Format des Excel Connectors und ZIP
  des ganzen Konnektors.
- Deutsch und Englisch, Anrede unpersönlich.

**Keine automatische Sicherung.** Die Daten liegen in SQLite-Dateien und der Ablage auf dem
Volume; gesichert wird über den ZIP-Export je Konnektor oder eine Sicherung des Volumes.

## Arbeitsbereiche

Ein Nutzer hat seinen eigenen Arbeitsbereich, und dazu je einen für jede **Organisation**,
in der AXON Studio ihn führt. Beim Anlegen eines Konnektors wählt er, wohin er gehört;
vorausgewählt ist der eigene. Was der Organisation gehört, sehen und bearbeiten alle ihre
Mitglieder, ohne Abstufung.

Ein Arbeitsbereich ist **eine Datei**, auch der einer Organisation. Ein geteilter Konnektor
in der Datei einer Person wäre ein Zugriff über eine Dateigrenze hinweg, also wieder eine
Bedingung, die man vergessen kann; genau die vermeidet die Datenhaltung.

Die Zugehörigkeit kommt **bei der Anmeldung** vom Hub (`konto`, Handlung `organisationen`)
und wird in `mandanten.organisation_id` und `mitgliedschaften` nachgezogen. Eine Änderung
dort wirkt also mit der nächsten Anmeldung, nicht sofort: der Hub entscheidet, wer
hereinkommt, nicht im Minutentakt, wer drinnen bleibt. Antwortet er nicht, bleibt es bei den
Bereichen, die der Nutzer schon hat.

Belegt von `node scripts/organisationen-rundlauf.mjs`: der ganze Weg vom Hub bis in die
zweite Mandantendatei, samt der Gegenprobe, dass eine zurückgenommene Zugehörigkeit den
Konnektor mit der nächsten Anmeldung auf 404 setzt. Der Lauf braucht `pnpm build` und die
OIDC-Werte der Umgebung `lokal` in der `.env`.

## Wo das Übrige steht

Entscheidungen, verworfene Alternativen und Stolperfallen stehen in der Projektakte in
Outline (`outline.adogan.de`) unter `01 Projekte → 02 Arbeit → 07 AXON Connector`. Dieses
Repo enthält Code, keine Projektgeschichte.
