#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

HOME_DIR="$(mktemp -d)"

check "duploctl runs" bash -c 'duploctl version >/dev/null'
check "kubectl runs" kubectl version --client
check "aws runs" aws --version
# duploctl (a PyInstaller binary) ends a calling shell that captures its output with
# $(...) or a file redirect, so the output goes through a pipe and is read back from a file.
ONCREATE_LOG="$HOME_DIR/on-create.log"
check "kubernetes on-create exits 0 without credentials" \
  bash -c 'set -o pipefail; env HOME="$1" _REMOTE_USER_HOME="$1" bash /usr/local/share/kubernetes-on-create.sh 2>&1 | tee "$2"' _ "$HOME_DIR" "$ONCREATE_LOG"
check "kubernetes on-create ran jit update_kubeconfig" grep -F "Running: duploctl jit update_kubeconfig" "$ONCREATE_LOG"
check "kubernetes on-create prints the sign-in hint" grep -F "after configuring Duplo credentials." "$ONCREATE_LOG"
AWS_ONCREATE_LOG="$HOME_DIR/aws-on-create.log"
check "aws-cli on-create exits 0 without credentials" \
  bash -c 'set -o pipefail; env HOME="$1" _REMOTE_USER_HOME="$1" bash /usr/local/share/aws-cli-on-create.sh 2>&1 | tee "$2"' _ "$HOME_DIR" "$AWS_ONCREATE_LOG"
check "aws-cli on-create prints the sign-in hint" grep -F "Sign in later with: duploctl jit update_aws_config default" "$AWS_ONCREATE_LOG"
check "aws helpers wired once" test "$(grep -c 'Duplocloud AWS CLI Feature' "$HOME/.bashrc")" = 1

_DONE=1; reportResults
