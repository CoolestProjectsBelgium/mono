#!/usr/bin/env bash
# Starts the emulated Pi: trusts the dev CA, serves the "screen" page, then
# runs the repo's sync-deck.sh (mounted read-only, so script edits apply on
# the next container restart) as the unprivileged 'presentation' user.
set -euo pipefail

echo "pi: architecture $(uname -m), $(nproc) CPU(s), $(( $(grep MemTotal /proc/meminfo | awk '{print $2}') / 1024 )) MiB visible"

# The dev CA (mounted from .devcontainer/certs/pki/ca.crt) so curl verifies
# https://api.coolestprojects.localhost:8443 like a browser that trusts it.
update-ca-certificates >/dev/null

# curl resolves every *.localhost name to loopback itself (RFC 6761) and
# ignores /etc/hosts for them, so `extra_hosts` alone cannot route
# api.coolestprojects.localhost to the proxy. connect-to keeps the URL, Host
# header and TLS name as-is and only changes where curl connects: the host's
# 8443 publish of the proxy, the same path a browser on the host takes.
if [[ -n "${PI_CURL_CONNECT_TO:-}" ]]; then
  printf 'connect-to = %s\n' "$PI_CURL_CONNECT_TO" > /var/lib/presentation/.curlrc
  chown presentation:presentation /var/lib/presentation/.curlrc
  echo "pi: curl connect-to ${PI_CURL_CONNECT_TO}"
fi

DECK_DIR="${OUTPUT_DIR:-/srv/screen/deck}"
mkdir -p "$DECK_DIR"
chown -R presentation:presentation "$DECK_DIR"

# Stand-in for the HDMI screen: a page that cycles the rendered PNGs the way
# feh/imv do (see screen.html). Read-only access to the deck directory.
busybox httpd -p 8080 -h /srv/screen

exec setpriv --reuid=presentation --regid=presentation --init-groups \
  env HOME=/var/lib/presentation \
  /opt/coolestprojects/presentation/sync-deck.sh
