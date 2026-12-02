#!/usr/bin/env bash

# Install the declared plugins and MCP servers into Claude Code. Failures are
# reported per entry by duplo-ai and never fail container creation.
duplo-ai sync claude || echo "duplo-ai sync reported failures"
exit 0
