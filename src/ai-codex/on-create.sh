#!/usr/bin/env bash

# Install the declared plugins and MCP servers into Codex. Failures are
# reported per entry by duplo-ai and never fail container creation.
duplo-ai sync codex || echo "duplo-ai sync reported failures"
exit 0
