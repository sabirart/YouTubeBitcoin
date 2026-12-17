#!/usr/bin/env bash
# One-click launcher for macOS / Linux
cd "$(dirname "$0")"
major=$(node -v | sed 's/^v//' | cut -d. -f1)
if [ "${major:-0}" -lt 20 ]; then
  echo "Node.js 20 or newer is required (you have $(node -v)). Install the LTS version from https://nodejs.org"
  exit 1
fi
[ -d node_modules ] || npm install
npm start
