#!/usr/bin/env bash
#
# Builds a ready-to-flash SD card image for one venue display (Raspberry Pi 3
# or newer). Flash it, power the Pi on, and it applies its settings once,
# switches to a read-only root and boots into the slide deck — see
# docs/apps/presentation.md#sd-card-image.
#
# Two stages:
#   1. Bake (shared by every card, cached per day): the newest Raspberry Pi OS
#      Lite 64-bit, fully upgraded, with Chromium, the kiosk and overlayroot
#      installed by device/bake.sh, which runs inside the image under proot +
#      qemu-user (no loop mounts or privileges). The root filesystem is
#      rebuilt to fit and a small 'slides' partition is added for the deck.
#   2. Per card (seconds), on the FAT boot partition from the settings file:
#      display-settings.txt (name, Wi-Fi, API login; re-read at EVERY boot,
#      so it can be edited on any computer on the day) and a cloud-init
#      first-boot config (admin/SSH account, timezone, built-in API config).
#
# Usage:
#   ./build-image.sh [--hostname NAME] [--out DIR] [--xz] [--rebake] SETTINGS_FILE
#
#   --hostname NAME   override DEVICE_HOSTNAME from the settings file, so one
#                     settings file builds the whole fleet
#   --out DIR         output directory (default: ./out next to this script)
#   --xz              also compress the image (.img.xz)
#   --rebake          bake a fresh OS image even if today's is cached
#
# Requires Linux and root (uid 0, no extra privileges; the Dev Container
# qualifies): bash 4+, curl, xz, mtools, openssl, python3, proot, qemu-user
# (qemu-aarch64), e2fsprogs, fdisk (sfdisk). Debian:
#   apt-get install curl xz-utils mtools openssl python3 proot qemu-user e2fsprogs fdisk

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(dirname "$SCRIPT_DIR")"
CACHE_DIR="${SCRIPT_DIR}/cache"
OUT_DIR="${SCRIPT_DIR}/out"
LATEST_URL=https://downloads.raspberrypi.com/raspios_lite_arm64_latest
SLIDES_MB=256
export MTOOLS_SKIP_CHECK=1

log() { printf '[build-image] %s\n' "$1" >&2; }
die() {
  printf '[build-image] ERROR: %s\n' "$1" >&2
  exit 1
}
usage() {
  sed -n '/^# Usage:/,/^# Requires/p' "${BASH_SOURCE[0]}" | sed '$d; s/^# \{0,1\}//' >&2
  exit "${1:-1}"
}

hostname_override=""
compress=no
rebake=no
settings_file=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --hostname) hostname_override="${2:?--hostname needs a value}"; shift 2 ;;
    --out) OUT_DIR="${2:?--out needs a value}"; shift 2 ;;
    --xz) compress=yes; shift ;;
    --rebake) rebake=yes; shift ;;
    -h | --help) usage 0 ;;
    -*) die "unknown option $1" ;;
    *) [[ -z "$settings_file" ]] || die "only one settings file"; settings_file="$1"; shift ;;
  esac
done
[[ -n "$settings_file" ]] || usage
[[ -f "$settings_file" ]] || die "settings file not found: $settings_file"

[[ "$(uname -s)" == Linux ]] || die "needs Linux (e.g. the Dev Container)"
[[ "$(id -u)" == 0 ]] || die "run as root: unpacking the OS image must keep its file owners (no extra privileges needed)"
missing=()
for cmd in curl xz mcopy mtype openssl od python3 proot qemu-aarch64 debugfs dumpe2fs mkfs.ext4 sfdisk sha256sum; do
  command -v "$cmd" >/dev/null 2>&1 || missing+=("$cmd")
