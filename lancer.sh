#!/usr/bin/env bash
# Lancé par le raccourci du bureau : démarre le serveur s'il ne tourne pas, puis ouvre la page.
cd "$(dirname "$0")"
PORT=8765
if curl -s --max-time 1 "http://localhost:$PORT/api/ping" >/dev/null 2>&1; then
  (cd /mnt/c && cmd.exe /c start "" "http://localhost:$PORT/") >/dev/null 2>&1
  exit 0
fi
exec python3 serveur.py --port "$PORT"
