#!/usr/bin/env bash
#
# Syncs the presentation slide deck from the API onto local disk for a
# venue display (e.g. a Raspberry Pi). Delta-mode: a single cheap list
# call decides what changed (each slide's hash, plus a deck-level rollup
# hash), and only slides whose hash actually changed are re-downloaded.
#
# Slides arrive as self-contained HTML (images inlined) and are rendered to
# PNG right here with headless Chromium — the API does not run a browser.
# The display clients (feh/imv) only ever see the finished PNGs. A slide
# whose download or render fails keeps its previous PNG on screen and is
# retried on the next pass.
# Resilient to a flaky/offline connection: every HTTP call retries with
# backoff, and a failed sync pass just waits for the next poll instead
# of crashing the service.
#
# Each pass also posts a best-effort heartbeat (POST /presentation/heartbeat)
# so staff can see which devices are actively checking in and from which IP
# (see PresentationCheckin in docs/apps/api.md) — this never blocks or fails
# the deck sync itself.
#
# Usage:
#   PRESENTATION_API_URL=https://api.example.com/presentation \
#   PRESENTATION_USER=presentation \
#   PRESENTATION_PASSWORD=secret \
#   ./sync-deck.sh                 # runs forever, polling every POLL_INTERVAL_SECONDS
#
#   ./sync-deck.sh --once          # one sync pass, for cron/systemd-timer use instead
#
# Config (env vars):
#   PRESENTATION_API_URL       required — e.g. https://api.coolestprojects.example/presentation
#   PRESENTATION_USER          required — HTTP Basic auth (the 'presentation'-type Account)
#   PRESENTATION_PASSWORD      required
#   PRESENTATION_RESOLUTION    optional — WIDTHxHEIGHT, e.g. 1920x1080 (default: 1920x1080). Also the size
#                              each slide is rendered at on this device.
#                              Must be one of the API's allowed resolutions — GET /presentation/resolutions
#                              lists them. Only checked here for shape (WIDTHxHEIGHT); an unsupported value
#                              is rejected by the server (HTTP 400) on every request, which shows up as a
#                              repeating "Could not reach" log line — this script deliberately never makes
#                              a startup network call just to validate it, so it still starts looping even
#                              if the API happens to be unreachable at boot.
#   OUTPUT_DIR                 optional — where slide images + manifest.json land (default: ./deck next to this script)
#   POLL_INTERVAL_SECONDS      optional — seconds between passes in loop mode (default: 60)
#
# Rendering (all optional):
#   RENDER_CMD                 browser binary used to render slides (default: the first of `chromium`,
#                              `chromium-browser` found on PATH — the Raspberry Pi OS package is
#                              `chromium` on Bookworm, `chromium-browser` on Bullseye and older)
#   RENDER_TIMEOUT_SECONDS     max seconds for one slide render before it is killed and retried next
#                              pass (default: 300 — generous on purpose: render speed doesn't matter,
#                              this only stops a hung browser from blocking the sync loop forever)
#   RENDER_EXTRA_ARGS          extra flags for the browser, word-split (e.g. --no-sandbox when this
#                              runs as root, which Chromium otherwise refuses)
#
# Display-client hand-off (all optional — skip these entirely if nothing
# reads SLIDE_LIST_FILE or ON_DECK_CHANGED_CMD). Consumed by slideshow.sh,
# which dispatches to either feh-slideshow.sh or imv-slideshow.sh — see
# those scripts, not feh/imv specifically, for what reads these:
#   SLIDE_LIST_FILE            optional — path to write an ordered, one-path-per-line filelist
#                              after each pass that actually changed something. Plain directory
#                              listing/sort can't reproduce the deck's real order (slide keys
#                              don't sort that way), so this is written explicitly in the API's
#                              own order. Format matches feh(1)'s `-f`/`--filelist`; imv has no
#                              equivalent flag, so imv-slideshow.sh reads this file itself instead.
#   SLIDE_TICK_SECONDS         optional — the fixed slideshow delay (seconds) you'll pair with
#                              SLIDE_LIST_FILE (default: 1) — feh's `-D` / imv's `-t`, both only
#                              support one global delay, so each slide's own `time` is approximated
#                              by repeating its path round(time / tick) times in the filelist —
#                              redisplaying the same file back-to-back is an effectively invisible
#                              "reload".
#   ON_DECK_CHANGED_CMD        optional — shell command run after a pass that changed the deck
#                              (new/updated/removed slides, or just reordering) and finished
#                              writing SLIDE_LIST_FILE — e.g. a command that (re)launches the
#                              display client, since neither feh nor imv notices a changed
#                              filelist on its own. See slideshow.sh.
#
# Requires: curl, jq, chromium (or chromium-browser), coreutils `timeout`.
# Recommended: fonts-liberation (metric-compatible stand-in for Arial, the
# slides' default font). A template naming another typeface needs that font
# installed on the device.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUTPUT_DIR="${OUTPUT_DIR:-${SCRIPT_DIR}/deck}"
POLL_INTERVAL_SECONDS="${POLL_INTERVAL_SECONDS:-60}"
MANIFEST_FILE="${OUTPUT_DIR}/manifest.json"
# Outcome of the last pass (endpoint, user, errors; never the password), for
# a display to show while it has no slides yet: see kiosk-session.sh.
STATUS_FILE="${OUTPUT_DIR}/status.json"
CURL_ERROR_FILE="${OUTPUT_DIR}/.tmp/curl-error"
TMP_DIR="${OUTPUT_DIR}/.tmp"

