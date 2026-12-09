#!/bin/bash
# Build the Lumen app as a static site into <repo>/docs/app (served by GitHub Pages, and by scripts/open-lumen.sh
# for offline use). Relative asset paths, so the folder works from any URL or a local web server.
set -e
cd "$(dirname "$0")/../ui/app"
npx vite build --base ./ --outDir "../../../docs/app" --emptyOutDir
echo "Built into docs/app. Run software/scripts/open-lumen.sh to serve it at http://localhost:5200."
