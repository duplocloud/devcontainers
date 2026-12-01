#!/usr/bin/env bash
set -e

# shellcheck disable=SC1091
source dev-container-features-test-lib

check "claude runs as the remote user" claude --version
check "claude runs as root" sudo -n claude --version
check "claude is linked into /usr/local/bin" test -L /usr/local/bin/claude
check "claude is not an npm install" bash -c '! npm list -g @anthropic-ai/claude-code'
check "agent options written" test -f /usr/local/share/duplocloud/ai-agents/claude.json
check "duplo-ai installed" duplo-ai --version

reportResults
