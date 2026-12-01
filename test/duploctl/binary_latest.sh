#!/bin/bash
set -e

source dev-container-features-test-lib

# debian has no python3, so install.sh takes the release binary path
check "no pip install" bash -c "! python3 -c 'import duplocloud' 2>/dev/null"
check "duploctl is a binary" bash -c "head -c4 \$(command -v duploctl) | grep -q ELF"
check "duploctl at least 0.4.5" bash -c "v=\$(duploctl version 2>/dev/null | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1); [ -n \"\$v\" ] && [ \"\$(printf '%s\n' 0.4.5 \"\$v\" | sort -V | head -1)\" = 0.4.5 ]"

reportResults
