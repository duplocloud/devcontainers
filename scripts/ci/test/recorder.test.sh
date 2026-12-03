#!/usr/bin/env bash
# Tests for test/_fakes/recorder.sh
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
source "$ROOT/scripts/ci/test/lib.sh"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin"
ln -s "$ROOT/test/_fakes/recorder.sh" "$TMP/bin/duploctl"
export FAKE_LOG="$TMP/log"
export FAKE_RESPONSES="$TMP/responses"
mkdir -p "$FAKE_RESPONSES/duploctl"
: > "$FAKE_LOG"

"$TMP/bin/duploctl" jit update_kubeconfig --tenant "t 1"
assert_eq "log line" \
  '{"cli":"duploctl","argv":["jit","update_kubeconfig","--tenant","t 1"],"env":{}}' \
  "$(tail -n 1 "$FAKE_LOG")"

: > "$FAKE_LOG"
"$TMP/bin/duploctl" 'a"b' 'c\d' $'e\nf'
assert_eq "escaping" '["a\"b","c\\d","e\nf"]' "$(jq -c .argv "$FAKE_LOG")"

: > "$FAKE_LOG"
FAKE_ENV_KEYS="AWS_PROFILE MISSING" AWS_PROFILE=p "$TMP/bin/duploctl" x
assert_eq "env" '{"AWS_PROFILE":"p"}' "$(jq -c .env "$FAKE_LOG")"

printf 'hello' > "$FAKE_RESPONSES/duploctl/jit.out"
echo 3 > "$FAKE_RESPONSES/duploctl/jit.rc"
rc=0; out="$("$TMP/bin/duploctl" jit update_kubeconfig)" || rc=$?
assert_eq "prefix out" hello "$out"
assert_eq "prefix rc" 3 "$rc"
printf 'specific' > "$FAKE_RESPONSES/duploctl/jit_update_kubeconfig.out"
rc=0; out="$("$TMP/bin/duploctl" jit update_kubeconfig)" || rc=$?
assert_eq "specific out" specific "$out"
assert_eq "specific rc" 0 "$rc"

printf 'dflt' > "$FAKE_RESPONSES/duploctl/_default.out"
assert_eq "default" dflt "$("$TMP/bin/duploctl" whatever)"

assert_eq "key" 'read_op---v-n-private-key-ssh-format=openssh' \
  "$("$ROOT/test/_fakes/recorder.sh" --key read "op://v/n/private key?ssh-format=openssh")"

rc=0; err="$(env -u FAKE_LOG "$TMP/bin/duploctl" x 2>&1)" || rc=$?
assert_eq "unset rc" 97 "$rc"
assert_eq "unset msg" "recorder: FAKE_LOG is not set" "$err"

rc=0; yes | timeout 5 "$TMP/bin/duploctl" x >/dev/null || rc=$?
assert_eq "stdin" 0 "$rc"

finish
