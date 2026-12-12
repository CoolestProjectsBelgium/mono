#!/usr/bin/env bash
#
# Applies /boot/firmware/display-settings.txt -- the display's name, Wi-Fi
# and presentation API login -- at EVERY boot (display-settings.service,
# before NetworkManager). To change them on the day: take the card out, edit
# that file on any computer, put it back, power on.
#
# Nothing is written to the OS: the Wi-Fi connections go to NetworkManager's
# in-memory directory (/run), the API overrides to /run/display-settings, and
# the name to /etc/hostname + /etc/hosts, which the read-only root keeps in
# RAM too. So the file is the single source of truth, re-read every boot.
#
# The file is parsed, never executed: NAME=value lines, '#' starts a comment
# line, quotes around a value are optional, Windows line endings are fine.

set -uo pipefail

SETTINGS="${DISPLAY_SETTINGS_FILE:-/boot/firmware/display-settings.txt}"
NM_DIR=/run/NetworkManager/system-connections
API_ENV=/run/display-settings/presentation-sync.env
KNOWN_KEYS=" HOSTNAME WIFI_SSID WIFI_PASSWORD WIFI_HIDDEN WIFI_COUNTRY WIFI2_SSID WIFI2_PASSWORD
  PRESENTATION_API_URL PRESENTATION_USER PRESENTATION_PASSWORD "

log() { printf 'display-settings: %s\n' "$1"; }

