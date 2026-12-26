#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-help}" in
  package) scripts/build.sh; pnpm --dir extension run package:cws ;;
  prepare|check|fill|submit) node extension/scripts/cws-submit.mjs "$@" ;;
  help|--help|-h) echo 'Usage: scripts/release.sh package | prepare | check | fill [options] | submit [options]' ;;
  *) echo 'Unknown release action. See scripts/release.sh --help.' >&2; exit 2 ;;
esac
