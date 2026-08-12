@echo off
setlocal
cd /d "%~dp0"

echo ======================================
echo  AXON Connector: Entwicklungsumgebung
echo ======================================
echo.

where pnpm >nul 2>&1
if errorlevel 1 (
  echo FEHLER: pnpm wurde nicht gefunden. Erst "corepack enable" ausfuehren.
  pause
  exit /b 1
)

REM Eine .env aus Platzhaltern ist schlimmer als keine: die Anwendung startet damit
REM anstandslos, aber die Anmeldung geht mit einem Beispielpasswort und das
REM Sitzungsgeheimnis steht im Repo. Deshalb anlegen und **anhalten**, nicht weiterlaufen.
if not exist ".env" (
  echo .env fehlt und wurde aus .env.example angelegt.
  copy /y ".env.example" ".env" >nul
  echo.
  echo Bitte jetzt in der .env setzen, dann start.bat erneut aufrufen:
  echo   AUTH_PASSWORD    ein eigenes Passwort
  echo   SESSION_SECRET   ein echter Zufallswert, mindestens 32 Zeichen
  echo.
  echo Zufallswert erzeugen:
  echo   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Abhaengigkeiten werden installiert, das dauert einen Moment ...
  call pnpm install
  if errorlevel 1 (
    echo FEHLER: pnpm install ist fehlgeschlagen.
    pause
    exit /b 1
  )
  echo.
)

if not exist "apps\server\drizzle\steuer" (
  echo Migrationen werden erzeugt ...
  call pnpm migrationen
  if errorlevel 1 (
    echo FEHLER: die Migrationen liessen sich nicht erzeugen.
    pause
    exit /b 1
  )
  echo.
)

echo Dienst startet auf http://localhost:3210
start "AXON Connector Dienst" cmd /k "cd /d "%~dp0" && pnpm dev:server"

echo Oberflaeche startet auf http://localhost:5283
start "AXON Connector Oberflaeche" cmd /k "cd /d "%~dp0" && pnpm dev"

echo.
echo Beide Fenster laufen weiter. Zum Beenden dort jeweils Strg+C.
echo Der Browser oeffnet gleich die Oberflaeche.

REM `ping` statt `timeout /t`: timeout bricht ab, sobald stdin umgeleitet ist, mit
REM "Die Eingabeumleitung wird nicht unterstuetzt". Beim Doppelklick faellt das nie auf,
REM aus jedem Skript heraus sofort.
ping -n 6 127.0.0.1 >nul
start "" "http://localhost:5283"

endlocal
