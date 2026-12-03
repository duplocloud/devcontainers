#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

check "openvpn is installed" command -v openvpn
check "on-create script exists" test -x /usr/local/share/openvpn-on-create.sh
check "post-start script exists" test -x /usr/local/share/openvpn-post-start.sh
check "config file exists" test -f /usr/local/etc/openvpn-feature.conf
check "autoConnect persisted false" grep -q '^OVPN_AUTOCONNECT="false"$' /usr/local/etc/openvpn-feature.conf

check "on-create exits safely when autoConnect disabled" bash -lc "_CONTAINER_WORKSPACE_FOLDER=/tmp/openvpn-test bash /usr/local/share/openvpn-on-create.sh"
check ".ovpn directory not created" test ! -d /tmp/openvpn-test/.ovpn

home="$(mktemp -d)"
export FAKE_LOG="$home/calls.jsonl"
first="$(PATH="$PWD/fakes/bin:$PATH" bash -c 'command -v openvpn')"
echo "openvpn resolves to: $first"
check "fake openvpn is first on PATH" test "$first" = "$PWD/fakes/bin/openvpn"
OUT="$(env HOME="$home" PATH="$PWD/fakes/bin:$PATH" bash /usr/local/share/openvpn-post-start.sh 2>&1)" && RC=0 || RC=$?
echo "$OUT"; echo "rc=$RC"
calls="$(cat "$FAKE_LOG" 2>/dev/null || echo "(no fake log)")"
echo "fake log: $calls"
check "post-start rc 0 when autoConnect disabled" test "$RC" -eq 0
check "post-start says autoConnect is disabled" grep -qF "autoConnect is disabled" <<<"$OUT"
check "openvpn was not started" test ! -s "$FAKE_LOG"

_DONE=1; reportResults
