#!/usr/bin/env bash
# Build all extension pages, the Service Worker and the standalone content script.
set -euo pipefail
cd "$(dirname "$0")/.."
pnpm --dir extension build
node --check --input-type=commonjs < extension/dist/overlay.js
