#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

ON_CREATE=/usr/local/share/openvpn-on-create.sh
POST_START=/usr/local/share/openvpn-post-start.sh

home="$(mktemp -d)"
export FAKE_LOG="$home/calls.jsonl"
touch "$FAKE_LOG"

# The fake must win over the real openvpn, or the post-start check proves nothing.
first="$(PATH="$PWD/fakes/bin:$PATH" bash -c 'command -v openvpn')"
echo "openvpn resolves to: $first"
check "fake openvpn is first on PATH" test "$first" = "$PWD/fakes/bin/openvpn"

CFG=$'client\nremote vpn.example.com 1194'
AUTH=$'ci-user\nci-pass'
OUT="$(env HOME="$home" _REMOTE_USER_HOME="$home" XDG_CONFIG_HOME= OPENVPN_CONFIG="$CFG" OPENVPN_AUTH="$AUTH" bash "$ON_CREATE" 2>&1)" && RC=0 || RC=$?
echo "$OUT"; echo "rc=$RC"
check "on-create rc 0" test "$RC" -eq 0

dir="$home/.config/openvpn"
got_cfg="$(cat "$dir/vpnconfig.ovpn" 2>&1)" || echo "cannot read vpnconfig.ovpn"
echo "vpnconfig.ovpn: $got_cfg"
check "vpnconfig.ovpn holds the config" test "$got_cfg" = "$CFG"
got_auth="$(cat "$dir/auth.txt" 2>&1)" || echo "cannot read auth.txt"
echo "auth.txt: $got_auth"
check "auth.txt holds the credentials" test "$got_auth" = "$AUTH"

# Root so the hook skips its inner sudo, which would reset PATH and bypass the fake.
OUT="$(timeout 30 sudo env PATH="$PWD/fakes/bin:$PATH" FAKE_LOG="$FAKE_LOG" HOME="$home" XDG_CONFIG_HOME= bash "$POST_START" 2>&1)" && RC=0 || RC=$?
echo "$OUT"; echo "rc=$RC"
check "post-start rc 0" test "$RC" -eq 0

# openvpn is backgrounded by the hook, so wait for the recorded call.
lines=0
for _ in 1 2 3 4 5 6 7 8 9 10; do
  lines="$(wc -l < "$FAKE_LOG")"
  [ "$lines" -gt 0 ] && break
  sleep 1
done
echo "fake log lines: $lines"
cat "$FAKE_LOG" || echo "no fake log"
check "openvpn was invoked once" test "$lines" -eq 1
argv="$(jq -c -s '.[0].argv' "$FAKE_LOG" 2>&1)" || echo "cannot parse fake log"
echo "openvpn argv: $argv"
check "openvpn argv" test "$argv" = '["--config","vpnconfig.ovpn","--log","openvpn.log","--auth-user-pass","auth.txt"]'

_DONE=1; reportResults
