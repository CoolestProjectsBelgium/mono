#!/usr/bin/env bash
#
# Runs INSIDE the Raspberry Pi OS root filesystem while build-image.sh builds
# the image (arm64 under proot + qemu-user, with the boot partition's files
# at /boot/firmware). Everything that is the same on every card happens
# here, so a flashed Pi needs no internet and no installs on its first boot:
#
#   - apt full-upgrade (OS, kernel, firmware) and install the kiosk packages
#   - overlayroot, so provisioned cards run with a read-only root (all
#     writes go to RAM; see the first-boot runcmd in build-image.sh)
#   - the 'presentation' user, presentation-sync.service, tty1 autologin
#     into the kiosk X session (kiosk-session.sh)
#   - display-settings.service: name, Wi-Fi and API login from
#     /boot/firmware/display-settings.txt on every boot
#   - mounts: boot partition read-only, the 'slides' partition (p3, created
#     by build-image.sh) at the deck directory
#
# The files it installs are staged at /tmp/coolestprojects by build-image.sh.

set -euo pipefail

STAGE=/tmp/coolestprojects
APP_DIR=/opt/coolestprojects/presentation
DECK_HOME=/var/lib/presentation-deck
DECK_DIR="${DECK_HOME}/deck"
PACKAGES=(
  curl jq chromium fonts-liberation # sync-deck.sh + slide rendering
  xserver-xorg xinit x11-xserver-utils feh # kiosk display (X11 + feh)
  overlayroot # read-only root with a RAM overlay
)
export DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8

log() { printf '[bake] %s\n' "$1"; }

# No services may start inside the build.
printf '#!/bin/sh\nexit 101\n' > /usr/sbin/policy-rc.d
chmod 755 /usr/sbin/policy-rc.d
# The device's initramfs config says MODULES=dep, which inspects the device
# behind / -- here that's the build machine, so mkinitramfs fails (and the
# fsck hook can't tell the root's type). Build like Raspberry Pi's own image
# builder does: MODULES=most (the official image's initramfs has the same
# module set) and an explicit root fs type, so e2fsck is included. Removed
# again at the end, leaving the device's own config as shipped.
BAKE_INITRAMFS_CONF=/etc/initramfs-tools/conf.d/zz-sd-card-bake.conf
printf 'MODULES=most\nFSTYPE=ext4\n' > "$BAKE_INITRAMFS_CONF"
trap 'rm -f /usr/sbin/policy-rc.d "$BAKE_INITRAMFS_CONF"' EXIT

log "apt full-upgrade"
apt-get update
apt-get -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold full-upgrade
log "Installing: ${PACKAGES[*]}"
apt-get -y --no-install-recommends install "${PACKAGES[@]}"
apt-get -y autoremove --purge

# Keep only the newest kernel of each flavour (v8: Pi 3/4/Zero 2 W, 2712:
# Pi 5); apt keeps the previous one around, which a read-only kiosk never
# boots.
for flavour in v8 2712; do
  newest="$(find /boot -maxdepth 1 -name "vmlinuz-*-rpi-${flavour}" | sort -V | tail -n 1)"
  newest="${newest#/boot/vmlinuz-}"
  [[ -n "$newest" ]] || continue
  old_packages="$(dpkg-query -W -f '${Package}\n' "linux-image-*-rpi-${flavour}" "linux-headers-*-rpi-${flavour}" 2>/dev/null |
    grep -E -e "-[0-9][^ ]*-rpi-${flavour}$" | grep -v -F -e "$newest" || true)"
  if [[ -n "$old_packages" ]]; then
    log "Removing old kernel packages: $(echo "$old_packages" | xargs)"
    # shellcheck disable=SC2086
    apt-get -y purge $old_packages
  fi
done
apt-get -y autoremove --purge # e.g. the old kernel's shared headers package

# Installing overlayroot added an initramfs hook: (re)build every kernel's
# initramfs (-c for kernels that don't have one yet), then let
# raspi-firmware's hooks copy the newest kernel, initramfs and device trees
# of each flavour to the boot partition.
log "Building initramfs and refreshing /boot/firmware"
for vmlinuz in /boot/vmlinuz-*; do
  version="${vmlinuz#/boot/vmlinuz-}"
  if [[ -e "/boot/initrd.img-${version}" ]]; then
    update-initramfs -u -k "$version"
  else
    update-initramfs -c -k "$version"
  fi
  DEB_MAINT_PARAMS=configure /etc/kernel/postinst.d/z50-raspi-firmware "$version" "$vmlinuz"
  DEB_MAINT_PARAMS=configure /etc/initramfs/post-update.d/z50-raspi-firmware "$version" "/boot/initrd.img-${version}"
