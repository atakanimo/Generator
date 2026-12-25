#!/usr/bin/env bash
set -euo pipefail
umask 077
for f in /run/host-ssh/*; do
  [ -f "$f" ] && tr -d '\r' < "$f" > "$HOME/.ssh/$(basename "$f")"
done
cat /usr/local/share/github_known_hosts >> "$HOME/.ssh/known_hosts"
tr -d '\r' < /run/hosts.env > "$HOSTS_ENV_FILE"
umask 022
exec /usr/bin/tini -- /usr/local/bin/jenkins.sh "$@"
