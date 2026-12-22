#!/bin/sh
# Fetches from Git LFS the photographed blocks the game names (web/src/world/sliceBaked.json,
# "photos") for the development server: assets/geo/processed/photos/<version>/.
#   sh tools/facades/fetch.sh [version]
set -eu
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
version=${1:-$(sed -n 's/.*"photos":"\([^"]*\)".*/\1/p' "$root/web/src/world/sliceBaked.json")}
cd "$root"
# (.lfsconfig leaves the photographs out of a plain pull: the empty --exclude lifts it)
git lfs pull --include="assets/geo/processed/photos/$version/*" --exclude=""
echo "$(ls "assets/geo/processed/photos/$version" | wc -l) models in assets/geo/processed/photos/$version"