done
# The boot partition must now carry exactly these files: a stale initramfs
# would boot without the overlayroot hook (and with mismatched modules).
for pair in v8:8 2712:_2712; do
  flavour="${pair%%:*}" suffix="${pair#*:}"
  version="$(find /boot -maxdepth 1 -name "vmlinuz-*-rpi-${flavour}" | sort -V | tail -n 1)"
  version="${version#/boot/vmlinuz-}"
  cmp -s "/boot/vmlinuz-${version}" "/boot/firmware/kernel${suffix}.img" ||
    { log "ERROR: /boot/firmware/kernel${suffix}.img is not ${version}"; exit 1; }
  cmp -s "/boot/initrd.img-${version}" "/boot/firmware/initramfs${suffix}" ||
    { log "ERROR: /boot/firmware/initramfs${suffix} is not the ${version} initramfs"; exit 1; }
  # Without these the Pi boots but never goes read-only (overlay, script) or
  # can't check its root (e2fsck + the libraries copy_exec found via ldd) --
  # silently. (mkinitramfs's `ldconfig -r` can't chroot under proot, so the
  # initramfs has no ld.so.cache; the loader's built-in multiarch search
  # path finds the libraries without it.)
  contents="$(lsinitramfs "/boot/firmware/initramfs${suffix}")"
  for needed in '/overlay\.ko' 'init-bottom/overlayroot$' '/e2fsck$' '/libext2fs\.so\.2$' '/libc\.so\.6$'; do
    grep -q -E "$needed" <<<"$contents" ||
      { log "ERROR: initramfs${suffix} lacks ${needed} (initramfs build broken under proot?)"; exit 1; }
  done
  log "Boot partition: ${version} kernel + initramfs"
done

log "Installing the presentation scripts to ${APP_DIR}"
install -d -m 755 "$APP_DIR"
install -m 755 "$STAGE"/*.sh "$APP_DIR/"
install -m 644 "$STAGE"/presentation-sync.service "$STAGE"/display-settings.service "$STAGE"/BUILD-INFO "$APP_DIR/"
rm -f "${APP_DIR}/bake.sh"

log "Creating the 'presentation' user"
if ! id presentation >/dev/null 2>&1; then
  useradd --system --home-dir "$DECK_HOME" --create-home --shell /bin/bash presentation
fi
for group in video render input; do
  if getent group "$group" >/dev/null; then usermod -aG "$group" presentation; fi
done
install -d -o presentation -g presentation -m 755 "$DECK_HOME" "$DECK_DIR"

log "Enabling presentation-sync.service and SSH"
install -m 644 "${APP_DIR}/presentation-sync.service" /etc/systemd/system/
install -d /etc/systemd/system/presentation-sync.service.d
cat > /etc/systemd/system/presentation-sync.service.d/sd-card-image.conf <<'EOF'
# SD card image: the env file comes from cloud-init on the first boot, and
# the deck lives on its own partition (the root is read-only). Wants, not
# Requires: if that partition is unusable, the deck goes to RAM instead.
[Unit]
After=cloud-config.service display-settings.service var-lib-presentation\x2ddeck-deck.mount
Wants=var-lib-presentation\x2ddeck-deck.mount

# API URL/login from display-settings.txt on the boot partition, if set
# there (written every boot by display-settings.service); later file wins.
[Service]
EnvironmentFile=-/run/display-settings/presentation-sync.env
EOF
# Name, Wi-Fi and API login from /boot/firmware/display-settings.txt, every boot.
install -m 644 "$STAGE"/display-settings.service /etc/systemd/system/
systemctl enable display-settings.service presentation-sync.service ssh.service
# Raspberry Pi's interactive first-boot user wizard: cloud-init creates the
# users here (its Raspberry Pi OS support masks this too; belt and braces).
systemctl mask userconfig.service
# Nothing to update on a read-only root; skip the daily apt/man-db jobs.
systemctl disable apt-daily.timer apt-daily-upgrade.timer man-db.timer

log "Switching Wi-Fi on"
# Raspberry Pi OS ships Wi-Fi switched off until raspi-config sets a country:
# NetworkManager starts with WirelessEnabled=false and soft-blocks the radio.
# The card sets the country itself (cmdline.txt, display-settings.txt), so
# switch it on here, in the image. On the read-only root `nmcli radio wifi
# on` over SSH would only last until the next reboot. (display-settings.sh
# re-checks this on every boot.)
NM_STATE=/var/lib/NetworkManager/NetworkManager.state
if [[ ! -f "$NM_STATE" ]]; then
  install -d /var/lib/NetworkManager
  printf '[main]\nWirelessEnabled=true\n' >"$NM_STATE"
elif grep -q '^WirelessEnabled=' "$NM_STATE"; then
  sed -i 's/^WirelessEnabled=.*/WirelessEnabled=true/' "$NM_STATE"
