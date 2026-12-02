#!/usr/bin/env bash

# Install the declared plugins and MCP servers into the Antigravity CLI.
# Failures are reported per entry by duplo-ai and never fail container
# creation. The agent options file is written only when the feature's
# antigravity option is on; without it (or without agy) there is nothing to
# sync.
AGENT_OPTIONS="/usr/local/share/duplocloud/ai-agents/antigravity.json"

if [ ! -f "${AGENT_OPTIONS}" ]; then
  echo "Antigravity is turned off (no ${AGENT_OPTIONS}); skipping duplo-ai sync antigravity"
  exit 0
fi
if ! command -v agy > /dev/null 2>&1; then
  echo "Antigravity CLI (agy) not found on PATH; skipping duplo-ai sync antigravity"
  exit 0
fi
duplo-ai sync antigravity || echo "duplo-ai sync reported failures"
exit 0
