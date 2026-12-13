# Presentation app

## Purpose

`apps/presentation` is not a web app — it's a shell-script fleet deployed directly on the Raspberry Pi devices driving Coolest Projects venue displays. The slide content lives in `apps/api`'s `presentation` module: it builds a slide deck (event info, per-project slides with room location, a project overview, a floor-map slide, admin-authored custom slides) as self-contained HTML documents and exposes it over a small delta-sync HTTP API built for unreliable venue connections. This workspace is the client side of that API — `sync-deck.sh` pulls the deck onto a Pi's local disk **and renders each slide to a PNG there with headless Chromium** (the API no longer runs a browser — see [api.md](api.md#rendering-without-a-server-side-browser)), and `slideshow.sh`/`feh-slideshow.sh`/`imv-slideshow.sh` display the PNGs full-screen. See [docs/apps/api.md](api.md#presentation-slide-deck) for the full server-side design.

## Stack

- Bash (`curl` + `jq`) plus headless Chromium for rendering; no Node/npm runtime involved on the Pi itself — see **Deck sync script** below
- Raspberry Pi 2 or newer (Chromium needs ARMv7; the original Pi Zero/Pi 1 can't run it)
- `apps/presentation/package.json` exists only so this directory is an npm workspace (`npm install`); it has no build or dev-server script

## Entrypoints

| Path / command | Role |
|----------------|------|
| `apps/presentation/sync-deck.sh` | Runs **on the Pi**, not in the Dev Container — polls the API and syncs the deck to local disk |
| `apps/presentation/slideshow.sh` | Auto-detects Wayland vs X11 and dispatches to the matching display client below — point every device's `ON_DECK_CHANGED_CMD` at this one |
| `apps/presentation/feh-slideshow.sh` / `apps/presentation/imv-slideshow.sh` | Display clients for X11 (feh) / native Wayland (imv) — see **Display client** below |
| `apps/presentation/systemd/presentation-sync.service` | Boot-enabled systemd unit running `sync-deck.sh` on the Pi |
| `apps/presentation/sd-card/build-image.sh` | Builds a flashable SD card image (upgraded read-only OS + kiosk, per-device settings) — see **SD card image** below |

Not proxied by the Dev Container and has no local URL — there is nothing here to browse to.

## Talks to

- `apps/api` — `PresentationController`/`PresentationService` (`GET /presentation`, `GET /presentation/resolutions`, `GET /presentation/:key/html`, `HEAD /presentation/:key`, `POST /presentation/heartbeat`), guarded by HTTP Basic auth (`presentation`-type `Account`) — see [api.md](api.md#presentation-slide-deck)
- Does not import `packages/database` directly

## Deck sync script

`sync-deck.sh` is a dependency-light bash script (`curl` + `jq` + `chromium`) meant to run directly on a Raspberry Pi, not in this monorepo's dev container. It polls `GET /presentation`'s per-slide + rollup hashes to decide what changed, downloads only the slides whose hash differs (delta mode) as HTML (`GET /presentation/:key/html`), **renders each one to a PNG on the device** (`chromium --headless --screenshot` at `PRESENTATION_RESOLUTION`), atomically replaces each image on disk, prunes files for slides no longer in the deck, and writes a `manifest.json` a display client can read for order/timing. After every pass it also writes `status.json` (API URL, user, resolution, whether the deck call and the heartbeat worked, and the HTTP status or curl error when not; never the password), which the kiosk's waiting screen shows.

**Local rendering.** Install with `sudo apt install curl jq chromium fonts-liberation` (`chromium-browser` on Bullseye or older; the script finds either, or set `RENDER_CMD`). Slides render one at a time, only when they changed; speed doesn't matter (a Pi 2 may take several seconds per slide), so the only guard is a generous per-slide `timeout` (`RENDER_TIMEOUT_SECONDS`, default 300) that kills a hung browser so it can't block the loop. Each render uses a throwaway Chromium profile under `OUTPUT_DIR/.tmp`, so it never clashes with a browser already running on the device. A slide whose download **or** render fails keeps its previous PNG on screen, its manifest hash stays stale, and the pass reports failure (normal backoff + retry) — the screen never shows a half-written or missing slide. `RENDER_EXTRA_ARGS` passes extra Chromium flags (e.g. `--no-sandbox` when running as root, or if Chromium's sandbox can't start under the systemd unit). **Fonts**: slides default to Arial, which Raspberry Pi OS doesn't ship — `fonts-liberation` is metric-compatible. A template that names another typeface renders with whatever the device has installed, so install that font's package on every Pi (presentation assets accept images only, so fonts can't be embedded that way); a web font `@import`ed over `https:` also works, but only if the Pi is online at render time.

**Upgrading a device from the old script** (which downloaded server-rendered PNGs from `GET /presentation/:key`, now removed): install Chromium as above and replace `sync-deck.sh`. Slide hashes are unchanged, so existing PNGs are kept and only slides edited since are re-rendered locally. Until a device is updated, its old script gets a `404` for changed slides and keeps showing what it already has. Every HTTP call retries with backoff (`curl --retry`), and a fully failed pass just waits for the next poll instead of crashing — see the script's own header comment for env vars and usage (`--once` for cron, or its built-in loop otherwise).

Each pass also posts a best-effort heartbeat (`POST /presentation/heartbeat`) before syncing — a failure there is logged but never fails the pass or triggers the outer backoff, since the deck sync itself is what matters. This is how staff know which venue devices are actually online: see [api.md](api.md#presentation-slide-deck) for what the API does with it (upserts a `PresentationCheckin` row by account + IP + device name, visible read-only in AdminJS under **Presentation → Presentation check-ins**). The heartbeat sends the Pi's hostname as `deviceName` (override with `DEVICE_NAME`), so Pis behind one venue NAT each get their own row.

`systemd/presentation-sync.service` + `presentation-sync.env.example` run it as a boot-enabled service (`systemctl enable`) so it survives a power outage without anyone touching the device — install steps are in the unit file's header comment.

**Render resolution is per-device config, picked from a fixed API list.** Set `PRESENTATION_RESOLUTION=WIDTHxHEIGHT` (e.g. `1280x720`) in a Pi's env file to match its physical screen — omit it to get the server's default (`1920x1080`). The value must be one of the API's allowed resolutions (`GET /presentation/resolutions`, see [api.md](api.md#presentation-slide-deck)); the script only checks the *shape* (`WIDTHxHEIGHT`) at startup, not that it's actually allowed — it deliberately never makes a network call just to validate this, so it still starts looping even if the API happens to be unreachable at boot. An unsupported value gets rejected by the server (`400`) on every request instead, which shows up as a repeating "Could not reach" log line until the env var is fixed.

### Display client: feh or imv

`sync-deck.sh` has first-class support for driving [feh](https://feh.finalrewind.org/) (X11) or [imv](https://sr.ht/~exec64/imv/) (native Wayland) as the display client — this is the actual display solution, not a placeholder for a future purpose-built app. Neither is wrapped in custom rendering code: a plain directory + default sort can't reproduce the deck (slide keys like `slide-11`, `slide-3`, … don't sort into the real `order`, and both tools only have one global slideshow delay, not a per-slide one), so `sync-deck.sh` does the ordering/timing work itself and hands each tool a filelist it already knows how to play.

The venue fleet is mixed-generation Pis — newer ones (4/5) default to Wayland (labwc) on Bookworm, older ones (Zero/1/2/3, or anything still on Bullseye/Buster) only have X11. `slideshow.sh` auto-detects which session is actually running on a given device (`WAYLAND_DISPLAY` vs `DISPLAY`, preferring native Wayland when both are present) and dispatches to `imv-slideshow.sh` or `feh-slideshow.sh` accordingly — **this is the one script to point every device's `ON_DECK_CHANGED_CMD` at**, so the fleet doesn't need per-device configuration just because some Pis are older than others. `SLIDESHOW_CLIENT=imv`/`feh` overrides the detection if a specific device needs pinning. Use `feh-slideshow.sh`/`imv-slideshow.sh` directly only when deliberately forcing one client (e.g. local testing).

- `SLIDE_LIST_FILE` (optional env var) — after any pass that changes the deck (including a pure reorder with zero downloads), `sync-deck.sh` writes an ordered filelist here (one path per line, repeated each slide's path `round(time / SLIDE_TICK_SECONDS)` times so a fixed `SLIDE_TICK_SECONDS` delay approximates that slide's own `time` — the repeated file redisplaying back-to-back is effectively invisible). Format matches feh(1)'s `-f`/`--filelist`; `imv-slideshow.sh` reads the same file itself, since imv has no equivalent flag.
- `ON_DECK_CHANGED_CMD` (optional env var) — a generic post-change hook, run once per pass that actually changed something (not on the unchanged fast path). Point it at `feh-slideshow.sh` or `imv-slideshow.sh` to have the display client restart automatically, since neither notices a changed filelist on its own.
- `feh-slideshow.sh` kills any previously-launched feh and relaunches it fullscreen (`--filelist`) against `SLIDE_LIST_FILE`; `imv-slideshow.sh` does the same for `imv-wayland` — since imv has no `--filelist` flag (only positional path args), it reads `SLIDE_LIST_FILE` itself and expands it onto imv's argv. Any of the three (`slideshow.sh` included) can also be run once directly at session start (`.xinitrc` for feh, labwc autostart for imv/`slideshow.sh`) to get the first instance up before any deck change fires — `slideshow.sh` there too, for the same mixed-fleet reason: one autostart entry works regardless of which session that particular device ends up in.
- feh is X11-only; Raspberry Pi OS Bookworm's default desktop is Wayland (labwc), so using it means switching the Pi to the X11 session (or running feh under XWayland). `imv-slideshow.sh` avoids that by calling `imv-wayland` directly — Debian's imv package ships separate `imv-wayland`/`imv-x11` binaries and deliberately omits upstream's auto-detecting `imv` wrapper (name clash with `renameutils`), so the binary must be named explicitly to actually get native Wayland.
- Gotcha worth knowing before wiring either into `presentation-sync.service` as templated: that unit runs as a headless, dedicated `presentation` system user with no `DISPLAY`/`Xauthority` (feh) or `WAYLAND_DISPLAY`/`XDG_RUNTIME_DIR` (imv), so `ON_DECK_CHANGED_CMD` can't reach either session as-is — see the commented-out section in `presentation-sync.env.example` for the two ways around it (written with feh's env vars; the same shape applies to imv's).
- Not handled by either script: disabling screen blanking (feh: `xset`, X11-only; imv: no portable client-side equivalent — configure the compositor, e.g. labwc's `rc.xml`, directly) or hiding the idle pointer (feh: `--hide-pointer`; most Wayland compositors, including labwc, already do this on their own).

### Emulated Pi in the Dev Container

The `pi` service in [`.devcontainer/docker-compose.yml`](../../.devcontainer/docker-compose.yml) runs this script the way a Pi 2 does, to try deck or script changes without hardware:

- **Hardware:** a `linux/arm/v7` (32-bit ARMv7) Debian Bookworm image (the base of Raspberry Pi OS Bookworm) with 1 GB RAM and 4 CPUs. It has the same packages as a real install (`curl jq chromium fonts-liberation`), and the service runs as an unprivileged `presentation` user.
- **Script:** `apps/presentation` is mounted read-only at `/opt/coolestprojects/presentation`, so a `sync-deck.sh` edit applies after `docker restart <project>-pi`.
- **API:** HTTPS through the TLS proxy at `https://api.coolestprojects.localhost:8443/presentation` with the dev CA, logged in as the seeded `presentation` / `presentation` account. Start the API in the Dev Container first.
- **Screen:** http://localhost:3008 plays `slide-list.txt` one line per second, like `feh-slideshow.sh` (feh itself needs a display, so a small web page stands in for it).

It is behind the compose profile `pi`, so the Dev Container doesn't start it. Run these on the host, from the repo root:

```bash
docker compose -f .devcontainer/docker-compose.yml --profile pi up -d --build pi
docker logs -f coolestproject-dev-pi        # sync log
```

`up pi` starts only this container (it has no `depends_on`). It reaches the API through the host rather than the compose network, so the compose project name doesn't matter.

**ARM emulation on the host.** Docker Desktop (macOS, Windows) runs `linux/arm/v7` images out of the box. On a Linux host, install the QEMU handlers once: `docker run --privileged --rm tonistiigi/binfmt --install arm`. Emulated Chromium is slow: expect minutes per slide, and the first image build (installing Chromium under emulation) takes a while too. Set `PI_PLATFORM=linux/amd64` for a fast native run of the same setup.

Overrides (environment variables when running `docker compose`): `PI_RESOLUTION` (default `1920x1080`), `PI_POLL_INTERVAL_SECONDS` (`30`), `PI_RENDER_TIMEOUT_SECONDS` (`900`), `PI_API_URL`, `PI_CURL_CONNECT_TO`, `PI_PLATFORM`.

**Why `PI_CURL_CONNECT_TO`:** curl resolves every `*.localhost` name to loopback itself and ignores `/etc/hosts` for them, so the container writes a `~/.curlrc` with `connect-to = api.coolestprojects.localhost:8443:host.docker.internal:8443`. The URL, `Host` header and TLS name stay `api.coolestprojects.localhost`; only the TCP connection goes to the host's 8443 publish of the proxy. Chromium runs with `--no-sandbox --disable-dev-shm-usage` (no user namespaces in Docker; the same `--no-sandbox` fallback a real Pi may need).

## SD card image

`apps/presentation/sd-card/build-image.sh` builds a ready-to-flash image for one venue display. Flash it and power the Pi on: it applies its settings, switches to a read-only system and boots into the slide deck, with no keyboard, screen setup or installs on the device.

- **Hardware:** Raspberry Pi 3, 4, 5 or Zero 2 W. The image uses Raspberry Pi OS Lite **64-bit** (arm64), which doesn't boot on a Pi 2 or older.
- **Settings:** copy `sd-card/settings.env.example` to `settings.env` (git-ignored) and fill in the Wi-Fi, admin/SSH account and API credentials. Each setting is explained in the file. The name, Wi-Fi and API login can be changed later on the card itself, without a rebuild (see [Changing settings on the day](#changing-settings-on-the-day)).
- **Build** (Linux as root, e.g. the Dev Container; needs `mtools xz-utils python3 proot qemu-user e2fsprogs fdisk`, which the Dev Container image includes):

  ```bash
  cd apps/presentation/sd-card
  ./build-image.sh settings.env                               # → out/<DEVICE_HOSTNAME>.img
  ./build-image.sh --hostname cp-display-02 --xz settings.env # one settings file, many cards
  ```

- **Flash** with Raspberry Pi Imager (*Use custom*), and answer **No** to OS customisation: Imager's own settings would overwrite this config. `dd` or balenaEtcher also work.

**How the build works.** It has two stages:

1. **Bake: the OS, the same on every card, cached per day in `sd-card/cache/`.** The script downloads the newest Raspberry Pi OS Lite 64-bit (or the pinned `BASE_IMAGE_URL`) and checks its SHA-256. It unpacks the root filesystem with `debugfs` and runs `sd-card/device/bake.sh` inside it as arm64, through `proot` and `qemu-aarch64`. That needs no loop devices, mounts or privileged container, only root for file ownership. Debian's proot (5.1) can't translate paths in newer system calls, mainly `faccessat2`, which is behind `test -x` and `ldd`. Programs using them see existing files as missing, which silently broke the initramfs build. So proot runs under `sd-card/proot-compat.py`, a small seccomp filter that makes those calls return ENOSYS, and qemu-user and glibc then fall back to the older calls. It leaves `statx` alone, because systemd's tools abort on its fallback. `bake.sh` then:
   - runs `apt full-upgrade` (OS, kernel, firmware) and installs Chromium, `fonts-liberation`, a minimal X server, `feh` and `overlayroot`
   - creates the `presentation` user and enables `presentation-sync.service` (the unit from `systemd/`, plus a small drop-in) and `display-settings.service`
   - sets up tty1 autologin into the kiosk in its own drop-in, `getty@tty1.service.d/kiosk-autologin.conf`. Raspberry Pi's cloud-init user setup (`userconf` → `cancel-rename`) runs raspi-config's "console, login required" on the first boot, which deletes exactly `autologin.conf`; this file survives that and sorts after it. It also masks the interactive first-boot user wizard (`userconfig.service`)
   - switches Wi-Fi on. Raspberry Pi OS ships it switched off until raspi-config sets a country (`WirelessEnabled=false` in `/var/lib/NetworkManager/NetworkManager.state`, so NetworkManager soft-blocks the radio), and on the read-only root `nmcli radio wifi on` would only last until the next reboot. `display-settings.sh` re-checks it on every boot, before NetworkManager starts (NetworkManager saves its own switch when it stops, so it must be right before it starts)
   - mounts the boot partition read-only and root-only (`fmask=0077`: it holds the Wi-Fi and API passwords), and keeps the journal in RAM

   The upgraded kernels and initramfs are copied back to the boot partition. The bake stops unless each initramfs matches its kernel and contains `overlay.ko`, the overlayroot script and `e2fsck`: without them a Pi would boot but silently never go read-only. The script then rebuilds the root filesystem to fit and adds a 256 MB ext4 partition labelled **`slides`** after it. The first bake takes 15–30 minutes. Later cards that day reuse it; `--rebake` forces a fresh upgrade. The cache key covers the base image and every baked script.
2. **Per card (seconds):** on the FAT boot partition, generated from the settings file: `display-settings.txt` (name, Wi-Fi, API login) and cloud-init `user-data`, `network-config` (Ethernet only) and `meta-data`.

**First boot (a minute or two).** cloud-init sets the timezone and keyboard, creates the admin user (passwordless sudo, SSH password and/or keys) and writes `/etc/presentation-sync.env` (root-only, the built-in API settings). It leaves the hostname alone (`preserve_hostname`) and only configures Ethernet; the name and Wi-Fi come from `display-settings.txt`, as on every boot. It then replaces `user-data` and `network-config` on the boot partition with stubs and disables cloud-init. With `READ_ONLY_ROOT=yes` (the default) it adds `overlayroot=tmpfs` to `cmdline.txt` (the same switch as raspi-config's *Overlay File System*), then reboots.

**Every boot after that.**

- **Settings:** `display-settings.service` applies `display-settings.txt`, before the network starts (next section).
- **Read-only system:** the root filesystem is read-only, and all writes go to a RAM overlay that is gone after a reboot, so a power cut can't corrupt the card.
- **Slides:** the only thing written to the card is the deck, on the `slides` partition mounted at `/var/lib/presentation-deck/deck`. It is mounted by a systemd mount unit (`var-lib-presentation\x2ddeck-deck.mount`), not `fstab`, because overlayroot turns every `fstab` entry into a read-only RAM overlay. It is checked and repaired by `fsck` first and is only *wanted*, so a damaged one can't block booting; the deck then lands in RAM. Slides survive a reboot, so the last deck is back on screen even when the venue network is down at power-on.
- **Display:** `presentation-sync.service` syncs and renders the deck. tty1 auto-logs in the `presentation` user, whose `~/.bash_profile` runs `startx` with `sd-card/device/kiosk-session.sh`. That session (re)starts feh through `feh-slideshow.sh` whenever `slide-list.txt` changes or feh dies, so the sync service never needs the display, keeps its hardened unit, and doesn't use `ON_DECK_CHANGED_CMD`. Until a deck exists, the screen shows the hostname and IP addresses plus the sync service's last `status.json`: API endpoint, user, resolution, and whether loading the deck and the check-in worked (e.g. `HTTP 401: user or password rejected`, `Could not resolve host`). It is re-rendered only when that status changes. `feh-slideshow.sh` hands feh a private copy of the list (`FEH_LIST_FILE`), because feh writes its `--filelist` back when it exits; given `slide-list.txt` itself, that overwrote a new deck with the old list and changed the file on every exit, so the kiosk restarted feh in an endless loop (a black screen). `sync-deck.sh` also rewrites a `slide-list.txt` that no longer matches the deck, even when the deck is unchanged. If X crashes, getty logs the user back in and the kiosk restarts.

**Checking a device over SSH:** `ssh <ADMIN_USER>@<hostname>.local` (or the IP shown on the waiting screen), then:

| What | Command |
|------|---------|
| Deck sync / renders | `journalctl -fu presentation-sync` |
| Name, Wi-Fi, API settings applied | `journalctl -u display-settings` |
| Kiosk / X session | `cat /var/lib/presentation-deck/xsession.log` |
| What was flashed | `cat /opt/coolestprojects/presentation/BUILD-INFO`, or `coolestprojects.txt` on the boot partition |
| First boot (cloud-init) | `sudo cat /var/log/cloud-init-output.log` (gone after the reboot into read-only mode) |
| Is the root read-only? | `findmnt /` (`overlayroot` when it is) |
| Restart the display | `sudo systemctl restart getty@tty1` |

Changes over SSH (passwords, updated scripts in `/opt/coolestprojects/presentation/`) only last until the next reboot while the root is read-only. To make one permanent, run `sudo raspi-config nonint disable_overlayfs && sudo reboot`, make the change, then `sudo raspi-config nonint enable_overlayfs && sudo reboot`. Reflashing a fresh image is usually simpler.

### Diagnosing a display during the event

**1. Read the screen first.**

| Screen | Meaning | Next step |
|--------|---------|-----------|
| Teal *Waiting for slides…* | No deck on the card yet. The table under the IP address is the sync service's last report (see step 3) | Fix what the yellow rows say |
| Teal screen, *no report yet* | `presentation-sync` hasn't finished a pass | `journalctl -fu presentation-sync` |
| Slides, but old ones | The last synced deck is shown while the API can't be reached; it updates on its own once it can | Step 3 |
| Black screen | X runs but feh shows nothing, or keeps restarting | Step 4 |
| Text console / login prompt | The kiosk session didn't start | `sudo systemctl restart getty@tty1`, then the X session log in the table above |

**2. Find and log in to the Pi.** You need a laptop on the same network as the display (the venue Wi-Fi, or the hotspot it uses).

- The waiting screen shows `<hostname> · <IP>`.
- Otherwise use `<HOSTNAME>.local` (from `display-settings.txt`; the image's default is `display`): `ping display.local`.
- If mDNS doesn't work on that network, look for the hostname in the router's or hotspot's list of connected devices, or look for a Raspberry Pi MAC prefix (`2c:cf:67`, `d8:3a:dd`, `dc:a6:32`, `e4:5f:01`, `b8:27:eb`) in `ip neigh`. A hotspot running on another Pi carries the same prefix, so check what answers: `ssh -v` shows `Debian` on a display and something else on most other devices.
- With a keyboard on the Pi, `Ctrl+Alt+F2` gives a login prompt: log in as the admin user and run `hostname -I`. `Ctrl+Alt+F1` goes back to the slides.

Then `ssh <ADMIN_USER>@<ip or hostname.local>`, using a key from `SSH_AUTHORIZED_KEYS` or `ADMIN_PASSWORD`.

**3. Check the sync status.** `sync-deck.sh` writes the outcome of every pass to `status.json`, the same report the waiting screen shows:

```bash
jq . /var/lib/presentation-deck/deck/status.json
```

`apiUrl` and `user` are what the device actually uses (after `display-settings.txt`), `deck` is the result of loading the deck, `heartbeat` is the check-in, and `checkedAt` is the last pass (every `POLL_INTERVAL_SECONDS`, longer while it backs off after failures).

| Message | Likely cause |
|---------|--------------|
| `HTTP 401: user or password rejected` | Wrong `PRESENTATION_USER` / `PRESENTATION_PASSWORD`, or no `presentation` account on that API |
| `HTTP 404: wrong API URL?` | `PRESENTATION_API_URL` doesn't end in `/presentation`, or points at the wrong host |
| `HTTP 403: forbidden` on the check-in only | That API predates the CSRF exemption for `POST /presentation/heartbeat`: deploy a newer API. Slides still sync |
| `Could not resolve host`, `Failed to connect`, timeouts | No network or no DNS: `nmcli -t -f DEVICE,STATE dev`, `nmcli radio wifi`, and the Wi-Fi rows of `display-settings.txt` |
| SSL certificate errors | The Pi's clock is wrong (`date`) or the API's certificate isn't trusted |
| `N slide(s) failed to download or render` | `journalctl -u presentation-sync -n 50` shows which slide and why |

**Check-ins in the admin.** A working heartbeat updates the device's row under **Presentation → Presentation check-ins** in the admin of the API it talks to (`apiUrl`). A display pointed at the test API never shows up in your local Dev Container's admin, and the other way round.

**4. Black screen or wrong slides.** Compare what is synced with what feh is given:

```bash
cd /var/lib/presentation-deck/deck
jq -r '.slides[].key' manifest.json          # the synced deck
uniq -c slide-list.txt                       # what the kiosk plays
ls -l *.png                                  # rendered slides
ps -o etime=,args= -C feh                    # feh's age: should keep growing
grep -c 'Showing deck' ../xsession.log       # feh (re)starts since boot
```

Every file in `slide-list.txt` should exist and belong to a slide in the manifest. If feh is never more than a few seconds old and the restart count keeps rising, the kiosk is in a restart loop. That happens with a `feh-slideshow.sh` older than the private-filelist fix in this repo: update the scripts (below) or reflash.

**5. Quick fixes.** They last until the next reboot, see above.

| Fix | Command |
|-----|---------|
| Sync now (and repair `slide-list.txt`) | `sudo systemctl restart presentation-sync` |
| Restart the display | `sudo systemctl restart getty@tty1` |
| Re-render every slide | `sudo rm /var/lib/presentation-deck/deck/manifest.json && sudo systemctl restart presentation-sync` (slow on older Pis) |
| Use newer scripts from the repo | From `apps/presentation/`: `scp sync-deck.sh feh-slideshow.sh sd-card/device/kiosk-session.sh <ADMIN_USER>@<pi>:/tmp/`, then on the Pi `sudo install -m 755 /tmp/sync-deck.sh /tmp/feh-slideshow.sh /tmp/kiosk-session.sh /opt/coolestprojects/presentation/` and restart the sync (and the display, for `kiosk-session.sh`) |

### Changing settings on the day

The card's FAT boot partition (the part a laptop shows, labelled `bootfs`) holds **`display-settings.txt`**, which the Pi reads at **every** boot. To move a display to another network, rename it or point it at another API: shut it down, edit that file on any computer with a plain-text editor, put the card back and power on. Windows may offer to format the card's other partitions: always say no.

| Setting | Meaning |
|---------|---------|
| `HOSTNAME` | Network name, reachable as `<HOSTNAME>.local`. Lowercase letters, digits, dashes. |
| `WIFI_SSID`, `WIFI_PASSWORD` | Wi-Fi; empty SSID = Ethernet only, empty password = open network |
| `WIFI_HIDDEN`, `WIFI_COUNTRY` | `yes` for a hidden network; two-letter country code |
| `WIFI2_SSID`, `WIFI2_PASSWORD` | Optional second network, tried after the first |
| `PRESENTATION_API_URL`, `PRESENTATION_USER`, `PRESENTATION_PASSWORD` | API login; empty = the value built into the card |

The format is `NAME=value`, one per line, no quotes needed; lines starting with `#` are comments, and Windows line endings are fine. `sd-card/device/display-settings.sh` parses it (it is never executed as a script) and writes nothing to the OS: the Wi-Fi connections go to NetworkManager's in-memory `/run/NetworkManager/system-connections/`, the API settings to `/run/display-settings/presentation-sync.env` (read by `presentation-sync.service` after `/etc/presentation-sync.env`, so they win), and the name to `/etc/hostname` and `/etc/hosts`, which the read-only root keeps in RAM. So the file is the single source of truth, and an edit takes effect on the next boot. A setting it can't use (bad name, Wi-Fi password under 8 characters, ...) is skipped and logged: `journalctl -u display-settings` over Ethernet. Check the radio with `nmcli radio wifi` (should say `enabled`) and the networks with `nmcli device wifi list`.

Unlike the first-boot secrets, this file stays on the card in plain text, so treat the card like the passwords on it. On the Pi itself only root can read the boot partition.

## Out of scope / unknowns

- ~~Presentation data format and update mechanism~~ — resolved, see [api.md](api.md#presentation-slide-deck)
- ~~Whether a real, dedicated Raspberry Pi display client lives here or is a separate, out-of-monorepo project~~ — resolved: it lives here, as this shell-script fleet (`sync-deck.sh` + `slideshow.sh`/`feh-slideshow.sh`/`imv-slideshow.sh`), not a web app
- ~~Screen resolution~~ — resolved: `PRESENTATION_RESOLUTION` picks from a fixed, all-16:9 API allowlist per device, see **Deck sync script** above. Orientation (portrait vs. landscape screens) is still unhandled — the allowed-resolutions list and the render pipeline both assume landscape.
- Fleet management beyond imaging: imaging and per-device SSH are covered by **SD card image** above, but there is no fleet inventory, central remote access (each Pi is reached by SSH on the venue network) or remote script updates

## Status

Status: deep
