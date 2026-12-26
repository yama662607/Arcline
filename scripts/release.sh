#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "${2:-}" == --help || "${2:-}" == -h ]]; then set -- help; fi
case "${1:-help}" in
  package)
    if (( $# > 1 )); then echo 'package takes no arguments' >&2; exit 2; fi
    scripts/build.sh; pnpm --dir extension run package:cws ;;
  prepare|check|fill|submit) node extension/scripts/cws-submit.mjs "$@" ;;
  help|--help|-h) echo 'Usage: scripts/release.sh package | prepare | check | fill [options] | submit [options]' ;;
  *) echo 'Unknown release action. See scripts/release.sh --help.' >&2; exit 2 ;;
esac
