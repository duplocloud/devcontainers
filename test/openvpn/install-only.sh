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
check "post-start exits safely when autoConnect disabled" bash -lc "_CONTAINER_WORKSPACE_FOLDER=/tmp/openvpn-test bash /usr/local/share/openvpn-post-start.sh"

_DONE=1; reportResults
