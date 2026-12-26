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
reject "$scratch/scripts/verify.sh" harness unknown
reject "$scratch/scripts/verify.sh" idle unknown
(cd "$scratch/release" && ../scripts/verify.sh --help) >"$scratch/result"
grep -q 'harness' "$scratch/result"
# Even a regression must not launch the user's browser during a quick check.
export ARCLINE_BRAVE="$scratch/no-browser"
scripts/verify.sh keys --help >"$scratch/result"
grep -q 'Usage:' "$scratch/result"
grep -q -- '--preflight' "$scratch/result"
reject scripts/verify.sh keys --preflight --keep
grep -q 'takes no other options' "$scratch/result"
reject scripts/verify.sh keys --only
grep -q -- '--only' "$scratch/result"
reject scripts/verify.sh keys --only page-hold,unknown
grep -q 'unknown' "$scratch/result"

# Exercise both outcomes without any event sender, browser or extension build in the fixture.
if [[ "$(uname -s)" == Darwin ]]; then
  runner="$scratch/scripts/real-keys"
  mkdir -p "$runner/.bin" "$scratch/extension/scripts"
  cp scripts/real-keys/run.mjs scripts/real-keys/hold.mjs "$runner/"
  cp extension/scripts/browser.mjs "$scratch/extension/scripts/"
  touch "$runner/keys.swift"
  cat > "$runner/.bin/keys" <<'STUB'
#!/usr/bin/env bash
echo "$*" >> "$PROBE_LOG"
exit "$PROBE_RESULT"
STUB
  chmod +x "$runner/.bin/keys"
  export ARCLINE_BRAVE=/usr/bin/false PROBE_LOG="$scratch/calls" PROBE_RESULT=0
  "$scratch/scripts/verify.sh" keys --preflight >"$scratch/result"
  grep -q 'allows posting' "$scratch/result"
  export PROBE_RESULT=2
  reject "$scratch/scripts/verify.sh" keys
  grep -q 'Real input unavailable' "$scratch/result"
  reject "$scratch/scripts/verify.sh" keys --preflight
  grep -q 'Real input unavailable' "$scratch/result"
  printf '%s\n' --preflight --preflight --preflight >"$scratch/expected"
  diff -u "$scratch/expected" "$PROBE_LOG"
fi
