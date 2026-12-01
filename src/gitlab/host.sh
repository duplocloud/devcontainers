#!/usr/bin/env bash
# Host validation shared by install.sh and its tests.

# Lowercase the host, strip the scheme and trailing slashes, then accept only a
# bare host name with an optional port. The value ends up in a sourced conf file
# and in JSON, so anything outside the whitelist is rejected.
function normalize_host() # $1=host
{
  local host="${1,,}"
  host="${host#https://}"
  host="${host#http://}"
  while [ "${host%/}" != "${host}" ]; do
    host="${host%/}"
  done
  if ! [[ "${host}" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]+)?$ ]]; then
    echo "ERROR: invalid host '$1'. Use a bare host name such as gitlab.example.com" >&2
    exit 1
  fi
  echo "${host}"
}
