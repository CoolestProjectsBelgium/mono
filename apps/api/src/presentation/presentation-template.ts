import * as Handlebars from 'handlebars';
import { qrCodeSvg, type QrCodeSvgOptions } from './qr-code-svg';

/**
 * The Handlebars environment for slide bodies. Its own instance, so slide
 * helpers don't leak into mail, certificate or event guide templates (and
 * theirs don't leak in here), which all share the global `Handlebars`.
 */
const slideHandlebars = Handlebars.create();

/**
 * `{{qrcode url}}` draws a QR code for `url` as inline SVG, e.g.
 * `{{qrcode record.eventguideUrl size=260}}`. Hash options: `size` (px,
 * default 240), `margin` (modules, default 2), `dark`, `light` (colours, or
 * `light="transparent"`), `ecc` (L/M/Q/H, default M) and `title`.
 *
 * An empty or non-text value renders nothing, so a template can use it on records that
 * may lack a link. A value that can't be encoded (too long) renders an HTML
 * comment rather than failing the whole slide.
 */
slideHandlebars.registerHelper(
  'qrcode',
  function (value: unknown, options: Handlebars.HelperOptions) {
    // Links are strings (ids may be numbers); anything else draws nothing.
    const text =
      typeof value === 'string' || typeof value === 'number'
        ? String(value).trim()
        : '';
    if (!text) {
      return '';
    }
    const hash = (options?.hash ?? {}) as QrCodeSvgOptions;
    try {
      return new Handlebars.SafeString(qrCodeSvg(text, hash));
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return new Handlebars.SafeString(
        `<!-- qrcode: ${reason.replace(/--/g, '- -')} -->`,
      );
    }
  },
);

/** Compiles a slide body. Bodies are admin-authored HTML, so no escaping. */
export function compileSlideTemplate(
  body: string,
): Handlebars.TemplateDelegate {
  return slideHandlebars.compile(body, { noEscape: true });
}
