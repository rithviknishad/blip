#!/usr/bin/env bash
# Throwaway: cuts the areas it needs once (about 135 MB), then runs the proofs in two browsers.
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p data shots
day=$(python3 -I -c 'import datetime as d; print((d.date.today()-d.timedelta(days=2)).strftime("%Y%m%d"))')
cut() { [ -f "data/$1.pmtiles" ] || docker run --rm -v "$PWD/data:/o" protomaps/go-pmtiles extract "https://build.protomaps.com/$day.pmtiles" "/o/$1.pmtiles" "${@:2}" >/dev/null 2>&1; }
# box <lat> <lon> <cells wide> <first cell>: the edges of whole cells of the zoom 10 grid
box() { python3 -I -c '
import math,sys
lat,lon,w,f=float(sys.argv[1]),float(sys.argv[2]),int(sys.argv[3]),int(sys.argv[4]); n=2**10; x=int((lon+180)/360*n)+f; y=int((1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*n)
la=lambda y:math.degrees(math.atan(math.sinh(math.pi*(1-2*y/n)))); e=1e-4
print(f"{x/n*360-180+e:.5f},{la(y+1)+e:.5f},{(x+w)/n*360-180-e:.5f},{la(y)-e:.5f}")' "$@"; }
cut world --maxzoom=6
for a in "paris 48.857 2.35 1 0" "alps 46.62 10.6 1 0" "alpsB 46.62 10.6 1 1" "alpsAB 46.62 10.6 2 0"; do read -r name rest <<<"$a"; cut "$name" --minzoom=6 --maxzoom=15 "--bbox=$(box $rest)"; done
node serve.mjs 4826 "$PWD/data" & trap 'kill $!' EXIT; sleep 1
border=$(python3 -I -c 'import math; n=1024; print((int((10.6+180)/360*n)+1)/n*360-180, 46.62)')
node prove.mjs 4826 "$PWD/shots" $border
