#!/usr/bin/env bash
# Start PlumeCast: ./start.sh   Press Ctrl+C to stop it.
set -e
cd "$(dirname "$0")"

if ! command -v node >/dev/null; then
  echo "Node.js is not installed. Get it from https://nodejs.org and try again."
  exit 1
fi

if curl -s -m 3 http://localhost:4173/ | grep -q PlumeCast; then
  echo "PlumeCast is already running at http://localhost:4173/"
  exit 0
fi

if [ ! -d node_modules ]; then
  echo "First run: installing. This happens only once."
  npm install
fi

exec npm run dev -- --open
