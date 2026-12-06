#!/usr/bin/env sh
# Starts the AIPAC server and dashboard for a project folder.
# Usage: ./start.sh [project folder]   (defaults to the current folder)
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROJECT="${1:-$PWD}"

command -v node >/dev/null 2>&1 || { echo "Node.js 20 or newer is required: https://nodejs.org" >&2; exit 1; }
[ -f "$ROOT/dist/cli.js" ] || { echo "AIPAC isn't built yet. Run install.sh first." >&2; exit 1; }
[ -d "$PROJECT" ] || { echo "Folder not found: $PROJECT" >&2; exit 1; }
cd "$PROJECT"

if [ ! -f aipac.config.json ]; then
  printf "%s isn't set up for AIPAC yet. Set it up now? [Y/n] " "$PWD"
  read -r ANS || ANS=n
  case "$ANS" in ""|y|Y|yes|YES) node "$ROOT/dist/cli.js" init ;; *) echo "Not set up."; exit 1 ;; esac
fi

exec node "$ROOT/dist/cli.js" start
