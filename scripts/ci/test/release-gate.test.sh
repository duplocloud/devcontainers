#!/usr/bin/env bash
# Tests for scripts/ci/release-gate, driven by a recorder-backed fake gh.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
source "$ROOT/scripts/ci/test/lib.sh"
SCRIPT="$ROOT/scripts/ci/release-gate"
SHA="0123456789abcdef0123456789abcdef01234567"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin" "$TMP/responses/gh"
ln -s "$ROOT/test/_fakes/recorder.sh" "$TMP/bin/gh"
export PATH="$TMP/bin:$PATH"
export FAKE_LOG="$TMP/log"
export FAKE_RESPONSES="$TMP/responses"
LIST_KEY="$("$TMP/bin/gh" --key run list --workflow test.yml --commit "$SHA" --event push --json databaseId,status,conclusion --limit 1)"

# $1=gh run list output; sets RC and OUT, resets the log
function gate() {
  printf '%s' "$1" > "$TMP/responses/gh/$LIST_KEY.out"
  : > "$FAKE_LOG"
  RC=0
  OUT="$("$SCRIPT" "$SHA" 2>&1)" || RC=$?
}

gate '[{"databaseId":5,"status":"completed","conclusion":"success"}]'
assert_eq "success rc" 0 "$RC"
assert_eq "success out" "release-gate: test.yml run 5 passed for $SHA" "$OUT"
ARGV="$(jq -r 'select(.cli=="gh") | .argv | join(" ")' "$FAKE_LOG")"
case "$ARGV" in *"--event push"*) ;; *) assert_eq "argv has --event push" "--event push" "$ARGV" ;; esac
case "$ARGV" in *"--commit $SHA"*) ;; *) assert_eq "argv has --commit" "--commit $SHA" "$ARGV" ;; esac
case "$ARGV" in *"--workflow test.yml"*) ;; *) assert_eq "argv has --workflow" "--workflow test.yml" "$ARGV" ;; esac

gate '[]'
assert_eq "none rc" 1 "$RC"
assert_eq "none out" "release-gate: no test.yml push run for $SHA" "$OUT"

gate '[{"databaseId":6,"status":"in_progress","conclusion":null}]'
assert_eq "in progress rc" 1 "$RC"
assert_eq "in progress out" "release-gate: test.yml run 6 is in_progress" "$OUT"

gate '[{"databaseId":7,"status":"completed","conclusion":"failure"}]'
assert_eq "failure rc" 1 "$RC"
assert_eq "failure out" "release-gate: test.yml run 7 concluded failure" "$OUT"

rc=0; "$SCRIPT" >/dev/null 2>&1 || rc=$?
assert_eq "no sha rc" 2 "$rc"
finish
