import path from 'node:path';
import { createRequire } from 'node:module';
import type { NextFunction, Request, Response } from 'express';

const require = createRequire(import.meta.url);

/**
 * The stylesheet link AdminJS 7 hard-codes in its page and login templates
 * (`adminjs/lib/frontend/layout-template.js`, `login-template.js`). It has
 * no option to turn it off, and loading it sends every admin's IP address
 * to Google. `local-fonts.spec.ts` fails if an AdminJS upgrade changes it.
 */
export const GOOGLE_ROBOTO_LINK =
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css?family=Roboto:300,400,500,700" type="text/css">';

/** Where the admin serves its own copy of Roboto (`@fontsource/roboto`). */
export const ROBOTO_BASE_URL = '/admin/frontend/fonts/roboto';

const ROBOTO_WEIGHTS = [300, 400, 500, 700];

export const LOCAL_ROBOTO_LINKS = ROBOTO_WEIGHTS.map(
  (weight) =>
    `<link rel="stylesheet" href="${ROBOTO_BASE_URL}/${weight}.css" type="text/css">`,
).join('\n      ');

export function robotoDir(): string {
  return path.dirname(require.resolve('@fontsource/roboto/package.json'));
}

export function useLocalFonts(html: string): string {
  return html.split(GOOGLE_ROBOTO_LINK).join(LOCAL_ROBOTO_LINKS);
}

/**
 * Rewrites AdminJS's HTML responses to load Roboto from the admin instead of
 * Google Fonts. Only string bodies are touched; JSON, files and streams pass
 * through unchanged.
 */
export function localFontsMiddleware(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  const send = res.send.bind(res);
  res.send = ((body?: unknown) =>
    send(
      typeof body === 'string' ? useLocalFonts(body) : body,
    )) as Response['send'];
  next();
}
