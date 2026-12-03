#!/usr/bin/env bash
set -e

# AWS JIT Auto-Configuration Script
# Uses duploctl to configure the AWS CLI with JIT credentials. It honors the
# AWS_CONFIG_FILE and AWS_PROFILE environment variables.
#
# Missing duploctl or missing credentials never fail container creation: the script
# warns, prints the command to run later, and exits 0.
#
# The on-create hook checks that JIT is enabled before calling this script. The JIT
# options are read from the install-time config here, because the hook's variables
# are not exported to this child process.

if [[ -f /usr/local/etc/aws-cli-feature.conf ]]; then
  # shellcheck disable=SC1091
  source /usr/local/etc/aws-cli-feature.conf
fi

PROFILE_NAME="${AWS_PROFILE:-default}"

echo "Configuring AWS CLI with duploctl JIT credentials for profile: $PROFILE_NAME"

if ! command -v duploctl &> /dev/null; then
  echo "Warning: duploctl not found; skipping AWS JIT configuration."
  echo "Install the duploctl feature, then run: duploctl jit update_aws_config $PROFILE_NAME"
  exit 0
fi

DUPLOCTL_ARGS=("jit" "update_aws_config" "$PROFILE_NAME")

if [[ "${JITADMIN:-false}" == "true" ]]; then
  DUPLOCTL_ARGS+=("--admin")
fi

if [[ "${JITINTERACTIVE:-false}" == "true" ]]; then
  if [ -t 0 ] && [ -t 1 ]; then
    DUPLOCTL_ARGS+=("--interactive")
  else
    echo "Warning: Interactive mode requested but terminal is not interactive."
    echo "Skipping --interactive flag."
  fi
fi

# duploctl honors AWS_CONFIG_FILE and inherits its own host configuration.
RC=0
duploctl "${DUPLOCTL_ARGS[@]}" 2>&1 || RC=$?
if [[ "$RC" -eq 0 ]]; then
  echo "AWS CLI configuration updated successfully for profile: $PROFILE_NAME"
else
  echo "Warning: duploctl jit update_aws_config failed (exit code $RC); skipping."
  echo "Sign in later with: duploctl jit update_aws_config $PROFILE_NAME"
fi
exit 0
