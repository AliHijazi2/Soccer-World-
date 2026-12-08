#!/usr/bin/env bash
#
# Startet Soccer World und legt beim ersten Mal die Liga an.
#
#   ./start.sh Ali Marco Lisa
#
# Danach läuft das Spiel auf http://localhost:3000 — und im eigenen WLAN
# unter http://<IP-dieses-Rechners>:3000.

set -euo pipefail
cd "$(dirname "$0")"

if [ $# -lt 3 ]; then
  echo "Aufruf: ./start.sh Name1 Name2 Name3 [Name4 ...]"
  echo "Mindestens drei Freunde. Bei ungerader Zahl spielt ein Bot mit."
  exit 1
fi

if ! docker info >/dev/null 2>&1; then
  echo "Docker läuft nicht. Starte Docker Desktop und versuch es nochmal."
  exit 1
fi

echo "==> Baue und starte Spiel und Datenbank"
docker compose up -d --build

echo "==> Warte auf die Datenbank"
for _ in $(seq 1 60); do
  if docker compose exec -T db pg_isready -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done

# Eine zweite Liga im selben Datenbestand wäre kein zweites Spiel, sondern
# zwei Ligen, zwischen denen niemand unterscheiden kann. Also nur einmal.
LEAGUES=$(docker compose exec -T db psql -U postgres -d soccerworld -tAc \
  "SELECT count(*) FROM league" 2>/dev/null || echo 0)

if [ "${LEAGUES:-0}" = "0" ]; then
  echo "==> Lege Liga an"
  docker compose exec -T app npm run new-league -- "Freitagsliga" "$@"
else
  echo "==> Liga läuft bereits, nichts angelegt"
  echo "    Vereins-Kennungen nachschlagen:"
  echo "    docker compose exec db psql -U postgres -d soccerworld -c 'select name, id from club'"
fi

echo
echo "Fertig. Spiel läuft auf http://localhost:3000"
echo "Im WLAN erreichbar unter http://<IP-dieses-Rechners>:3000"
