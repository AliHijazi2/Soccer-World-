@echo off
rem Soccer World starten. Jedes weitere Mal diese Datei doppelklicken.
cd /d "%~dp0"

echo.
echo   Soccer World wird gestartet.
echo.

docker info >nul 2>&1
if errorlevel 1 goto keindocker

docker compose up -d
if errorlevel 1 goto fehler

echo.
echo   Laeuft. Auf diesem PC:  http://localhost:3000
echo   Fuer die anderen im WLAN eine dieser Adressen, Port 3000:
ipconfig ^| findstr /c:"IPv4"
echo.
echo   Vereins-Kennungen vergessen? Diese Zeile zeigt sie:
echo     docker compose exec db psql -U postgres -d soccerworld -c "select name, id from club"
echo.
start http://localhost:3000
pause
exit /b 0

:keindocker
echo   Docker Desktop laeuft nicht.
echo   Starte Docker Desktop und doppelklick diese Datei nochmal.
echo.
pause
exit /b 1

:fehler
echo.
echo   Etwas ist schiefgelaufen. Die Meldung steht oben.
pause
exit /b 1
