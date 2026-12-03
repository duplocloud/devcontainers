#!/usr/bin/env bash
# The 7-line header and the `_DONE=1; reportResults` tail must make a test fail
# when the script ends before reportResults, and must close stdin.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
source "$ROOT/scripts/ci/test/lib.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$TMP/bin"
# Stub of the devcontainer CLI's test lib: check runs its command and records
# failures; reportResults exits 1 on failures, else 0.
cat > "$TMP/bin/dev-container-features-test-lib" <<'LIB'
FAILED=()
function check() {
  local label="$1"
  shift
  if "$@"; then echo "ok $label"; else FAILED+=("$label"); fi
}
function reportResults() {
  [ "${#FAILED[@]}" -eq 0 ] || exit 1
  exit 0
}
LIB
export PATH="$TMP/bin:$PATH"

HEADER="$(head -n 7 "$ROOT/test/_global/compose_jit_offline.sh")"

# A: no tail, exits 0 early
printf '%s\ncheck ok true\nexit 0\n' "$HEADER" > "$TMP/a.sh"
rc=0; err="$(bash "$TMP/a.sh" 2>&1 >/dev/null)" || rc=$?
assert_eq "early exit rc" 1 "$rc"
case "$err" in *"test stopped before reportResults (see the failing check above)"*) ;; *) assert_eq "early exit message" "test ended before reportResults" "$err" ;; esac

# B: header + check + tail passes
printf '%s\ncheck ok true\n\n_DONE=1; reportResults\n' "$HEADER" > "$TMP/b.sh"
rc=0; bash "$TMP/b.sh" >/dev/null 2>&1 || rc=$?
assert_eq "compliant rc" 0 "$rc"

# B2: a failing check still fails the test (reportResults rc passes through the trap)
printf '%s\ncheck bad false\n\n_DONE=1; reportResults\n' "$HEADER" > "$TMP/b2.sh"
rc=0; bash "$TMP/b2.sh" >/dev/null 2>&1 || rc=$?
assert_eq "failing check rc" 1 "$rc"

# C: a command that reads stdin gets EOF instead of swallowing the caller's input
printf '%s\ncheck reads-stdin cat\n\n_DONE=1; reportResults\n' "$HEADER" > "$TMP/c.sh"
rc=0; yes | timeout 5 bash "$TMP/c.sh" >/dev/null 2>&1 || rc=$?
assert_eq "stdin closed rc" 0 "$rc"

# D: the shell is killed by a signal part-way (what a PyInstaller binary does to
# its caller). EXIT traps do not run for SIGKILL, so the harness sees a signal
# death (rc 137), never rc 0.
printf '%s\ncheck ok true\nkill -9 $$\n\n_DONE=1; reportResults\n' "$HEADER" > "$TMP/d.sh"
rc=0; { bash "$TMP/d.sh" >/dev/null 2>&1; } 2>/dev/null || rc=$?
assert_eq "SIGKILL rc is not 0" 1 "$([ "$rc" -ne 0 ] && echo 1 || echo 0)"
# SIGTERM / SIGHUP run the EXIT trap, which fails the test
printf '%s\ncheck ok true\nkill -TERM $$\n\n_DONE=1; reportResults\n' "$HEADER" > "$TMP/e.sh"
rc=0; { bash "$TMP/e.sh" >/dev/null 2>&1; } 2>/dev/null || rc=$?
assert_eq "SIGTERM rc is not 0" 1 "$([ "$rc" -ne 0 ] && echo 1 || echo 0)"

finish
