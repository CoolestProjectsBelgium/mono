import type { Request } from 'express';

/**
 * Requests that skip the double-submit CSRF check in `main.ts`.
 *
 * Only machine-to-machine calls belong here: callers that authenticate with
 * an explicit credential on every request and have no cookie session to
 * fetch a CSRF token with (`GET /csrf-token` ties the token to a cookie).
 *
 * - `POST /presentation/heartbeat`: sent by the venue displays
 *   (`apps/presentation/sync-deck.sh`, plain curl with HTTP Basic auth).
 *   It only records the device's last check-in, and the presentation
 *   account's Basic-auth guard still applies.
 */
const CSRF_EXEMPT_ROUTES: ReadonlyArray<{ method: string; path: string }> = [
  { method: 'POST', path: '/presentation/heartbeat' },
];

export function isCsrfExempt(req: Pick<Request, 'method' | 'path'>): boolean {
  return CSRF_EXEMPT_ROUTES.some(
    (route) => route.method === req.method && route.path === req.path,
  );
}
