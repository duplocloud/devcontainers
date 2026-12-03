#!/usr/bin/env bash
# Every version-resolving install.sh rejects a malformed VERSION before it
# touches the network, apt or pip.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
source "$ROOT/scripts/ci/test/lib.sh"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin"
for cmd in curl apt-get dpkg python3; do
  ln -s "$ROOT/test/_fakes/recorder.sh" "$TMP/bin/$cmd"
done
export FAKE_LOG="$TMP/log"
export FAKE_RESPONSES="$TMP/responses"
mkdir -p "$FAKE_RESPONSES/dpkg"
# dpkg -s reports every package missing, so ensure_packages would call apt-get.
echo 1 > "$FAKE_RESPONSES/dpkg/-s.rc"

for id in github gitkraken gitlab duploctl; do
  : > "$FAKE_LOG"
  rc=0
  err="$(VERSION='1.2.x' PATH="$TMP/bin:$PATH" bash "$ROOT/src/$id/install.sh" 2>&1 >/dev/null)" || rc=$?
  assert_eq "$id rc" 1 "$rc"
  case "$err" in
    *"ERROR: invalid version '1.2.x'"*) ;;
    *) echo "FAIL: $id stderr: ${err}"; FAILURES=$((FAILURES + 1)) ;;
  esac
  if ! jq -r '.cli' "$FAKE_LOG" > "$TMP/clis"; then
    echo "FAIL: $id fake log is not readable"; FAILURES=$((FAILURES + 1))
  fi
  calls="$(grep -E '^(curl|apt-get|python3)$' "$TMP/clis" | sort -u | tr '\n' ' ')" || calls=""
  assert_eq "$id calls before validation" "" "$calls"
done

finish
