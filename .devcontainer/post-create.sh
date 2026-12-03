#!/usr/bin/env bash
set -euo pipefail

echo "Installing devcontainers CLI (pinned in package.json)..."
npm ci

echo "✓ Post-create setup complete"
