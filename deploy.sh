#!/bin/sh
# Nasadenie na hp: rsync kódu a reštart služby skolsky-rebricek (dáta v ~/skolsky-rebricek/data ostávajú).
set -eu
cd "$(dirname "$0")"
rsync -a --delete --exclude node_modules --exclude data --exclude .git --exclude overenie ./ hp:skolsky-rebricek/
ssh hp 'systemctl --user restart skolsky-rebricek && sleep 2 && systemctl --user is-active skolsky-rebricek && curl -sf -o /dev/null http://127.0.0.1:8097/typegg/'
echo "nasadené: https://dvoriste.xyz/typegg"