else
  sed -i 's/^\[main\]$/[main]\nWirelessEnabled=true/' "$NM_STATE"
fi
for saved in /var/lib/systemd/rfkill/*:wlan; do
  if [[ -e "$saved" ]]; then echo 0 >"$saved"; fi
done
grep -q -x 'WirelessEnabled=true' "$NM_STATE" || { log "ERROR: could not switch Wi-Fi on in ${NM_STATE}"; exit 1; }

log "Configuring the kiosk session on tty1"
# Its own file name on purpose: Raspberry Pi's tools own autologin.conf.
# Their cloud-init user setup (userconf -> cancel-rename) runs raspi-config's
# "console, no autologin", which deletes exactly that file on the first boot.
# This one survives that, and sorts after it, so it wins either way.
install -d /etc/systemd/system/getty@tty1.service.d
cat > /etc/systemd/system/getty@tty1.service.d/kiosk-autologin.conf <<'EOF'
# Venue display: log the kiosk user straight in; its ~/.bash_profile starts X.
[Service]
ExecStart=
ExecStart=-/sbin/agetty --autologin presentation --noclear %I $TERM
EOF
cat > "${DECK_HOME}/.bash_profile" <<EOF
# Start the kiosk on the physical console only (not over ssh/su). When X
# exits, the shell exits too and getty logs back in, restarting the kiosk.
if [[ -z "\${DISPLAY:-}" && "\$(tty)" == /dev/tty1 ]]; then
  exec startx ${APP_DIR}/kiosk-session.sh -- -nocursor >"\$HOME/xsession.log" 2>&1
fi
EOF
chown presentation:presentation "${DECK_HOME}/.bash_profile"

log "Mounts and logging for a read-only root"
# Boot partition read-only (remounted rw only by the first boot and by
# raspi-config when toggling the overlay), and readable by root only: it
# holds display-settings.txt with the Wi-Fi and API passwords.
sed -i -E 's|^(\S+\s+/boot/firmware\s+vfat\s+)defaults(\s)|\1defaults,ro,fmask=0077,dmask=0077\2|' /etc/fstab
# The slides partition (p3) at the deck directory, writable even under the
# read-only root: a systemd mount unit, NOT an fstab line -- overlayroot
# rewrites every fstab entry to read-only + RAM overlay (its default
# recurse=1; the option can only go on the kernel command line, where
# raspi-config's overlay toggle wouldn't cope with it). Checked and repaired
# by fsck first; wanted, not required, so a broken one can't block boot.
cat > '/etc/systemd/system/var-lib-presentation\x2ddeck-deck.mount' <<EOF
[Unit]
Description=Slide deck partition (writable under the read-only root)
Requires=systemd-fsck@dev-disk-by\\x2dlabel-slides.service
After=systemd-fsck@dev-disk-by\\x2dlabel-slides.service

[Mount]
What=/dev/disk/by-label/slides
Where=${DECK_DIR}
Type=ext4
Options=noatime

[Install]
WantedBy=local-fs.target
EOF
systemctl enable 'var-lib-presentation\x2ddeck-deck.mount'
# The journal stays in RAM (it would anyway under the overlay); cap it.
install -d /etc/systemd/journald.conf.d
printf '[Journal]\nStorage=volatile\nRuntimeMaxUse=32M\n' > /etc/systemd/journald.conf.d/sd-card-image.conf

log "Cleaning up"
apt-get clean
rm -rf /var/lib/apt/lists/* /var/cache/apt/*.bin /var/tmp/* /root/.cache
log "Done"
