#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

usage() {
  echo 'Usage: scripts/dev.sh setup [--offline] | watch | format | fix | debug-browser [port] | visual-arc | setup-refs | clean'
}
action="${1:-help}"
if (( $# )); then shift; fi
if [[ "${1:-}" == --help || "${1:-}" == -h ]]; then usage; exit 0; fi
if (( $# )); then
  case "$action" in
    setup) [[ $# == 1 && "$1" == --offline ]] || { usage >&2; exit 2; } ;;
    debug-browser) [[ $# == 1 && "$1" =~ ^[1-9][0-9]{0,4}$ && "$1" -le 65535 ]] || { usage >&2; exit 2; } ;;
    *) usage >&2; exit 2 ;;
  esac
fi
case "$action" in
  setup) pnpm install --frozen-lockfile "$@" ;;
  watch) pnpm --dir extension dev "$@" ;;
  format) pnpm exec biome format . --write ;;
  fix)
    pnpm exec biome format . --write
    pnpm exec biome lint . --write ;;
  debug-browser)
    scripts/build.sh
    node scripts/debug-browser.mjs "$@" ;;
  visual-arc)
    scripts/build.sh
    node extension/scripts/visual-arc-compare.mjs "$@" ;;
  setup-refs)
    mkdir -p refs
    for repo in pierregoutheraud/volet nisargkolhe/arcify lophas/arc-sidebar-chrome winzipsdo/sidearc Tanvir-rahman/spaces-plus; do
      dest="refs/${repo#*/}"
      [[ -d "$dest" ]] || git clone --depth 1 "https://github.com/$repo.git" "$dest"
    done ;;
  clean) rm -rf extension/dist extension/coverage extension/test-results release ;;
  help|-h|--help) usage ;;
  *) usage >&2; exit 2 ;;
esac
