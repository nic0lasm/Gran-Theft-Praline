#!/bin/sh
# Puts the photographed blocks of a version together in assets/geo/processed/photos/<version>/
# (Git LFS): the photomesh bake for every block, the street-picture models where there are some.
#   sh tools/facades/publish.sh   (FACADES_WORK, PHOTOS_SOURCE, PHOTOS_VERSION as in conf.py)
# Then python3 mark.py, commit, and give the commit to the site (deploy/photos/version.env).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
work=${FACADES_WORK:-$here/work}
src=${PHOTOS_SOURCE:-presquile-1}
version=${PHOTOS_VERSION:-presquile-3}
photos="$root/assets/geo/processed/photos"
out="$photos/$version"
rm -rf "$out"
mkdir -p "$out"
cp "$photos/$src"/*.glb "$out/"
cp "$work/packed"/*.glb "$out/"
echo "$(ls "$out" | wc -l) models, $(du -sh "$out" | cut -f1), $(ls "$out" | grep -c -- '-pres.glb') sharp"
