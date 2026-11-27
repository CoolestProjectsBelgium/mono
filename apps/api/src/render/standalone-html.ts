import type { Response } from 'express';

/**
 * Policy for the self-contained HTML documents the API hands to a browser to
 * render (certificate print pages, presentation slides). Their templates are
 * admin-authored Handlebars compiled with `noEscape`, and the print page is
 * opened on the API's own origin with the admin cookie present, so scripts are
 * blocked outright. Images, styles and fonts may be inline (`data:`), which is
 * how uploaded assets are embedded, or come from `https:` as they could under
 * the old server-side Chrome render.
 */
export const STANDALONE_HTML_CSP = [
  "default-src 'none'",
  'img-src data: https:',
  "style-src 'unsafe-inline' https:",
  'font-src data: https:',
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** Sends `html` as a standalone document under {@link STANDALONE_HTML_CSP}. */
export function sendStandaloneHtml(
  res: Response,
  html: string,
  cacheControl = 'no-store',
): void {
  res.setHeader('Content-Security-Policy', STANDALONE_HTML_CSP);
  res.setHeader('Cache-Control', cacheControl);
  res.type('html').send(html);
}