SLIDE_LIST_FILE="${SLIDE_LIST_FILE:-}"
SLIDE_TICK_SECONDS="${SLIDE_TICK_SECONDS:-1}"
ON_DECK_CHANGED_CMD="${ON_DECK_CHANGED_CMD:-}"
PRESENTATION_RESOLUTION="${PRESENTATION_RESOLUTION:-}"
# Sent with every heartbeat so the admin's check-ins list can tell Pis
# behind one venue NAT (one public IP) apart.
DEVICE_NAME="${DEVICE_NAME:-$(hostname 2>/dev/null || true)}"
RENDER_CMD="${RENDER_CMD:-}"
RENDER_TIMEOUT_SECONDS="${RENDER_TIMEOUT_SECONDS:-300}"
RENDER_EXTRA_ARGS="${RENDER_EXTRA_ARGS:-}"

# curl retry flags cover a single request's transient failures (dropped
# connection, timeout, 5xx); the outer loop (run_loop) is what carries the
# device through a longer outage — it just tries the whole pass again next
# poll instead of giving up. --retry-all-errors needs curl >= 7.71 (ships
# on any current Raspberry Pi OS); drop it on older images if needed.
CURL_OPTS=(
  --silent --show-error --fail
  --connect-timeout 10 --max-time 30
  --retry 5 --retry-delay 2 --retry-max-time 60 --retry-all-errors
)

log() {
  printf '%s [presentation-sync] %s\n' "$(date -Iseconds)" "$1" >&2
}

