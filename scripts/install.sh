#!/usr/bin/env sh
# AIPAC installer: installs dependencies, builds, then adds AIPAC to your agents' MCP config.
# Usage: ./install.sh [aipac install options, e.g. --agents cursor,codex]
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

command -v node >/dev/null 2>&1 || { echo "Node.js 20 or newer is required: https://nodejs.org" >&2; exit 1; }

cd "$ROOT"
echo "Installing dependencies..."
npm install --no-fund --no-audit
echo "Building..."
npm run -s build
cd - >/dev/null

exec node "$ROOT/dist/cli.js" install "$@"
