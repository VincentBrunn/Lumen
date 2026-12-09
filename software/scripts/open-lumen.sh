#!/bin/bash
# Serve the built app (docs/app) on http://localhost:5200 and open it in Chrome on the Demo tab.
# Works offline. Web Bluetooth needs Chrome or Edge, and a secure origin: localhost counts.
cd "$(dirname "$0")/../../docs/app" || { echo "docs/app is missing: run software/scripts/build-lumen.sh first"; exit 1; }
PORT=${PORT:-5200}
python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
sleep 1
URL="http://localhost:$PORT/#/demo"
if command -v open >/dev/null; then open -a "Google Chrome" "$URL" 2>/dev/null || open "$URL"; else echo "Open $URL in Chrome"; fi
echo "Lumen is running at http://localhost:$PORT. Press Ctrl+C to stop."
wait $SERVER
