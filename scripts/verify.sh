#!/usr/bin/env bash
# Usage: scripts/verify.sh [quick|harness|unit|cli|lint|types|raycast|browser|e2e|ui|idle|keys|all]
#   quick         Check dependencies, formatting, lint, types, Vitest and CLI tests.
#   unit [args]   Run Vitest with an optional file or test filter.
#   harness       Check script interfaces and browser selection without starting a browser.
#   browser       Build and check the extension, including two reloads.
#   e2e [args]    Build and run Playwright. Use e2e --no-build for test-only edits.
#   ui [args]     Build once, check the extension, then run Playwright.
#   idle          Observe a genuinely hidden docked tab for three minutes, then restore it headlessly.
#   keys [args]   Take over the macOS desktop for real Brave keystrokes.
#   keys --preflight  Check macOS input permission without starting Brave or typing.
#   all           Run quick, ui, then keys (occupies the desktop).
# See .agents/skills/verify/SKILL.md for feature coverage and manual checks.
set -euo pipefail
cd "$(dirname "$0")/.."

step() {
  printf '\n==> %s\n' "$*"
  "$@"
}

deps() {
  local locked installed
  locked=$(grep -m1 -oE "'@biomejs/biome@[0-9]+\.[0-9]+\.[0-9]+'" pnpm-lock.yaml | grep -oE '[0-9]+\.[0-9]+\.[0-9]+')
  installed=$(node -p "require('./node_modules/@biomejs/biome/package.json').version" 2>/dev/null || echo missing)
  if [[ "$locked" != "$installed" ]]; then
    echo "Biome version mismatch (locked=$locked installed=$installed). Run scripts/dev.sh setup." >&2
    exit 1
  fi
}

lint() { step pnpm exec biome lint . --error-on-warnings; }
types() {
  step pnpm --dir extension typecheck
  # Keep extension APIs out of core, even when the main tsconfig provides Chrome globals.
  step pnpm --dir extension exec tsc -p tsconfig.core.json --noEmit
}
unit() { step pnpm --dir extension run test "$@"; }
cli() { step node --test packages/arcline-cli/test/*.test.mjs; }
raycast() (
  cd integrations/raycast
  step bun install --frozen-lockfile
  step bunx tsc --noEmit -p .
)
harness() {
  for file in scripts/*.sh scripts/tests/*.sh; do bash -n "$file"; done
  step scripts/tests/entrypoints.sh
  step node --test scripts/tests/*.test.mjs
}
quick() {
  deps
  harness
  step pnpm exec biome check . --formatter-enabled=true --linter-enabled=false --assist-enabled=false
  lint
  types
  unit
  raycast
  cli
}

browser() { step pnpm --dir extension run check:extension; }
e2e() { step pnpm --dir extension exec playwright test "$@"; }
ui() {
  step scripts/build.sh
  browser
  e2e "$@"
}
keys() { step node scripts/real-keys/run.mjs "$@"; }

layer="${1:-quick}"
if (( $# )); then shift; fi
case "$layer" in
  quick|harness|cli|lint|types|raycast|browser|idle|all)
    if (( $# )); then echo "$layer takes no arguments" >&2; exit 2; fi ;;
esac
case "$layer" in
  quick|harness|unit|cli|lint|types|raycast|ui) "$layer" "$@" ;;
  keys)
    keys "$@"
    for arg in "$@"; do
      case "$arg" in --list|--preflight|--help|-h) exit 0 ;; esac
    done ;;
  browser) step scripts/build.sh; browser ;;
  idle) step scripts/build.sh; e2e --config tests/idle/playwright.config.ts ;;
  e2e)
    if [[ "${1:-}" == --no-build ]]; then shift; else step scripts/build.sh; fi
    e2e "$@" ;;
  all) quick; ui; keys --no-build ;;
  -h|--help|help) sed -n '2,/^set -/ { /^#/s/^# //p; }' scripts/verify.sh; exit 0 ;;
  *) echo "Unknown check: $layer. See scripts/verify.sh --help." >&2; exit 2 ;;
esac
echo "PASS: $layer"
