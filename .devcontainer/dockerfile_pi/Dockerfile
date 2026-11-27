# Emulated venue display (Raspberry Pi 2 class): Debian Bookworm, the base of
# Raspberry Pi OS Bookworm, built for linux/arm/v7 (the Pi 2's ARMv7 CPU) by
# the `pi` service in ../docker-compose.yml. On an x86 host it runs under
# QEMU user emulation: slow, but the same 32-bit ARM Chromium a real Pi 2 runs.
FROM debian:bookworm-slim

# Same packages as the real install (apps/presentation/systemd/
# presentation-sync.service, step 0), plus busybox to serve the "screen".
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    bash ca-certificates coreutils curl jq chromium fonts-liberation busybox \
  && rm -rf /var/lib/apt/lists/*

# The real service runs as a dedicated, unprivileged 'presentation' user.
RUN useradd --system --create-home --home-dir /var/lib/presentation presentation

COPY screen.html /srv/screen/index.html
COPY pi-entrypoint.sh /usr/local/bin/pi-entrypoint.sh
RUN chmod 755 /usr/local/bin/pi-entrypoint.sh

ENTRYPOINT ["/usr/local/bin/pi-entrypoint.sh"]
