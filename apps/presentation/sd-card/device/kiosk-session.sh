#!/usr/bin/env bash
#
# X session of a venue display (started by startx from the 'presentation'
# user's ~/.bash_profile on tty1, see provision.sh). Keeps feh showing the
# deck that presentation-sync.service (sync-deck.sh) writes:
#
#   - (re)starts feh via feh-slideshow.sh whenever slide-list.txt changes or
#     feh has died, so the sync service needs no access to the display
#     (it keeps its hardened, headless unit; no ON_DECK_CHANGED_CMD)
#   - until the first deck arrives, shows a status screen with the hostname
#     and IP addresses, so staff at the venue know how to ssh in
#
# Config (env vars, defaults match the image):
#   SLIDE_LIST_FILE     default: /var/lib/presentation-deck/deck/slide-list.txt
#   SLIDE_TICK_SECONDS  default: 1 (must match the sync service's)
#   CHECK_SECONDS       how often to look for changes (default: 5)

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DECK_LIST="${SLIDE_LIST_FILE:-/var/lib/presentation-deck/deck/slide-list.txt}"
CHECK_SECONDS="${CHECK_SECONDS:-5}"
export SLIDE_TICK_SECONDS="${SLIDE_TICK_SECONDS:-1}"
export FEH_PID_FILE="${HOME}/feh.pid"
STATUS_DIR="${HOME}/status"

log() {
  printf '%s [kiosk] %s\n' "$(date -Iseconds)" "$1" >&2
}

# Never blank or power down the screen; black background behind feh.
xset s off -dpms s noblank 2>/dev/null || true
xsetroot -solid black 2>/dev/null || true

feh_running() {
  local pid
  pid="$(cat "$FEH_PID_FILE" 2>/dev/null || true)"
  [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null
}

# Renders the "waiting for slides" screen with the same headless Chromium
# that renders the slides. Only re-renders when the text changes.
show_status() {
  local ips text browser
  ips="$(hostname -I 2>/dev/null | tr ' ' '\n' | grep -v ':' | xargs)"
  text="$(hostname) · ${ips:-no network yet}"
  [[ "$text" == "$(cat "${STATUS_DIR}/text" 2>/dev/null)" ]] && feh_running && return
  browser="$(command -v chromium || command -v chromium-browser || true)"
  [[ -n "$browser" ]] || return
  mkdir -p "$STATUS_DIR"
  cat > "${STATUS_DIR}/status.html" <<EOF
<!doctype html><meta charset="utf-8">
<body style="margin:0;height:100vh;display:flex;flex-direction:column;justify-content:center;
  align-items:center;background:#00aea9;color:#fff;font:48px 'Liberation Sans',Arial,sans-serif">
<div style="font-size:72px;font-weight:bold">Coolest Projects</div>
<div style="margin-top:32px">Waiting for slides…</div>
<div style="margin-top:64px;font-size:36px;opacity:.85">${text}</div>
EOF
  if timeout 120 "$browser" --headless --no-sandbox --disable-gpu --hide-scrollbars \
    --user-data-dir="${STATUS_DIR}/profile" --window-size=1280,720 \
    --screenshot="${STATUS_DIR}/status.png" "file://${STATUS_DIR}/status.html" \
    >/dev/null 2>&1; then
    printf '%s\n' "${STATUS_DIR}/status.png" > "${STATUS_DIR}/list.txt"
    printf '%s' "$text" > "${STATUS_DIR}/text"
    SLIDE_LIST_FILE="${STATUS_DIR}/list.txt" "${SCRIPT_DIR}/feh-slideshow.sh" || true
  fi
}

shown=""
log "Kiosk started (deck list ${DECK_LIST})"
while true; do
  if [[ -s "$DECK_LIST" ]]; then
    stamp="$(stat -c '%Y.%s' "$DECK_LIST")"
    if [[ "$stamp" != "$shown" ]] || ! feh_running; then
      log "Showing deck (${DECK_LIST} changed or feh not running)"
      if SLIDE_LIST_FILE="$DECK_LIST" "${SCRIPT_DIR}/feh-slideshow.sh"; then
        shown="$stamp"
      fi
    fi
  else
    show_status
  fi
  sleep "$CHECK_SECONDS"
done
