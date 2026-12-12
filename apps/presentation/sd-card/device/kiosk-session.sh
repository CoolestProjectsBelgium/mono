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
#     and IP addresses, so staff at the venue know how to ssh in, plus what
#     the sync service last reported (status.json: API endpoint, user,
#     whether the deck and the check-in worked, and why not)
#
# Config (env vars, defaults match the image):
#   SLIDE_LIST_FILE     default: /var/lib/presentation-deck/deck/slide-list.txt
#   SLIDE_TICK_SECONDS  default: 1 (must match the sync service's)
#   CHECK_SECONDS       how often to look for changes (default: 5)
#   SYNC_STATUS_FILE    default: status.json next to SLIDE_LIST_FILE (written by sync-deck.sh)

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DECK_LIST="${SLIDE_LIST_FILE:-/var/lib/presentation-deck/deck/slide-list.txt}"
CHECK_SECONDS="${CHECK_SECONDS:-5}"
SYNC_STATUS_FILE="${SYNC_STATUS_FILE:-$(dirname "$DECK_LIST")/status.json}"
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

# The sync service's last status.json as HTML rows (values escaped), or a
# hint when there is none. Holds no timestamp, so it only changes when the
# status itself does: the screen is re-rendered only then.
sync_status_rows() {
  if [[ ! -s "$SYNC_STATUS_FILE" ]] || ! command -v jq >/dev/null 2>&1; then
    printf '%s' '<tr><td>Sync</td><td class="bad">no report yet: is presentation-sync running?</td></tr>'
    return
  fi
  jq -r '
    def row($name; $value; $good):
      "<tr><td>\($name)</td><td class=\"\(if $good then "ok" else "bad" end)\">\($value | @html)</td></tr>";
    row("API"; .apiUrl; true),
    row("User"; .user; true),
    row("Resolution"; .resolution; true),
    row("Deck"; (if .deck == "" then "not checked" else .deck end);
      (.deck == "up to date" or .deck == "synced")),
    row("Check-in"; (if .heartbeat == "" then "not sent" else .heartbeat end);
      .heartbeat == "ok")
  ' "$SYNC_STATUS_FILE" 2>/dev/null | tr -d '\n' ||
    printf '%s' '<tr><td>Sync</td><td class="bad">status.json unreadable</td></tr>'
}

# Renders the "waiting for slides" screen with the same headless Chromium
# that renders the slides. Only re-renders when the text changes.
show_status() {
  local ips text rows browser
  ips="$(hostname -I 2>/dev/null | tr ' ' '\n' | grep -v ':' | xargs)"
  rows="$(sync_status_rows)"
  text="$(hostname) · ${ips:-no network yet}"
  [[ "${text}${rows}" == "$(cat "${STATUS_DIR}/text" 2>/dev/null)" ]] && feh_running && return
  browser="$(command -v chromium || command -v chromium-browser || true)"
  [[ -n "$browser" ]] || return
  mkdir -p "$STATUS_DIR"
  cat > "${STATUS_DIR}/status.html" <<HTML
<!doctype html><meta charset="utf-8">
<style>
  table{margin-top:48px;border-collapse:collapse;font-size:28px;text-align:left}
  td{padding:6px 18px;vertical-align:top}
  td:first-child{opacity:.75;text-align:right}
  .ok{color:#fff} .bad{color:#ffe066;font-weight:bold}
</style>
<body style="margin:0;height:100vh;display:flex;flex-direction:column;justify-content:center;
  align-items:center;background:#00aea9;color:#fff;font:48px 'Liberation Sans',Arial,sans-serif">
<div style="font-size:72px;font-weight:bold">Coolest Projects</div>
<div style="margin-top:32px">Waiting for slides…</div>
<div style="margin-top:48px;font-size:36px;opacity:.85">${text}</div>
<table>${rows}</table>
<div style="margin-top:24px;font-size:22px;opacity:.7">Since $(date +%H:%M)</div>
HTML
  if timeout 120 "$browser" --headless --no-sandbox --disable-gpu --hide-scrollbars \
    --user-data-dir="${STATUS_DIR}/profile" --window-size=1280,720 \
    --screenshot="${STATUS_DIR}/status.png" "file://${STATUS_DIR}/status.html" \
    >/dev/null 2>&1; then
    printf '%s\n' "${STATUS_DIR}/status.png" > "${STATUS_DIR}/list.txt"
    printf '%s' "${text}${rows}" > "${STATUS_DIR}/text"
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
