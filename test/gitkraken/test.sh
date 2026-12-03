#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# Feature-specific tests
check "gk command is executable" test -x /usr/local/bin/gk
check "gk command in PATH" bash -lc "command -v gk"

DECL=/usr/local/share/duplocloud/ai.d/gitkraken.json
# Node is not in the base image; with_ai.sh parses the JSON properly.
check "declaration exists" test -f "${DECL}"
check "declaration is world readable" bash -c "[ \"\$(stat -c %a ${DECL})\" = 644 ]"
check "ai.d is world readable" bash -c "[ \"\$(stat -c %a /usr/local/share/duplocloud/ai.d)\" = 755 ]"
check "declaration has the plugin" grep -q '"plugin": "gitkraken"' "${DECL}"
check "declaration has the gk mcp command" grep -q '"command": "gk"' "${DECL}"

# shellcheck disable=SC1091
source /usr/local/etc/gitkraken-feature.conf
echo "resolved ${RESOLVED_VERSION} from ${RESOLVED_FROM}"
check "version resolved from the latest redirect" test "${RESOLVED_FROM}" = redirect
# `gk --version` is passed through to git, so read the installer version from `gk version`
# gk ends a shell that captures its output with $(...), so the output goes through a pipe into a file.
GK_OUT="$(mktemp)"
check "gk version runs" bash -c 'set -o pipefail; gk version </dev/null 2>&1 | tee "$1" >/dev/null' _ "${GK_OUT}"
GK_INSTALLER="$(grep -E "CLI Installer" "${GK_OUT}" | grep -oE "[0-9]+\.[0-9]+\.[0-9]+" | head -1)" || { cat "${GK_OUT}" >&2; GK_INSTALLER=""; }
echo "gk: ${GK_INSTALLER} resolved: ${RESOLVED_VERSION}"
check "gk is the resolved version" test "${GK_INSTALLER}" = "${RESOLVED_VERSION}"
rm -f "${GK_OUT}"

# Verify git feature dependency is satisfied
check "git is installed" bash -lc "command -v git"
check "git version" bash -lc "git --version"

_DONE=1; reportResults
