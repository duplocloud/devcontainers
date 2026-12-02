#!/usr/bin/env bash
set -e

# shellcheck disable=SC1091
source dev-container-features-test-lib

# duplocloud-mcp needs a newer duplocloud-client than the pinned 0.3.8, so
# with ai on (the default) the pin wins: the client stays at 0.3.8, the MCP
# package is not installed and no declaration is written.
check "pip install path (python3 + pip present)" bash -c 'python3 -m pip --version < /dev/null'
check "duplocloud-client is the pinned 0.3.8" bash -c '
  [ "$(python3 -c "from importlib.metadata import version; print(version(\"duplocloud-client\"))" < /dev/null)" = 0.3.8 ]'
check "duploctl reports 0.3.8" bash -c 'duploctl version < /dev/null | grep -qF 0.3.8'
check "duplocloud-mcp not installed" bash -c '! python3 -c "import duplocloud.mcp" < /dev/null'
check "no declaration written" test ! -e /usr/local/share/duplocloud/ai.d/duploctl.json

reportResults
