#!/usr/bin/env bash
set -e

# shellcheck disable=SC1091
source dev-container-features-test-lib

# Every CLI call gets < /dev/null so no CLI can read from the test's stdin.

check "node installed" node --version
check "gemini installed" command -v gemini
check "gemini npm package" bash -c 'npm list -g @google/gemini-cli < /dev/null'
check "gemini runs" bash -c 'gemini --version < /dev/null'
check "agy runs as the remote user" bash -c 'agy --version < /dev/null'
check "agy runs as root" bash -c 'sudo -n agy --version < /dev/null'
check "agy is linked into /usr/local/bin" test -L /usr/local/bin/agy
check "git installed for plugin installs" bash -c 'git --version < /dev/null'
check "agy link points into the user's ~/.local/bin" bash -c 'readlink /usr/local/bin/agy | grep -q "/.local/bin/agy$"'
check "agent options written" test -f /usr/local/share/duplocloud/ai-agents/antigravity.json
check "agent options are empty lists" node -e '
  const o = require("/usr/local/share/duplocloud/ai-agents/antigravity.json");
  if (JSON.stringify(o) !== JSON.stringify({ plugins: [], marketplaces: [] })) process.exit(1);'
check "on-create script installed" test -x /usr/local/share/ai-gemini-on-create.sh
check "on-create always exits 0" bash -c 'bash /usr/local/share/ai-gemini-on-create.sh < /dev/null'
check "duplo-ai installed" bash -c 'duplo-ai --version < /dev/null'

reportResults
