#!/usr/bin/env bash
# Build all extension pages, the Service Worker and the standalone content script.
set -euo pipefail
cd "$(dirname "$0")/.."
if (( $# )); then
  echo 'Usage: scripts/build.sh'
  if [[ $# == 1 && ("$1" == --help || "$1" == -h) ]]; then exit 0; fi
  exit 2
fi
pnpm --dir extension build
node --check --input-type=commonjs < extension/dist/overlay.js
