@echo off
rem Ersteinrichtung von Soccer World. Einmal doppelklicken.
setlocal
cd /d "%~dp0"

echo.
echo   ============================================
echo     Soccer World - Ersteinrichtung
echo   ============================================
echo.

docker info >nul 2>&1
if errorlevel 1 goto keindocker

echo   Wie heissen die Mitspieler? Mindestens drei.
echo   Vornamen mit Leerzeichen trennen, zum Beispiel:  Ali Marco Lisa
echo.
set "NAMEN="
set /p NAMEN=Namen: 
if not defined NAMEN goto keinenamen

echo.
echo   Baue das Spiel. Beim ersten Mal dauert das ein paar Minuten.
docker compose up -d --build
if errorlevel 1 goto fehler

echo   Warte auf die Datenbank.
timeout /t 20 /nobreak >nul

echo   Lege die Liga an.
docker compose exec -T app npm run new-league -- "Freitagsliga" %NAMEN%
if errorlevel 1 goto fehler

echo.
echo   ============================================
echo     Fertig. Das Spiel laeuft.
echo   ============================================
echo.
echo   Schreib dir die Kennungen oben auf.
echo   Jeder Freund braucht seine eigene.
echo.
echo   Auf diesem PC:      http://localhost:3000
echo   Fuer die anderen im WLAN eine dieser Adressen, Port 3000:
ipconfig ^| findstr /c:"IPv4"
echo.
start http://localhost:3000
pause
exit /b 0

:keindocker
echo   Docker Desktop laeuft nicht.
echo.
echo   1. Docker Desktop starten
echo   2. Warten, bis das Wal-Symbol unten rechts ruhig ist
echo   3. Diese Datei nochmal doppelklicken
echo.
pause
exit /b 1

:keinenamen
echo   Keine Namen eingegeben. Abbruch.
pause
exit /b 1

:fehler
echo.
echo   Etwas ist schiefgelaufen. Die Meldung steht oben.
pause
exit /b 1
