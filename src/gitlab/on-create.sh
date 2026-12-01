#!/usr/bin/env bash
set -e

# Point glab at a self-hosted GitLab instance for the remote user.
GITLAB_HOST="gitlab.com"
if [ -f /usr/local/etc/gitlab-feature.conf ]; then
  # shellcheck disable=SC1091
  source /usr/local/etc/gitlab-feature.conf
fi

if [ "${GITLAB_HOST}" = "gitlab.com" ]; then
  echo "GitLab host is gitlab.com, nothing to configure."
  exit 0
fi

echo "Configuring glab for ${GITLAB_HOST}..."
glab config set --global host "${GITLAB_HOST}"
