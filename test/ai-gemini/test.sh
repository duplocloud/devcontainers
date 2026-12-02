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

# Every CLI call gets < /dev/null so no CLI can read from the test's stdin.

check "node installed" node --version
check "gemini installed" command -v gemini
check "gemini npm package" bash -c 'npm list -g @google/gemini-cli < /dev/null'
check "gemini runs" bash -c 'gemini --version < /dev/null'
check "agy runs as the remote user" bash -c 'agy --version < /dev/null'
# agy updates itself in place, so it is run as root only when root is the
# remote user. Otherwise check that root resolves the link to the user's
# binary without running it.
if [ "$(id -u)" -eq 0 ]; then
  check "agy runs as root" bash -c 'agy --version < /dev/null'
fi
root_check "root resolves agy to the user's binary" bash -c 'test -x "$(readlink -f /usr/local/bin/agy)"'
check "agy is linked into /usr/local/bin" test -L /usr/local/bin/agy
check "git installed for plugin installs" bash -c 'git --version < /dev/null'
check "agy link points into the user's ~/.local/bin" bash -c 'set -o pipefail; readlink /usr/local/bin/agy | grep -q "/.local/bin/agy$"'
check "agent options written" test -f /usr/local/share/duplocloud/ai-agents/antigravity.json
check "agent options are empty lists" node -e '
  const o = require("/usr/local/share/duplocloud/ai-agents/antigravity.json");
  if (JSON.stringify(o) !== JSON.stringify({ plugins: [], marketplaces: [] })) process.exit(1);'
check "on-create script installed" test -x /usr/local/share/ai-gemini-on-create.sh
check "on-create always exits 0" bash -c 'bash /usr/local/share/ai-gemini-on-create.sh < /dev/null'
check "duplo-ai installed" bash -c 'duplo-ai --version < /dev/null'

_DONE=1; reportResults
