#!/bin/sh
# Všetky kontroly funkcií; s --live aj verejná adresa.
set -eu
cd "$(dirname "$0")/.."
npm run --silent check
npm test --silent
if [ "${1:-}" = "--live" ]; then
  code=$(curl -s -o /dev/null -w '%{http_code}' https://dvoriste.xyz/typegg/)
  [ "$code" = 200 ] || { echo "dvoriste.xyz/typegg vrátil $code"; exit 1; }
  echo "live ok"
fi
