#!/usr/bin/env bash
set -e
# shellcheck disable=SC1091
source dev-container-features-test-lib
set -o pipefail
exec </dev/null
trap '[ "${_DONE:-}" = 1 ] || { echo "test stopped before reportResults (see the failing check above)" >&2; exit 1; }' EXIT

# The pinned image has no python3, so install.sh must take the release binary path.
check "python3 absent (forces binary path)" bash -c "! command -v python3"
check "duploctl is an ELF binary" bash -c "set -o pipefail; head -c4 \$(command -v duploctl) | grep -q ELF"
check "duploctl runs" bash -c "set -o pipefail; duploctl version 2>/dev/null | grep -q '\"cli\"'"

# `duploctl version` reports a setuptools-scm string that does not match the release tag
# (the v0.4.5 binary says 0.4.6.dev0+...), so compare the installed binary to the asset
# of the tag resolved from the /releases/latest redirect. A silent fallback to the
# pinned version fails this whenever a newer release exists.
check "installed binary is the latest release" bash -c 'set -o pipefail;
  set -e
  url="$(curl -fsSLI --retry 3 --max-time 30 -o /dev/null -w "%{url_effective}" https://github.com/duplocloud/duploctl/releases/latest)"
  tag="${url##*/}"
  [[ "${tag}" =~ ^v[0-9]+\.[0-9]+ ]]
  case "$(uname -m)" in x86_64|amd64) arch=amd64 ;; *) arch=arm64 ;; esac
  dir="$(mktemp -d)"
  curl -fsSL --retry 3 "https://github.com/duplocloud/duploctl/releases/download/${tag}/duploctl-${tag#v}-linux-${arch}.tar.gz" | tar -xz -C "${dir}"
  cmp "${dir}/duploctl" "$(command -v duploctl)"
'

_DONE=1; reportResults
