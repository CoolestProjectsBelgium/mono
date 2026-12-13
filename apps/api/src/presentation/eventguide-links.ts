const DEFAULT_EVENTGUIDE_URL = 'https://eventguide.coolestprojects.be';

/**
 * Public origin of the event guide (`apps/eventguide`), the app a QR code on
 * a slide should open. `EVENTGUIDE_URL` wins. Without it the URL is derived
 * from `API_BASE_URL` by swapping the `api` host label for `eventguide`
 * (`api-dev.coolestprojects.be` → `eventguide-dev.coolestprojects.be`,
 * `api.coolestprojects.localhost:8443` → `eventguide.coolestprojects.localhost:8443`),
 * so existing server `.env` files work unchanged. Falls back to production.
 */
export function resolveEventguideBaseUrl(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const explicit = env.EVENTGUIDE_URL?.trim();
  if (explicit) {
    return explicit.replace(/\/+$/, '');
  }

  const apiBase = env.API_BASE_URL?.trim();
  if (apiBase) {
    try {
      const url = new URL(apiBase);
      const [first, ...rest] = url.hostname.split('.');
      const match = /^api(-.+)?$/.exec(first);
      if (match && rest.length > 0) {
        url.hostname = [`eventguide${match[1] ?? ''}`, ...rest].join('.');
        return url.origin;
      }
    } catch {
      // Not a URL: fall through to the default.
    }
  }

  return DEFAULT_EVENTGUIDE_URL;
}

export interface EventguideLinks {
  /** Project list of the event. */
  url: string;
  /** Floor plan map of the event. */
  mapUrl: string;
}

/** Event guide pages for one event, or for one project of it (`?project=`). */
export function eventguideLinks(
  baseUrl: string,
  eventId: number,
  projectId?: number,
): EventguideLinks {
  const eventPath = `${baseUrl}/event/${eventId}`;
  const query = projectId != null ? `?project=${projectId}` : '';
  return {
    url: `${eventPath}${query}`,
    mapUrl: `${eventPath}/map${query}`,
  };
}
