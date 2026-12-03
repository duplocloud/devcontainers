#!/usr/bin/env bash
# The retry() helper in the agent installers: identical text in ai-claude and
# ai-gemini, runs a command up to N times, and returns the last exit code.
# `sleep` is replaced by a shell function (functions win over binaries), so the
# production text carries no test hook and the test stays fast.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
source "$ROOT/scripts/ci/test/lib.sh"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

for id in ai-claude ai-gemini; do
  sed -n '/^function retry()/,/^}/p' "$ROOT/src/$id/install.sh" > "$TMP/$id.retry"
done
if [ ! -s "$TMP/ai-claude.retry" ]; then
  echo "FAIL: no retry() in src/ai-claude/install.sh"; FAILURES=$((FAILURES + 1))
fi
if ! cmp -s "$TMP/ai-claude.retry" "$TMP/ai-gemini.retry"; then
  echo "FAIL: retry() differs between ai-claude and ai-gemini"; FAILURES=$((FAILURES + 1))
fi

# Runs retry in a subshell with sleep recorded, not slept. Sets RC, ERR, ATTEMPTS, SLEEPS.
# $1=fail count before success (or "always"), $2=exit code of a failure
function run_retry() {
  local failing="$1" code="$2"
  : > "$TMP/attempts"; : > "$TMP/sleeps"
  cat > "$TMP/cmd.sh" <<CMD
echo x >> "$TMP/attempts"
n=\$(wc -l < "$TMP/attempts")
if [ "$failing" = always ] || [ "\$n" -le "$failing" ]; then exit $code; fi
exit 0
CMD
  RC=0
  ERR="$(bash -c 'function sleep() { echo "$1" >> "$SLEEP_LOG"; }; source "$1"; retry 3 bash "$2"' _ \
    "$TMP/ai-claude.retry" "$TMP/cmd.sh" 2>&1 >/dev/null)" || RC=$?
  ATTEMPTS="$(wc -l < "$TMP/attempts" | tr -d ' ')"
  SLEEPS="$(tr '\n' ' ' < "$TMP/sleeps")"
}
export SLEEP_LOG="$TMP/sleeps"

run_retry 2 5
assert_eq "fails twice then succeeds: rc" 0 "$RC"
assert_eq "fails twice then succeeds: attempts" 3 "$ATTEMPTS"
assert_eq "fails twice then succeeds: sleeps" "3 6 " "$SLEEPS"

# each attempt exits 10 + its number, so rc 13 proves the last code is returned
run_retry always '$((10 + n))'
assert_eq "always failing: rc" 13 "$RC"
assert_eq "always failing: attempts" 3 "$ATTEMPTS"
for want in "attempt 1/3 failed (exit 11); retrying in 3s" "attempt 2/3 failed (exit 12); retrying in 6s"; do
  case "$ERR" in
    *"$want"*) ;;
    *) echo "FAIL: stderr lacks '${want}': ${ERR}"; FAILURES=$((FAILURES + 1)) ;;
  esac
done
case "$ERR" in
  *"attempt 3/3 failed"*) echo "FAIL: no sleep or warning is expected after the last attempt: ${ERR}"; FAILURES=$((FAILURES + 1)) ;;
esac

run_retry 0 1
assert_eq "succeeds first time: attempts" 1 "$ATTEMPTS"
assert_eq "succeeds first time: rc" 0 "$RC"

finish
