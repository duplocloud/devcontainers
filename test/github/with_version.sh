#!/bin/bash
set -e

source dev-container-features-test-lib

check "pinned gh version" bash -c "gh --version | head -1 | grep -q 'gh version 2.100.0 '"

reportResults
