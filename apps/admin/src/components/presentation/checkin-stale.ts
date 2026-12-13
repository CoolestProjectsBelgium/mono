/**
 * A Pi checks in on every sync pass: every POLL_INTERVAL_SECONDS (60s by
 * default), and at most every 10 polls while it backs off after failures
 * (see apps/presentation/sync-deck.sh). Past 15 minutes without a check-in
 * it is not just backing off: it is switched off, moved or re-imaged, and
 * its row can go. Deleting a live Pi's row is harmless: its next check-in
 * creates it again.
 */
export const STALE_AFTER_MINUTES = 15;

const STALE_AFTER_MS = STALE_AFTER_MINUTES * 60 * 1000;

/** Rows last seen before this moment are stale. */
export function staleCutoff(now: number = Date.now()): Date {
  return new Date(now - STALE_AFTER_MS);
}

/** True when `lastSeenAt` is a valid time older than the stale cutoff. */
export function isStaleCheckin(
  lastSeenAt: unknown,
  now: number = Date.now(),
): boolean {
  if (
    !(lastSeenAt instanceof Date) &&
    typeof lastSeenAt !== 'string' &&
    typeof lastSeenAt !== 'number'
  ) {
    return false;
  }
  const seen = new Date(lastSeenAt).getTime();
  return Number.isFinite(seen) && seen < now - STALE_AFTER_MS;
}

/** The check-ins list's Status column. */
export function checkinStatusLabel(
  lastSeenAt: unknown,
  now: number = Date.now(),
): string {
  return isStaleCheckin(lastSeenAt, now)
    ? `Stale (no check-in for ${STALE_AFTER_MINUTES}+ min)`
    : 'Online';
}
