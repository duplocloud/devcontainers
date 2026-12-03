#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# Checks a command as root: directly when the test already runs as root,
# else with sudo -n. Images without sudo (and not root) skip the check.
function root_check() # $1=label, rest=command
{
  local label="$1"
  shift
  if [ "$(id -u)" -eq 0 ]; then
    check "${label}" "$@"
  elif command -v sudo > /dev/null 2>&1; then
    check "${label}" sudo -n "$@"
  else
    echo "SKIP: ${label} (not root and no sudo in this image)"
  fi
}

check "claude runs as the remote user" claude --version
root_check "claude runs as root" claude --version
check "claude is linked into /usr/local/bin" test -L /usr/local/bin/claude
check "npm present" command -v npm
check "claude is not an npm install" bash -c 'set -o pipefail; ! npm list -g @anthropic-ai/claude-code'
check "agent options written" test -f /usr/local/share/duplocloud/ai-agents/claude.json
check "duplo-ai installed" duplo-ai --version

_DONE=1; reportResults
