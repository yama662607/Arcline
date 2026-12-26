#!/usr/bin/env bash
# One entry point for checking Arcline. What each layer covers, and what is still checked by
# hand, is in .agents/skills/verify/SKILL.md.
#
#   scripts/verify.sh            quick: format, lint, types, unit tests, CLI tests, Raycast types
#   scripts/verify.sh e2e [spec] Playwright in a real browser (builds first)
#   scripts/verify.sh browser    extension loads with zero errors and survives reloads
#   scripts/verify.sh keys [...] real OS key events (browser shortcuts); macOS + Brave only
#   scripts/verify.sh all        everything above
set -euo pipefail
cd "$(dirname "$0")/.."

layer="${1:-quick}"
[ $# -gt 0 ] && shift
case "$layer" in
  quick)
    just check
    just typecheck-raycast
    node --test packages/arcline-cli/test/*.test.mjs
    ;;
  e2e) just e2e "$@" ;;
  browser) just check-extension ;;
  keys) node scripts/real-keys/run.mjs "$@" ;;
  all)
    just check
    just typecheck-raycast
    node --test packages/arcline-cli/test/*.test.mjs
    just e2e
    just check-extension
    node scripts/real-keys/run.mjs --no-build
    ;;
  *)
    sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
    exit 2
    ;;
esac
