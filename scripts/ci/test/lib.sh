#!/usr/bin/env bash
# Sourced by *.test.sh. Tiny assertion helpers.
FAILURES=0

# $1=label $2=expected $3=actual
function assert_eq() {
  local label="$1" expected="$2" actual="$3"
  if [ "$expected" != "$actual" ]; then
    echo "FAIL: ${label}: expected ${expected}, got ${actual}"
    FAILURES=$((FAILURES + 1))
  fi
}

# $1=label $2=expected_rc, rest=command
function assert_rc() {
  local label="$1" expected="$2" actual=0
  shift 2
  "$@" >/dev/null 2>&1 || actual=$?
  assert_eq "$label" "$expected" "$actual"
}

function finish() {
  [ "$FAILURES" -eq 0 ] || exit 1
}
