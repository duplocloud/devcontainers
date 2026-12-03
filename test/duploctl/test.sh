#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

check "duploctl runs" bash -c 'duploctl version >/dev/null'

DECL=/usr/local/share/duplocloud/ai.d/duploctl.json

# The install path decides whether a declaration exists: the pip path installs
# duplocloud-mcp and writes it; the binary path (no python3) writes none.
# Detect the path from duploctl itself: a prebuilt binary starts with the ELF
# magic, a pip entry point is a text script.
MODE=unknown
if BIN="$(command -v duploctl 2> /dev/null)" && [ -n "${BIN}" ]; then
  MAGIC="$(head -c 4 "$(readlink -f "${BIN}")" | od -An -c | tr -d ' ')"
  if [ "${MAGIC}" = '177ELF' ]; then
    MODE=binary
  elif [ "$(head -c 2 "$(readlink -f "${BIN}")")" = '#!' ]; then
    MODE=pip
  fi
fi
echo "Detected install path: ${MODE}"
check "duploctl install path is pip or binary" test "${MODE}" != unknown

# shellcheck disable=SC1091
source /usr/local/etc/duploctl-feature.conf
echo "resolved ${RESOLVED_VERSION} from ${RESOLVED_FROM}"

if [ "${MODE}" = pip ]; then
  check "version resolved from pip" test "${RESOLVED_FROM}" = pip
  check "client is the resolved version" bash -c 'v="$(python3 -c "from importlib.metadata import version; print(version(\"duplocloud-client\"))")"; echo "installed: ${v} resolved: $1"; [ "${v}" = "$1" ]' _ "${RESOLVED_VERSION}"
  check "duplocloud.mcp imports" bash -c "python3 -c 'import duplocloud.mcp' </dev/null"
  # Node is not in the base image; with_ai.sh parses the JSON properly.
  check "declaration exists" test -f "${DECL}"
  check "declaration is world readable" bash -c "[ \"\$(stat -c %a ${DECL})\" = 644 ]"
  check "ai.d is world readable" bash -c "[ \"\$(stat -c %a /usr/local/share/duplocloud/ai.d)\" = 755 ]"
  check "declaration names the mcp command" grep -q '"args": \["mcp"\]' "${DECL}"
elif [ "${MODE}" = binary ]; then
  check "version resolved from the latest redirect" test "${RESOLVED_FROM}" = redirect
  check "no declaration without pip" test ! -e "${DECL}"
fi

_DONE=1; reportResults
