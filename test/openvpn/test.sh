#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# Feature-specific tests
check "openvpn is installed" command -v openvpn
check "openvpn version output" bash -lc "set -o pipefail; openvpn --version 2>&1 | head -n 1 | grep -q '^OpenVPN '"
check "on-create script exists" test -x /usr/local/share/openvpn-on-create.sh
check "post-start script exists" test -x /usr/local/share/openvpn-post-start.sh
check "config file exists" test -f /usr/local/etc/openvpn-feature.conf
check "enabled persisted true" grep -q '^OVPN_ENABLED="true"$' /usr/local/etc/openvpn-feature.conf

check "on-create runs safely" bash -lc "HOME=/tmp/openvpn-test bash /usr/local/share/openvpn-on-create.sh"
check "on-create created config directory" test -d /tmp/openvpn-test/.config/openvpn
check "post-start runs safely" bash -lc "HOME=/tmp/openvpn-test bash /usr/local/share/openvpn-post-start.sh"

_DONE=1; reportResults
