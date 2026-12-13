import { create, type QRCodeErrorCorrectionLevel } from 'qrcode';

export interface QrCodeSvgOptions {
  /** Width and height in CSS pixels (slides are laid out at 1920x1080). */
  size?: number;
  /** Quiet zone around the code, in modules. Scanners need about 2-4. */
  margin?: number;
  /** Module colour. CSS hex colour or colour name. */
  dark?: string;
  /** Background colour, or `transparent`. */
  light?: string;
  /** Error correction: L, M, Q or H. Higher survives more damage or a logo on top. */
  ecc?: string;
  /** Accessible label, e.g. what scanning it opens. */
  title?: string;
}

export const QR_DEFAULTS = {
  size: 240,
  margin: 2,
  dark: '#000000',
  light: '#ffffff',
  ecc: 'M' as QRCodeErrorCorrectionLevel,
};

const MIN_SIZE = 32;
const MAX_SIZE = 1080;
const MAX_MARGIN = 16;
const ECC_LEVELS = new Set(['L', 'M', 'Q', 'H']);
// Values land in SVG attributes of admin-authored slides: accept only
// plain colour tokens, never anything that could close the attribute.
const COLOUR = /^(#[0-9a-f]{3,8}|[a-z]{3,20})$/i;

function clampInt(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function colour(value: unknown, fallback: string): string {
  return typeof value === 'string' && COLOUR.test(value) ? value : fallback;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * A QR code as a self-contained inline `<svg>`: no script, no external
 * resource, so the slide still renders on a Pi that is offline. Synchronous
 * (Handlebars helpers cannot await), via `qrcode`'s `create`. Every dark
 * module becomes one square in a single `<path>`; `crispEdges` keeps the
 * edges sharp when the slide is scaled to another resolution.
 *
 * Throws when `text` is empty or too long for a QR code.
 */
export function qrCodeSvg(
  text: string,
  options: QrCodeSvgOptions = {},
): string {
  if (!text) {
    throw new Error('QR code text is empty');
  }
  const size = clampInt(options.size, MIN_SIZE, MAX_SIZE, QR_DEFAULTS.size);
  const margin = clampInt(options.margin, 0, MAX_MARGIN, QR_DEFAULTS.margin);
  const dark = colour(options.dark, QR_DEFAULTS.dark);
  const light = colour(options.light, QR_DEFAULTS.light);
  const ecc = (
    typeof options.ecc === 'string' && ECC_LEVELS.has(options.ecc.toUpperCase())
      ? options.ecc.toUpperCase()
      : QR_DEFAULTS.ecc
  ) as QRCodeErrorCorrectionLevel;

  const { modules } = create(text, { errorCorrectionLevel: ecc });
  const count = modules.size;
  const total = count + margin * 2;

  let path = '';
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (modules.get(row, col)) {
        path += `M${col + margin} ${row + margin}h1v1h-1z`;
      }
    }
  }

  const label = escapeXml(options.title ?? text);
  const background =
    light.toLowerCase() === 'transparent'
      ? ''
      : `<rect width="${total}" height="${total}" fill="${light}"/>`;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" class="qrcode" role="img" aria-label="${label}"` +
    ` width="${size}" height="${size}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges">` +
    `<title>${label}</title>${background}<path fill="${dark}" d="${path}"/></svg>`
  );
}
