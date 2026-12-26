#!/usr/bin/env bash
# Exercise destructive actions only against a disposable checkout.
set -euo pipefail
cd "$(dirname "$0")/../.."
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$scratch/scripts" "$scratch/release"
cp scripts/dev.sh scripts/verify.sh "$scratch/scripts/"
touch "$scratch/release/keep"
reject() {
  local status=0
  "$@" >"$scratch/result" 2>&1 || status=$?
  if [[ "$status" != 2 ]]; then
    cat "$scratch/result" >&2
    echo "Expected usage error from $* (got $status)" >&2
    exit 1
  fi
}
reject "$scratch/scripts/dev.sh" clean --dry-run
"$scratch/scripts/dev.sh" clean --help >/dev/null
test -f "$scratch/release/keep"
# A broken argument check must not recurse into this test.
reject "$scratch/scripts/verify.sh" quick unknown
# Even a regression must not launch the user's browser during a quick check.
export ARCLINE_BRAVE="$scratch/no-browser"
scripts/verify.sh keys --help >"$scratch/result"
grep -q 'Usage:' "$scratch/result"
reject scripts/verify.sh keys --only
grep -q -- '--only' "$scratch/result"
reject scripts/verify.sh keys --only page-hold,unknown
grep -q 'unknown' "$scratch/result"