done
((${#missing[@]} == 0)) ||
  die "missing tools: ${missing[*]} (Debian: apt-get install curl xz-utils mtools openssl python3 proot qemu-user e2fsprogs fdisk)"

sha256() { sha256sum | awk '{print $1}'; }
# MBR partition entry N (1-4): start sector / sector count.
part_start() { od -An -tu4 -j $((446 + ($2 - 1) * 16 + 8)) -N4 "$1" | tr -d ' \n'; }
part_size() { od -An -tu4 -j $((446 + ($2 - 1) * 16 + 12)) -N4 "$1" | tr -d ' \n'; }
# Copy COUNT bytes from IN at offset SKIP to OUT at offset SEEK.
copy_bytes() {
  dd if="$1" of="$2" bs=4M iflag=skip_bytes,count_bytes oflag=seek_bytes conv=notrunc,sparse \
    skip="$3" seek="$4" count="$5" status=none
}

# --- Settings ---------------------------------------------------------------

DEVICE_HOSTNAME="" TIMEZONE=Europe/Brussels KEYBOARD_LAYOUT=""
ADMIN_USER=cpadmin ADMIN_PASSWORD="" SSH_AUTHORIZED_KEYS=""
WIFI_SSID="" WIFI_PASSWORD="" WIFI_COUNTRY="" WIFI_HIDDEN=no WIFI2_SSID="" WIFI2_PASSWORD=""
PRESENTATION_API_URL="" PRESENTATION_USER="" PRESENTATION_PASSWORD=""
PRESENTATION_RESOLUTION="" POLL_INTERVAL_SECONDS=60 RENDER_EXTRA_ARGS=--no-sandbox
READ_ONLY_ROOT=yes BASE_IMAGE_URL=""
# shellcheck source-path=SCRIPTDIR source=settings.env.example
source "$settings_file"
[[ -z "$hostname_override" ]] || DEVICE_HOSTNAME="$hostname_override"

for var in DEVICE_HOSTNAME TIMEZONE KEYBOARD_LAYOUT ADMIN_USER ADMIN_PASSWORD WIFI_SSID WIFI_PASSWORD \
  WIFI_COUNTRY WIFI2_SSID WIFI2_PASSWORD PRESENTATION_API_URL PRESENTATION_USER PRESENTATION_PASSWORD \
  PRESENTATION_RESOLUTION POLL_INTERVAL_SECONDS RENDER_EXTRA_ARGS READ_ONLY_ROOT BASE_IMAGE_URL; do
  [[ "${!var}" != *[[:cntrl:]]* ]] || die "$var must be a single line without control characters"
done
not_placeholder() { [[ "${!1}" != change-me ]] || die "$1 is still 'change-me' in $settings_file"; }

[[ "$DEVICE_HOSTNAME" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$ ]] ||
  die "DEVICE_HOSTNAME must be lowercase letters, digits and dashes (got '$DEVICE_HOSTNAME')"
[[ "$TIMEZONE" =~ ^[A-Za-z0-9_+/-]+$ ]] || die "TIMEZONE looks wrong: '$TIMEZONE'"
[[ -z "$KEYBOARD_LAYOUT" || "$KEYBOARD_LAYOUT" =~ ^[a-z]{2,8}$ ]] || die "KEYBOARD_LAYOUT looks wrong: '$KEYBOARD_LAYOUT'"
[[ "$ADMIN_USER" =~ ^[a-z_][a-z0-9_-]{0,31}$ ]] || die "ADMIN_USER must be a valid Linux user name"
[[ "$ADMIN_USER" != root && "$ADMIN_USER" != presentation ]] || die "ADMIN_USER can't be '$ADMIN_USER'"
not_placeholder ADMIN_PASSWORD
ssh_keys=()
while IFS= read -r key; do
  [[ -z "${key// /}" ]] && continue
  [[ "$key" =~ ^(ssh-|ecdsa-|sk-) ]] || die "SSH_AUTHORIZED_KEYS has a line that isn't a public key: '${key:0:30}…'"
  ssh_keys+=("$key")
done <<<"$SSH_AUTHORIZED_KEYS"
[[ -n "$ADMIN_PASSWORD" || ${#ssh_keys[@]} -gt 0 ]] || die "set ADMIN_PASSWORD and/or SSH_AUTHORIZED_KEYS, or nobody can log in"

check_wifi() {
  local ssid="$1" password="$2" label="$3"
  [[ -z "$ssid" ]] && return
  ((${#ssid} <= 32)) || die "${label}_SSID is longer than 32 bytes"
  [[ "$password" != change-me ]] || die "${label}_PASSWORD is still 'change-me'"
  [[ -z "$password" || (${#password} -ge 8 && ${#password} -le 63) ]] ||
    die "${label}_PASSWORD must be 8-63 characters (or empty for an open network)"
}
check_wifi "$WIFI_SSID" "$WIFI_PASSWORD" WIFI
check_wifi "$WIFI2_SSID" "$WIFI2_PASSWORD" WIFI2
if [[ -n "$WIFI_SSID$WIFI2_SSID" ]]; then
  [[ "$WIFI_COUNTRY" =~ ^[A-Z]{2}$ ]] || die "WIFI_COUNTRY must be a two-letter code like BE (Wi-Fi stays off without it)"
fi
[[ "$WIFI_HIDDEN" == yes || "$WIFI_HIDDEN" == no ]] || die "WIFI_HIDDEN must be yes or no"
[[ "$READ_ONLY_ROOT" == yes || "$READ_ONLY_ROOT" == no ]] || die "READ_ONLY_ROOT must be yes or no"

[[ "$PRESENTATION_API_URL" =~ ^https?://[^[:space:]]+$ ]] || die "PRESENTATION_API_URL must be an http(s) URL"
[[ -n "$PRESENTATION_USER" ]] || die "PRESENTATION_USER is required"
[[ -n "$PRESENTATION_PASSWORD" ]] || die "PRESENTATION_PASSWORD is required"
not_placeholder PRESENTATION_PASSWORD
[[ -z "$PRESENTATION_RESOLUTION" || "$PRESENTATION_RESOLUTION" =~ ^[0-9]+x[0-9]+$ ]] ||
  die "PRESENTATION_RESOLUTION must look like 1920x1080"
[[ "$POLL_INTERVAL_SECONDS" =~ ^[0-9]+$ ]] || die "POLL_INTERVAL_SECONDS must be a number"

# --- Base image -------------------------------------------------------------

mkdir -p "$CACHE_DIR" "$OUT_DIR"
if [[ -z "$BASE_IMAGE_URL" ]]; then
  BASE_IMAGE_URL="$(curl -fsSI "$LATEST_URL" | awk 'tolower($1) == "location:" {print $2}' | tr -d '\r' | tail -n 1)"
  [[ -n "$BASE_IMAGE_URL" ]] || die "could not resolve the latest image from $LATEST_URL"
  log "Latest Raspberry Pi OS Lite 64-bit: $BASE_IMAGE_URL"
fi
base_name="$(basename "$BASE_IMAGE_URL")"
[[ "$base_name" == *.img.xz ]] || die "BASE_IMAGE_URL must point at an .img.xz file"
base_xz="${CACHE_DIR}/${base_name}"
if [[ ! -f "${base_xz}.sha256" ]]; then
  curl -fsSL --retry 3 -o "${base_xz}.sha256" "${BASE_IMAGE_URL}.sha256" || die "could not fetch ${BASE_IMAGE_URL}.sha256"
fi
if [[ ! -f "$base_xz" ]]; then
  log "Downloading $base_name (~550 MB, cached in ${CACHE_DIR})"
  curl -fL --retry 3 -o "${base_xz}.part" "$BASE_IMAGE_URL"
  mv "${base_xz}.part" "$base_xz"
fi
[[ "$(sha256 < "$base_xz")" == "$(awk '{print $1}' "${base_xz}.sha256")" ]] ||
  die "checksum mismatch for $base_xz — delete it and retry"

# --- Stage 1: bake (cached per day and per input) ----------------------------

bake_inputs=(
  "$SCRIPT_DIR"/device/bake.sh "$SCRIPT_DIR"/device/kiosk-session.sh
  "$APP_DIR"/sync-deck.sh "$APP_DIR"/slideshow.sh "$APP_DIR"/feh-slideshow.sh "$APP_DIR"/imv-slideshow.sh
  "$APP_DIR"/systemd/presentation-sync.service "$SCRIPT_DIR"/proot-compat.py
  "$SCRIPT_DIR"/device/display-settings.sh "$SCRIPT_DIR"/device/display-settings.service
)
bake_key="$( { echo "$base_name $SLIDES_MB"; cat "${bake_inputs[@]}" "${BASH_SOURCE[0]}"; } | sha256)"
baked="${CACHE_DIR}/baked-${base_name%.img.xz}-$(date +%Y%m%d)-${bake_key:0:12}.img"

bake() {
  local work base root boot_off p2s ids root_mb uuid disk_id p3s total
  work="$(mktemp -d "${CACHE_DIR}/bake.XXXXXX")"
  # shellcheck disable=SC2064
  trap "rm -rf '$work'" EXIT
  base="${work}/base.img"
  root="${work}/root"
  log "Bake: unpacking $base_name"
  xz -dc "$base_xz" > "$base"
  boot_off=$(($(part_start "$base" 1) * 512))
  p2s="$(part_start "$base" 2)"
  copy_bytes "$base" "${work}/root.ext4" $((p2s * 512)) 0 $(($(part_size "$base" 2) * 512))

  log "Bake: extracting the root filesystem"
  mkdir -p "$root"
  debugfs -R "rdump / $root" "${work}/root.ext4" 2>/dev/null
  # debugfs sets the mode before the owner, and chown clears setuid/setgid
  # (sudo, su, ...): re-apply every special bit from the original inodes.
  (cd "$root" && find . -type d -printf 'ls -p /%P\n') > "${work}/ls.cmd"
  debugfs -f "${work}/ls.cmd" "${work}/root.ext4" 2>/dev/null | awk '
    /^debugfs: ls -p / { dir = substr($0, 16); if (dir != "") dir = dir "/"; next }
    /^\/[0-9]+\/[0-7]+\// {
      split($0, f, "/"); mode = f[3]; name = f[6]
      if (name == "." || name == ".." || length(mode) < 4) next
      perm = substr(mode, length(mode) - 3)
      if (substr(perm, 1, 1) != "0") printf "%s\t%s%s\n", perm, dir, name
    }' | while IFS=$'\t' read -r perm path; do
    [[ -L "${root}/${path}" ]] || chmod "$perm" "${root}/${path}"
  done
  [[ -u "${root}/usr/bin/sudo" ]] || die "bake: failed to restore setuid bits (sudo is not setuid)"

  log "Bake: staging the boot partition and device scripts"
  mkdir -p "${root}/boot/firmware" "${root}/tmp/coolestprojects"
  mcopy -s -n -m -i "${base}@@${boot_off}" '::*' "${root}/boot/firmware/"
  cp "${bake_inputs[@]}" "${root}/tmp/coolestprojects/"
  {
    echo "baked: $(date -Iseconds)"
    echo "base image: $base_name"
    echo "repo: $(git -C "$APP_DIR" describe --always --dirty 2>/dev/null || echo unknown)"
  } > "${root}/tmp/coolestprojects/BUILD-INFO"

  log "Bake: upgrading and installing inside the image (arm64 under emulation, 10-30 min)"
  # proot-compat.py: Debian's proot can't translate faccessat2 & co. (see that file).
  python3 "${SCRIPT_DIR}/proot-compat.py" proot -0 -q qemu-aarch64 -r "$root" -b /dev -b /proc -b /sys -b /etc/resolv.conf -w / \
    /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin HOME=/root TERM=dumb LANG=C.UTF-8 \
    /bin/bash /tmp/coolestprojects/bake.sh
  rm -rf "${root}/tmp/coolestprojects"
  mv "${root}/boot/firmware" "${work}/boot"
  mkdir -m 755 "${root}/boot/firmware"

  log "Bake: building the partitions"
  ids="$(awk -F: '$1 == "presentation" {print $3 ":" $4}' "${root}/etc/passwd")"
  [[ -n "$ids" ]] || die "bake: the 'presentation' user was not created"
  # Read-only root: the used space plus a margin for the first boot's writes.
  root_mb=$(($(du -sm "$root" | cut -f1) * 110 / 100 + 256))
  root_mb=$(((root_mb + 3) / 4 * 4))
  uuid="$(dumpe2fs -h "${work}/root.ext4" 2>/dev/null | awk -F': *' '/^Filesystem UUID/ {print $2}')"
  mkfs.ext4 -q -F -L rootfs -U "$uuid" -d "$root" "${work}/root-new.ext4" "${root_mb}M"
  mkfs.ext4 -q -F -L slides -m 0 -E "root_owner=${ids}" "${work}/slides.ext4" "${SLIDES_MB}M"

  p3s=$((p2s + root_mb * 2048))
  total=$(((p3s + SLIDES_MB * 2048) * 512))
  copy_bytes "$base" "${baked}.part" 0 0 $((p2s * 512))
  truncate -s "$total" "${baked}.part"
  copy_bytes "${work}/root-new.ext4" "${baked}.part" 0 $((p2s * 512)) $((root_mb * 1048576))
  copy_bytes "${work}/slides.ext4" "${baked}.part" 0 $((p3s * 512)) $((SLIDES_MB * 1048576))
  disk_id="$(sfdisk --disk-id "$base")"
  printf 'label: dos\nlabel-id: %s\nunit: sectors\n\nstart=%s, size=%s, type=c\nstart=%s, size=%s, type=83\nstart=%s, size=%s, type=83\n' \
    "$disk_id" "$(part_start "$base" 1)" "$(part_size "$base" 1)" "$p2s" $((root_mb * 2048)) "$p3s" $((SLIDES_MB * 2048)) |
    sfdisk -q --no-reread --no-tell-kernel "${baked}.part"

  # Boot partition: the upgraded kernels, initramfs and firmware. No first-boot
  # 'resize': the root is sized above and p3 sits right after it.
  mcopy -s -o -m -i "${baked}.part@@${boot_off}" "${work}/boot/"* ::/
  mtype -i "${baked}.part@@${boot_off}" ::cmdline.txt | tr -d '\r\n' | sed 's/ resize\b//' > "${work}/cmdline.txt"
  echo >> "${work}/cmdline.txt"
  mcopy -o -i "${baked}.part@@${boot_off}" "${work}/cmdline.txt" ::cmdline.txt

  rm -f "${CACHE_DIR}"/baked-*.img
  mv "${baked}.part" "$baked"
  rm -rf "$work"
  trap - EXIT
  log "Bake: done ($(basename "$baked"), root ${root_mb} MB + slides ${SLIDES_MB} MB)"
}

if [[ "$rebake" == yes || ! -f "$baked" ]]; then
  bake
else
  log "Using today's baked OS image: $(basename "$baked") (--rebake to refresh)"
fi

# --- Stage 2: per-card first-boot config --------------------------------------

img="${OUT_DIR}/${DEVICE_HOSTNAME}.img"
log "Writing $img"
cp --sparse=always "$baked" "${img}.part"
mv "${img}.part" "$img"
boot="${img}@@$(($(part_start "$img" 1) * 512))"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# YAML / systemd double-quoted string (control characters are rejected above).
dq() {
  local s="$1"
  s="${s//\\/\\\\}"
  s="${s//\"/\\\"}"
  printf '"%s"' "$s"
}

{
  echo "#cloud-config"
  echo "# Generated by apps/presentation/sd-card/build-image.sh. Replaced with a stub"
  echo "# on the first boot, once the secrets are in root-only files."
  # The name (and Wi-Fi) come from display-settings.txt, on every boot.
  echo "preserve_hostname: true"
  echo "timezone: $(dq "$TIMEZONE")"
  if [[ -n "$KEYBOARD_LAYOUT" ]]; then
    echo "keyboard:"
    echo "  model: pc105"
    echo "  layout: $(dq "$KEYBOARD_LAYOUT")"
  fi
  echo "users:"
  echo "  - name: $(dq "$ADMIN_USER")"
  echo "    gecos: \"Coolest Projects admin\""
  echo "    groups: [adm, sudo, video, users]"
  echo "    shell: /bin/bash"
  echo "    sudo: \"ALL=(ALL) NOPASSWD:ALL\""
  if [[ -n "$ADMIN_PASSWORD" ]]; then
    echo "    lock_passwd: false"
    echo "    passwd: $(dq "$(printf '%s' "$ADMIN_PASSWORD" | openssl passwd -6 -stdin)")"
  else
    echo "    lock_passwd: true"
  fi
  if ((${#ssh_keys[@]})); then
    echo "    ssh_authorized_keys:"
    for key in "${ssh_keys[@]}"; do echo "      - $(dq "$key")"; done
  fi
  echo "ssh_pwauth: $([[ -n "$ADMIN_PASSWORD" ]] && echo true || echo false)"
  echo "write_files:"
  echo "  - path: /etc/presentation-sync.env"
  echo "    owner: root:root"
  echo "    permissions: '0600'"
  echo "    content: |"
  echo "      # Written by the SD card image (build-image.sh). Read by systemd as root"
  echo "      # for presentation-sync.service; see presentation-sync.env.example."
  echo "      PRESENTATION_API_URL=$(dq "$PRESENTATION_API_URL")"
  echo "      PRESENTATION_USER=$(dq "$PRESENTATION_USER")"
  echo "      PRESENTATION_PASSWORD=$(dq "$PRESENTATION_PASSWORD")"
  [[ -z "$PRESENTATION_RESOLUTION" ]] || echo "      PRESENTATION_RESOLUTION=$PRESENTATION_RESOLUTION"
  echo "      POLL_INTERVAL_SECONDS=$POLL_INTERVAL_SECONDS"
  echo "      OUTPUT_DIR=/var/lib/presentation-deck/deck"
  echo "      SLIDE_LIST_FILE=/var/lib/presentation-deck/deck/slide-list.txt"
  echo "      SLIDE_TICK_SECONDS=1"
  [[ -z "$RENDER_EXTRA_ARGS" ]] || echo "      RENDER_EXTRA_ARGS=$(dq "$RENDER_EXTRA_ARGS")"
  echo "bootcmd:"
  echo "  - [sh, -c, 'rfkill unblock wifi || true']"
  echo "runcmd:"
  echo "  - |"
  sed 's/^/    /' <<'EOF'
set -e
# The account and API secrets now live in root-only files
# (/etc/presentation-sync.env, /etc/shadow). Wipe them from the FAT boot
# partition and keep cloud-init from running again. (display-settings.txt
# stays: it is re-read on every boot.)
mount -o remount,rw /boot/firmware
printf '#cloud-config\n# Provisioned %s; settings removed. Reflash to change them.\n' "$(date -Iseconds)" > /boot/firmware/user-data
printf '# Provisioned. Wi-Fi: edit display-settings.txt instead.\n' > /boot/firmware/network-config
touch /etc/cloud/cloud-init.disabled
EOF
  if [[ "$READ_ONLY_ROOT" == yes ]]; then
    sed 's/^/    /' <<'EOF'
# From the next boot on, the root is read-only with a RAM overlay (the same
# switch as raspi-config's "Overlay File System").
grep -q 'overlayroot=tmpfs' /boot/firmware/cmdline.txt || sed -i 's/^/overlayroot=tmpfs /' /boot/firmware/cmdline.txt
EOF
  fi
  sed 's/^/    /' <<'EOF'
sync
mount -o remount,ro /boot/firmware || true
EOF
  echo "power_state:"
  echo "  mode: reboot"
  echo "  message: \"First-boot setup done, rebooting into the kiosk\""
  echo "  delay: now"
  echo "  condition: true"
} > "${work}/user-data"

# Ethernet only: Wi-Fi comes from display-settings.txt (display-settings.sh).
{
  echo "# Generated by apps/presentation/sd-card/build-image.sh."
  echo "network:"
  echo "  version: 2"
  echo "  ethernets:"
  echo "    wired:"
  echo "      match:"
  echo "        name: \"e*\""
  echo "      dhcp4: true"
  echo "      optional: true"
} > "${work}/network-config"

{
  echo "dsmode: local"
  # A fresh id per build, so cloud-init treats every flashed card as new.
  echo "instance_id: ${DEVICE_HOSTNAME}-$(date +%Y%m%d%H%M%S)"
} > "${work}/meta-data"

# Kernel command line: Wi-Fi country at boot, and never blank the console.
cmdline="$(mtype -i "$boot" ::cmdline.txt | tr -d '\r\n')"
for param in ${WIFI_COUNTRY:+cfg80211.ieee80211_regdom=$WIFI_COUNTRY} consoleblank=0; do
  [[ " $cmdline " == *" ${param%%=*}="* ]] || cmdline+=" $param"
done
printf '%s\n' "$cmdline" > "${work}/cmdline.txt"

# display-settings.txt: parsed (never executed) by display-settings.sh on
# every boot. Values are written as-is; quoted only when they'd otherwise be
# trimmed or lose their own quotes (the parser strips one pair of quotes).
setting() {
  local value="$2"
  if [[ "$value" =~ ^[[:space:]]|[[:space:]]$ ]] ||
    [[ ${#value} -ge 2 && "${value:0:1}" == [\"\'] && "${value: -1}" == [\"\'] ]]; then
    value="\"${value}\""
  fi
  printf '%s=%s\n' "$1" "$value"
}
{
  cat <<'EOF'
# Coolest Projects venue display: settings read at EVERY boot.
#
# To change them: shut the Pi down (or pull the power), put the SD card in a
# computer, edit this file with a plain-text editor (Notepad, TextEdit in
# plain-text mode, nano, ...), save, eject the card, put it back and power
# the Pi on. Nothing else on the card needs touching (Windows may offer to
# "format" the card's other partitions: always say no).
#
# One setting per line, NAME=value, no quotes needed. Lines starting with #
# are comments. Keep this file private: it holds the Wi-Fi and API passwords.

# Network name: the display is reachable as <HOSTNAME>.local (ssh, ping).
# Lowercase letters, digits and dashes.
EOF
  setting HOSTNAME "$DEVICE_HOSTNAME"
  cat <<'EOF'

# Wi-Fi. Leave WIFI_SSID empty for Ethernet only (Ethernet always works).
# Empty WIFI_PASSWORD = open network. WIFI_HIDDEN=yes if the network does
# not broadcast its name. WIFI_COUNTRY: two-letter code (BE, NL, FR, ...).
EOF
  setting WIFI_SSID "$WIFI_SSID"
  setting WIFI_PASSWORD "$WIFI_PASSWORD"
  setting WIFI_HIDDEN "$WIFI_HIDDEN"
  setting WIFI_COUNTRY "$WIFI_COUNTRY"
  cat <<'EOF'
# Optional second network (tried after the first one).
EOF
  setting WIFI2_SSID "$WIFI2_SSID"
  setting WIFI2_PASSWORD "$WIFI2_PASSWORD"
  cat <<'EOF'

# Presentation API the slides come from. Empty = the value built into the card.
EOF
  setting PRESENTATION_API_URL "$PRESENTATION_API_URL"
  setting PRESENTATION_USER "$PRESENTATION_USER"
  setting PRESENTATION_PASSWORD "$PRESENTATION_PASSWORD"
} > "${work}/display-settings.txt"

# No secrets: lets anyone holding the card see what it is.
{
  echo "Coolest Projects venue display"
  echo "hostname: $DEVICE_HOSTNAME"
  echo "built: $(date -Iseconds)"
  echo "settings: display-settings.txt (name, Wi-Fi, API login; read at every boot)"
  echo "OS image: $(basename "$baked")"
} > "${work}/coolestprojects.txt"

mcopy -o -i "$boot" "${work}/user-data" "${work}/network-config" "${work}/meta-data" \
  "${work}/cmdline.txt" "${work}/coolestprojects.txt" "${work}/display-settings.txt" ::

if [[ "$compress" == yes ]]; then
  log "Compressing (xz)"
  xz -T0 -f "$img"
  img="${img}.xz"
fi

log "Done: $img"
cat >&2 <<EOF

Flash it to an SD card (8 GB or more), then power the Pi on:
  - Raspberry Pi Imager: Choose OS → Use custom → $(basename "$img"),
    and answer NO to "apply OS customisation" (it would overwrite this config).
  - or: sudo dd if=$(basename "$img") of=/dev/sdX bs=4M conv=fsync status=progress
The first boot applies the settings and reboots by itself (a minute or two);
then the slides appear. Check on it: ssh ${ADMIN_USER}@${DEVICE_HOSTNAME}.local
To change the name, Wi-Fi or API login later: edit display-settings.txt on
the card's boot partition (any computer) and boot the Pi again.
EOF