require_env() {
  local missing=()
  [[ -z "${PRESENTATION_API_URL:-}" ]] && missing+=(PRESENTATION_API_URL)
  [[ -z "${PRESENTATION_USER:-}" ]] && missing+=(PRESENTATION_USER)
  [[ -z "${PRESENTATION_PASSWORD:-}" ]] && missing+=(PRESENTATION_PASSWORD)
  if (( ${#missing[@]} > 0 )); then
    log "Missing required environment variable(s): ${missing[*]}"
    exit 1
  fi

  if [[ -n "$SLIDE_LIST_FILE" ]] && ! [[ "$SLIDE_TICK_SECONDS" =~ ^[1-9][0-9]*$ ]]; then
    log "SLIDE_TICK_SECONDS must be a positive integer (got '${SLIDE_TICK_SECONDS}')"
    exit 1
  fi

  # Shape-only check — the API is the source of truth for which resolutions
  # are actually allowed (GET /presentation/resolutions); see the header
  # comment for why this doesn't call that endpoint at startup.
  if [[ -n "$PRESENTATION_RESOLUTION" ]] && ! [[ "$PRESENTATION_RESOLUTION" =~ ^[0-9]+x[0-9]+$ ]]; then
    log "PRESENTATION_RESOLUTION must look like WIDTHxHEIGHT, e.g. 1920x1080 (got '${PRESENTATION_RESOLUTION}')"
    exit 1
  fi

  if ! [[ "$RENDER_TIMEOUT_SECONDS" =~ ^[1-9][0-9]*$ ]]; then
    log "RENDER_TIMEOUT_SECONDS must be a positive integer (got '${RENDER_TIMEOUT_SECONDS}')"
    exit 1
  fi
}

# The size slides are rendered at: the requested resolution, or the API's
# default (1920x1080) when none is set — the HTML is laid out for exactly
# this viewport.
render_size() {
  local resolution="${PRESENTATION_RESOLUTION:-1920x1080}"
  printf '%s,%s' "${resolution%x*}" "${resolution#*x}"
}

require_tools() {
  local missing=()
  command -v curl >/dev/null 2>&1 || missing+=(curl)
  command -v jq >/dev/null 2>&1 || missing+=(jq)
  command -v timeout >/dev/null 2>&1 || missing+=(coreutils)

  if [[ -z "$RENDER_CMD" ]]; then
    local candidate
    for candidate in chromium chromium-browser; do
      if command -v "$candidate" >/dev/null 2>&1; then
        RENDER_CMD="$candidate"
        break
      fi
    done
  fi
  if [[ -z "$RENDER_CMD" ]] || ! command -v "$RENDER_CMD" >/dev/null 2>&1; then
    missing+=(chromium)
  fi

  if (( ${#missing[@]} > 0 )); then
    log "Missing required tool(s): ${missing[*]} — install with 'sudo apt install ${missing[*]}' (on Bullseye or older the browser package is chromium-browser)"
    exit 1
  fi
}

# Renders one slide's HTML file to a PNG at render_size(). A throwaway
# profile per render keeps it from ever clashing with a browser already
# running on the device (or a previous render that was killed). Returns
# non-zero — leaving no output file — on a failed or timed-out render.
render_slide() {
  local html_file="$1" png_file="$2"
  local profile_dir="${TMP_DIR}/chromium-profile"
  local render_log="${TMP_DIR}/render.log"
  rm -rf "$profile_dir" "$png_file"

  local extra_args=()
  # Word-splitting is the point here: RENDER_EXTRA_ARGS holds several flags.
  # shellcheck disable=SC2206
  [[ -n "$RENDER_EXTRA_ARGS" ]] && extra_args=($RENDER_EXTRA_ARGS)

  if timeout --kill-after=10 "$RENDER_TIMEOUT_SECONDS" "$RENDER_CMD" \
      --headless \
      --disable-gpu \
      --no-first-run \
      --no-default-browser-check \
      --disable-extensions \
      --hide-scrollbars \
      --force-device-scale-factor=1 \
      --user-data-dir="$profile_dir" \
      --window-size="$(render_size)" \
      --screenshot="$png_file" \
      "${extra_args[@]}" \
      "file://${html_file}" >"$render_log" 2>&1 \
    && [[ -s "$png_file" ]]; then
    rm -rf "$profile_dir"
    return 0
  fi

  log "Render failed for $(basename "$html_file"): $(tail -n 3 "$render_log" 2>/dev/null | tr '\n' ' ')"
  rm -rf "$profile_dir" "$png_file"
  return 1
}

# Runs curl, still logging its errors, and keeps the last one in
# CURL_ERROR_FILE: api_get runs in a $(...) subshell, so a variable would
# not reach status.json.
api_curl() {
  local rc=0
  curl "${CURL_OPTS[@]}" --user "${PRESENTATION_USER}:${PRESENTATION_PASSWORD}" "$@" 2>"${CURL_ERROR_FILE}.new" || rc=$?
  if [[ -s "${CURL_ERROR_FILE}.new" ]]; then
    cat "${CURL_ERROR_FILE}.new" >&2
    tail -n 1 "${CURL_ERROR_FILE}.new" > "$CURL_ERROR_FILE"
  fi
  rm -f "${CURL_ERROR_FILE}.new"
  return "$rc"
}

# The last curl error as a short, readable reason.
last_curl_error() {
  local error code
  error="$(sed 's/^curl: ([0-9]*) //' "$CURL_ERROR_FILE" 2>/dev/null || true)"
  if [[ "$error" =~ returned\ error:\ ([0-9]{3}) ]]; then
    code="${BASH_REMATCH[1]}"
    case "$code" in
      401) error="HTTP 401: user or password rejected" ;;
      403) error="HTTP 403: forbidden" ;;
      404) error="HTTP 404: wrong API URL?" ;;
      *) error="HTTP ${code}" ;;
    esac
  fi
  printf '%s' "${error:-unknown error}"
}

api_get() {
  # $1 = path relative to PRESENTATION_API_URL (may be empty for the list
  # endpoint itself), written to stdout. Covers both the list call and the
  # per-slide HTML download, so PRESENTATION_RESOLUTION only needs wiring
  # in this one place.
  local path="$1"
  local url="${PRESENTATION_API_URL%/}"
  [[ -n "$path" ]] && url="${url}/${path}"
  [[ -n "$PRESENTATION_RESOLUTION" ]] && url="${url}?resolution=${PRESENTATION_RESOLUTION}"
  api_curl "$url"
}

api_post() {
  # $1 = path relative to PRESENTATION_API_URL, $2 = optional JSON body
  local path="$1"
  local url="${PRESENTATION_API_URL%/}/${path}"
  if [[ -n "${2:-}" ]]; then
    api_curl -X POST -H 'Content-Type: application/json' --data "$2" "$url"
  else
    api_curl -X POST "$url"
  fi
}

# Tells the API "this device is alive" so staff can see which Pis are
# actively checking in (and from which IP) — see docs/apps/api.md
# (presentation slide deck) for what the API does with it. Deliberately
# best-effort: a heartbeat failure is logged but never fails the sync pass
# or triggers the outer backoff — the deck sync itself is what matters.
send_heartbeat() {
  local body=""
  [[ -n "$DEVICE_NAME" ]] && body="$(jq -cn --arg deviceName "$DEVICE_NAME" '{deviceName: $deviceName}')"
  if api_post "heartbeat" "$body" >/dev/null; then
    STATUS_HEARTBEAT="ok"
  else
    STATUS_HEARTBEAT="failed ($(last_curl_error))"
    log "Heartbeat call failed (non-fatal) — will retry next pass"
  fi
}

STATUS_HEARTBEAT=""
STATUS_DECK=""

# Best-effort: a failure here never fails the pass.
write_status() {
  local slides
  slides=$(jq '.slides | length' "$MANIFEST_FILE" 2>/dev/null || echo 0)
  jq -n \
    --arg checkedAt "$(date -Iseconds)" \
    --arg apiUrl "$PRESENTATION_API_URL" \
    --arg user "$PRESENTATION_USER" \
    --arg resolution "${PRESENTATION_RESOLUTION:-server default}" \
    --arg ok "$1" \
    --arg deck "$STATUS_DECK" \
    --arg heartbeat "$STATUS_HEARTBEAT" \
    --argjson slides "${slides:-0}" \
    '{checkedAt: $checkedAt, apiUrl: $apiUrl, user: $user, resolution: $resolution,
      ok: ($ok == "0"), deck: $deck, heartbeat: $heartbeat, slidesOnDisk: $slides}' \
    > "${STATUS_FILE}.tmp" 2>/dev/null &&
    mv -f "${STATUS_FILE}.tmp" "$STATUS_FILE" ||
    log "Could not write ${STATUS_FILE} (non-fatal)"
}

# One sync pass plus its status.json.
sync_pass() {
  local rc=0
  STATUS_HEARTBEAT=""
  STATUS_DECK=""
  rm -f "$CURL_ERROR_FILE"
  sync_once || rc=$?
  write_status "$rc"
  return "$rc"
}

# Slide keys are already filesystem-safe (`slide-<id>` / `slide-<id>-<id>`)
# but the manifest comes from the network, so sanitize defensively before
# ever using a key as part of a filesystem path.
safe_filename() {
  printf '%s' "$1" | tr -cd 'A-Za-z0-9_-'
}

# Writes an ordered filelist (one absolute image path per line, format
# matches feh(1)'s `-f`/`--filelist` — imv-slideshow.sh reads the same file
# itself instead, since imv has no equivalent flag), in the deck's real
# order (taken straight from the API's own array order —
# `PresentationService.listSlides` already sorts by each slide's `order`
# column, so no re-sorting needed here). Each path is repeated
# round(time / SLIDE_TICK_SECONDS) times so a fixed slideshow delay
# (feh's `-D`, imv's `-t`) approximates that slide's own `time` — neither
# tool has a per-image duration, so this is the least invasive way to get
# one back without a separate controller process.
write_slide_list() {
  local list_json="$1"
  local tmp_list="${TMP_DIR}/slide-list.txt.tmp"
  : > "$tmp_list"

  while IFS=$'\t' read -r key slide_time; do
    local file="${OUTPUT_DIR}/$(safe_filename "$key").png"
    local reps=$(( (slide_time + SLIDE_TICK_SECONDS / 2) / SLIDE_TICK_SECONDS ))
    (( reps < 1 )) && reps=1
    for ((i = 0; i < reps; i++)); do
      printf '%s\n' "$file" >> "$tmp_list"
    done
  done < <(jq -r '.slides[] | [.key, .time] | @tsv' <<<"$list_json")

  # Only replace it when it differs: display watchers (kiosk-session.sh)
  # restart the slideshow whenever the file changes.
  if [[ -f "$SLIDE_LIST_FILE" ]] && cmp -s "$tmp_list" "$SLIDE_LIST_FILE"; then
    rm -f "$tmp_list"
    return 1
  fi
  mv -f "$tmp_list" "$SLIDE_LIST_FILE"
}

sync_once() {
  mkdir -p "$OUTPUT_DIR" "$TMP_DIR"

  send_heartbeat

  local list_json
  if ! list_json=$(api_get ""); then
    STATUS_DECK="could not load the deck ($(last_curl_error))"
    log "Could not reach the presentation API (offline or unreachable) — will retry next pass"
    return 1
  fi

  local deck_hash
  deck_hash=$(jq -r '.hash' <<<"$list_json")

  local previous_deck_hash=""
  if [[ -f "$MANIFEST_FILE" ]]; then
    previous_deck_hash=$(jq -r '.deckHash // ""' "$MANIFEST_FILE" 2>/dev/null || echo "")
  fi

  if [[ -n "$deck_hash" && "$deck_hash" == "$previous_deck_hash" ]]; then
    log "Deck unchanged (hash ${deck_hash}) — nothing to sync"
    # Still repair a filelist that no longer matches the deck (an older
    # feh-slideshow.sh let feh write its stale list back over it).
    if [[ -n "$SLIDE_LIST_FILE" ]] && write_slide_list "$list_json"; then
      log "Slide list did not match the deck — rewrote ${SLIDE_LIST_FILE}"
    fi
    STATUS_DECK="up to date"
    return 0
  fi

  local updated=0 skipped=0 failed=0
  local new_files=()

  while IFS=$'\t' read -r key hash; do
    local file="$(safe_filename "$key").png"
    new_files+=("$file")

    local previous_hash=""
    if [[ -f "$MANIFEST_FILE" ]]; then
      previous_hash=$(jq -r --arg key "$key" '.slides[]? | select(.key == $key) | .hash // ""' "$MANIFEST_FILE" 2>/dev/null || echo "")
    fi

    if [[ "$hash" == "$previous_hash" && -f "${OUTPUT_DIR}/${file}" ]]; then
      skipped=$((skipped + 1))
      continue
    fi

    local tmp_html="${TMP_DIR}/$(safe_filename "$key").html"
    local tmp_png="${TMP_DIR}/${file}"
    if ! api_get "$(safe_filename "$key")/html" > "$tmp_html"; then
      rm -f "$tmp_html"
      failed=$((failed + 1))
      log "Failed to download slide ${key} — will retry next pass"
    elif ! render_slide "$tmp_html" "$tmp_png"; then
      rm -f "$tmp_html"
      failed=$((failed + 1))
      log "Failed to render slide ${key} — keeping the previous image, will retry next pass"
    else
      rm -f "$tmp_html"
      # Same filesystem as OUTPUT_DIR, so this replace is atomic: the
      # display never sees a half-written image.
      mv -f "$tmp_png" "${OUTPUT_DIR}/${file}"
      updated=$((updated + 1))
      log "Synced ${key} (hash ${hash})"
    fi
  done < <(jq -r '.slides[] | [.key, .hash] | @tsv' <<<"$list_json")

  # Only prune files that belonged to a slide the manifest previously
  # tracked and that is no longer in the deck — never a blind wildcard
  # delete, so anything an operator dropped in this folder is left alone.
  local removed=0
  if [[ -f "$MANIFEST_FILE" ]]; then
    local new_files_list=""
    if (( ${#new_files[@]} > 0 )); then
      new_files_list=$(printf '%s\n' "${new_files[@]}")
    fi
    while IFS= read -r old_file; do
      if [[ -n "$old_file" ]] && ! grep -qxF "$old_file" <<<"$new_files_list"; then
        rm -f "${OUTPUT_DIR}/${old_file}"
        removed=$((removed + 1))
      fi
    done < <(jq -r '.slides[]? | (.key | gsub("[^A-Za-z0-9_-]"; "")) + ".png"' "$MANIFEST_FILE" 2>/dev/null || true)
  fi

  if (( failed > 0 )); then
    log "Sync pass incomplete: ${updated} updated, ${skipped} unchanged, ${failed} failed, ${removed} removed"
    STATUS_DECK="${failed} slide(s) failed to download or render, see journalctl -u presentation-sync"
    return 1
  fi

  # Written last and atomically: the manifest is the source of truth for
  # "what's currently on disk", so it must never point at a slide whose
  # download didn't actually succeed.
  jq -n --arg deckHash "$deck_hash" --arg syncedAt "$(date -Iseconds)" --argjson slides "$(jq '.slides' <<<"$list_json")" \
    '{deckHash: $deckHash, syncedAt: $syncedAt, slides: $slides}' > "${MANIFEST_FILE}.tmp"
  mv -f "${MANIFEST_FILE}.tmp" "$MANIFEST_FILE"

  log "Sync pass complete: ${updated} updated, ${skipped} unchanged, ${removed} removed"
  STATUS_DECK="synced"

  # Reaching here means the rollup hash differed from last time (the
  # early-return above caught the truly-unchanged case) — so even a pass
  # with 0 downloads (e.g. just a reorder) still needs a fresh slide list.
  if [[ -n "$SLIDE_LIST_FILE" ]]; then
    write_slide_list "$list_json" || true
  fi

  if [[ -n "$ON_DECK_CHANGED_CMD" ]]; then
    log "Deck changed — running ON_DECK_CHANGED_CMD"
    if bash -c "$ON_DECK_CHANGED_CMD"; then
      :
    else
      local hook_status=$?
      log "ON_DECK_CHANGED_CMD failed (exit ${hook_status}) — deck is still synced to disk, will try the hook again next change"
    fi
  fi

  return 0
}

run_loop() {
  local backoff="$POLL_INTERVAL_SECONDS"
  local max_backoff=$(( POLL_INTERVAL_SECONDS * 10 ))

  while true; do
    if sync_pass; then
      backoff="$POLL_INTERVAL_SECONDS"
    else
      backoff=$(( backoff * 2 ))
      (( backoff > max_backoff )) && backoff=$max_backoff
      log "Backing off for ${backoff}s after a failed pass"
    fi
    sleep "$backoff"
  done
}

main() {
  require_tools
  require_env

  if [[ "${1:-}" == "--once" ]]; then
    sync_pass
    exit $?
  fi

  run_loop
}

main "$@"
