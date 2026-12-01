#!/usr/bin/env bash

# Install the declared plugins and MCP servers into the Antigravity CLI.
# Failures are reported per entry by duplo-ai and never fail container
# creation. With the feature's antigravity option off there is no agy.
if ! command -v agy > /dev/null 2>&1; then
  echo "Antigravity CLI (agy) not installed; skipping duplo-ai sync antigravity"
  exit 0
fi
duplo-ai sync antigravity || echo "duplo-ai sync reported failures"
exit 0
