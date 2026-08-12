# AXON Connector

Aus einer gepflegten Tabelle und hochgeladenen Dokumenten entsteht eine HTTP-Schnittstelle,
die eine DTI-Instanz ohne Nacharbeit abfragen kann. Neun Endpunkte nach
`Connector Guide/connector-1.0.0.json`, ohne dass jemand dafür etwas programmiert.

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
pnpm test                 # Vitest, Server und Oberfläche
pnpm build
pnpm e2e                  # Playwright, gegen den gebauten Dienst auf 3210
```

`pnpm e2e` setzt einen laufenden gebauten Dienst voraus (`pnpm build`, dann
`node apps/server/dist/index.js`), **nicht** den Vite-Betrieb: der CSP-Fehler in der
Aufrufkonsole war nur im gebauten Stand zu sehen. Beim ersten Mal einmal
`pnpm exec playwright install chromium`.

Die Grenze, ab der eine Excel-Datei zu groß für den Hauptfaden wird, misst
`pnpm --filter @axon-connector/server messung`. Der Lauf dauert Minuten und gehört deshalb
nicht in `pnpm test`.

## Aufbau

| Ort | Inhalt |
|---|---|
| `apps/server` | Fastify 5, better-sqlite3 mit Drizzle, die neun öffentlichen Endpunkte unter `/c/{schlüssel}/{name}` |
| `apps/web` | React 19, Vite, Tailwind 4, sechs Bereiche je Konnektor |
| `e2e` | Browserabnahme |
| `Connector Guide` | die OpenAPI, gegen die die Vertragstests messen. Sie liegt im Repo, weil die Tests die Datei lesen |
| `scripts` | einmalige Werkzeuge, etwa die Anonymisierung der Testfixture |

Drei Schichten Daten: eine Steuer-DB, je Mandant eine eigene SQLite-Datei, und die Ablage
für Dateien über 64 KB im Dateisystem, inhaltsadressiert über SHA-256.

## Wo das Übrige steht

Entscheidungen, verworfene Alternativen und Stolperfallen stehen in der Projektakte in
Obsidian unter `01 Projekte/02 Arbeit/07 AXON Connector/`. Dieses Repo enthält Code, keine
Projektgeschichte.
