#!/usr/bin/env bash
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
source "$ROOT/scripts/ci/test/lib.sh"
NEEDS="$ROOT/scripts/ci/needs-ok"

function run() { printf '%s' "$1" | "$NEEDS"; }

assert_rc "ok" 0 run '{"a":{"result":"success"},"b":{"result":"skipped"}}'
rc=0; out="$(run '{"changes":{"result":"failure"},"install":{"result":"skipped"}}')" || rc=$?
assert_eq "failure rc" 1 "$rc"
case "$out" in *"changes: failure"*) ;; *) assert_eq "failure line" "changes: failure" "$out" ;; esac
assert_rc "cancelled" 1 run '{"global":{"result":"cancelled"}}'
rc=0; out="$(run '{}')" || rc=$?
assert_eq "empty rc" 1 "$rc"
assert_eq "empty out" "needs-ok: no jobs" "$out"
assert_eq "ok out" "needs-ok: all 2 jobs ok" "$(run '{"a":{"result":"success"},"b":{"result":"skipped"}}')"
finish