declare -A cfg=()
if [[ -r "$SETTINGS" ]]; then
  n=0
  while IFS= read -r line || [[ -n "$line" ]]; do
    n=$((n + 1))
    line="${line%$'\r'}"
    line="${line#$'\xef\xbb\xbf'}" # UTF-8 BOM (Windows Notepad)
    [[ "$line" =~ ^[[:space:]]*(#|$) ]] && continue
    if [[ ! "$line" =~ ^[[:space:]]*([A-Za-z0-9_]+)[[:space:]]*=(.*)$ ]]; then
      # Don't echo the line: it may hold a password.
      log "line ${n}: not NAME=value, ignored"
      continue
    fi
    key="${BASH_REMATCH[1]^^}" value="${BASH_REMATCH[2]}"
    value="${value#"${value%%[![:space:]]*}"}"
    value="${value%"${value##*[![:space:]]}"}"
    if [[ "$value" =~ ^\"(.*)\"$ || "$value" =~ ^\'(.*)\'$ ]]; then value="${BASH_REMATCH[1]}"; fi
    if [[ "$KNOWN_KEYS" =~ [[:space:]]${key}[[:space:]] ]]; then
      cfg[$key]="$value"
    else
      log "line ${n}: unknown setting ${key}, ignored"
    fi
  done <"$SETTINGS"
else
  log "${SETTINGS} not found: keeping the current name, Wi-Fi off (Ethernet still works)"
fi

# --- Name -------------------------------------------------------------------

name="${cfg[HOSTNAME]:-}"
name="${name,,}"
if [[ -z "$name" ]]; then
  name="$(cat /etc/hostname 2>/dev/null)"
elif [[ ! "$name" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$ ]]; then
  log "HOSTNAME '${name}' is not valid (letters, digits and dashes only): keeping '$(cat /etc/hostname 2>/dev/null)'"
  name="$(cat /etc/hostname 2>/dev/null)"
fi
if [[ -n "$name" ]]; then
  # Only write when it changed (on a writable root that saves SD wear).
  [[ "$(cat /etc/hostname 2>/dev/null)" == "$name" ]] || printf '%s\n' "$name" >/etc/hostname
  hostname "$name"
  if grep -q '^127\.0\.1\.1[[:space:]]' /etc/hosts; then
    grep -q -x "127\.0\.1\.1[[:space:]]*${name}" /etc/hosts ||
      sed -i -E "s/^127\.0\.1\.1[[:space:]].*/127.0.1.1\t${name}/" /etc/hosts
  else
    printf '127.0.1.1\t%s\n' "$name" >>/etc/hosts
  fi
fi

# --- Wi-Fi ------------------------------------------------------------------

install -d -m 700 "$NM_DIR"
rm -f "$NM_DIR"/display-wifi-*.nmconnection

country="${cfg[WIFI_COUNTRY]:-}"
country="${country^^}"
if [[ -n "$country" ]]; then
  if [[ "$country" =~ ^[A-Z]{2}$ ]]; then
    iw reg set "$country" 2>/dev/null || log "could not set the Wi-Fi country to ${country}"
  else
    log "WIFI_COUNTRY '${country}' is not a two-letter code: keeping the built-in one"
  fi
fi

hidden="${cfg[WIFI_HIDDEN]:-no}"
hidden="${hidden,,}"
case "$hidden" in
  yes | true | 1) hidden=yes ;;
  no | false | 0 | "") hidden=no ;;
  *) log "WIFI_HIDDEN '${hidden}' is not yes or no: using no"; hidden=no ;;
esac

# add_wifi ID SSID PASSWORD HIDDEN PRIORITY: an empty password = open network.
added=()
add_wifi() {
  local id="$1" ssid="$2" password="$3" hidden="$4" priority="$5" file err
  [[ -n "$ssid" ]] || return 0
  # Checked here: `nmcli --offline` doesn't validate the password, and
  # NetworkManager would only fail later, silently, when connecting.
  if (($(printf '%s' "$ssid" | wc -c) > 32)); then
    log "Wi-Fi '${ssid}' skipped: the network name is longer than 32 bytes"
    return 0
  fi
  if [[ -n "$password" && ! ((${#password} -ge 8 && ${#password} -le 63) || "$password" =~ ^[0-9A-Fa-f]{64}$) ]]; then
    log "Wi-Fi '${ssid}' skipped: the password must be 8-63 characters (it has ${#password}), or empty for an open network"
    return 0
  fi
  file="${NM_DIR}/display-wifi-${id}.nmconnection"
  local args=(--offline connection add type wifi con-name "display-wifi-${id}" ifname wlan0
    ssid "$ssid" 802-11-wireless.hidden "$hidden" connection.autoconnect-priority "$priority"
    ipv4.method auto ipv6.method auto)
  [[ -z "$password" ]] || args+=(wifi-sec.key-mgmt wpa-psk wifi-sec.psk "$password")
  # nmcli quotes the values for the keyfile; its errors never contain the
  # password.
  if err="$( (umask 077 && nmcli "${args[@]}" >"${file}.tmp") 2>&1)"; then
    mv "${file}.tmp" "$file"
    added+=("'${ssid}'$([[ -z "$password" ]] && echo ' (open)')$([[ "$hidden" == yes ]] && echo ' (hidden)')")
  else
    rm -f "${file}.tmp"
    log "Wi-Fi '${ssid}' skipped: ${err//$'\n'/ }"
  fi
}
add_wifi 1 "${cfg[WIFI_SSID]:-}" "${cfg[WIFI_PASSWORD]:-}" "$hidden" 20
add_wifi 2 "${cfg[WIFI2_SSID]:-}" "${cfg[WIFI2_PASSWORD]:-}" no 10

if ((${#added[@]})); then
  # Raspberry Pi OS keeps Wi-Fi switched off until a country is set (the
  # country is set above or on the kernel command line): NetworkManager's
  # saved radio switch (it soft-blocks the radio at start when it says false)
  # and systemd's saved rfkill state. raspi-config's country setting flips
  # all three; do the same before NetworkManager starts. bake.sh already
  # switched them on in the image; this keeps a card working whatever was
  # saved since. Written only when they differ (SD wear on a writable root).
  nm_state=/var/lib/NetworkManager/NetworkManager.state
  if [[ ! -f "$nm_state" ]]; then
    printf '[main]\nWirelessEnabled=true\n' >"$nm_state"
  elif grep -q '^WirelessEnabled=' "$nm_state"; then
    grep -q -x 'WirelessEnabled=true' "$nm_state" || sed -i 's/^WirelessEnabled=.*/WirelessEnabled=true/' "$nm_state"
  else
    sed -i 's/^\[main\]$/[main]\nWirelessEnabled=true/' "$nm_state"
  fi
  for saved in /var/lib/systemd/rfkill/*:wlan; do
    [[ -e "$saved" && "$(cat "$saved")" != 0 ]] && echo 0 >"$saved"
  done
  rfkill unblock wifi 2>/dev/null || true
fi

# --- Presentation API ---------------------------------------------------------

# Overrides for /etc/presentation-sync.env (the values built into the card),
# read after it by presentation-sync.service (drop-in sd-card-image.conf).
# An empty or missing setting keeps the built-in value.
api=()
install -d -m 700 "$(dirname "$API_ENV")"
(
  umask 077
  echo "# Generated at boot from ${SETTINGS} by display-settings.sh."
  for key in PRESENTATION_API_URL PRESENTATION_USER PRESENTATION_PASSWORD; do
    value="${cfg[$key]:-}"
    [[ -n "$value" ]] || continue
    if [[ "$value" == *[[:cntrl:]]* ]]; then
      log "${key} contains control characters, ignored" >&2
      continue
    fi
    if [[ "$key" == PRESENTATION_API_URL && ! "$value" =~ ^https?://[^[:space:]]+$ ]]; then
      log "PRESENTATION_API_URL is not an http(s) URL, ignored" >&2
      continue
    fi
    value="${value//\\/\\\\}"
    value="${value//\"/\\\"}"
    printf '%s="%s"\n' "$key" "$value"
  done
) >"${API_ENV}.tmp" # (its log lines go to stderr: the journal too)
mv "${API_ENV}.tmp" "$API_ENV"
for key in PRESENTATION_API_URL PRESENTATION_USER PRESENTATION_PASSWORD; do
  grep -q "^${key}=" "$API_ENV" && api+=("${key#PRESENTATION_}")
done

log "name ${name:-unchanged}; Wi-Fi: ${added[*]:-none (Ethernet only)}; API from this file: ${api[*]:-none (built-in)}"
exit 0
