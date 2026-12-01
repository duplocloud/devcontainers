#!/usr/bin/env bash
set -e

# shellcheck disable=SC1091
source dev-container-features-test-lib

DECL=/usr/local/share/duplocloud/ai.d/duploctl.json

check "declaration content" node -e "
  const d = JSON.parse(require('fs').readFileSync('${DECL}', 'utf8'));
  if (d.feature !== 'duploctl') process.exit(1);
  if (d.plugins) process.exit(1);
  const m = d.mcp.duploctl;
  if (m.type !== 'stdio' || m.command !== 'duploctl') process.exit(1);
  if (JSON.stringify(m.args) !== '[\"mcp\"]') process.exit(1);
"

reportResults
