import { create } from 'qrcode';
import { qrCodeSvg } from './qr-code-svg';

function darkSquares(svg: string): number {
  return (svg.match(/h1v1h-1z/g) ?? []).length;
}

describe('qrCodeSvg', () => {
  const url = 'https://eventguide.coolestprojects.be/event/3?project=42';

  it('draws one square per dark module of the QR code', () => {
    const { modules } = create(url, { errorCorrectionLevel: 'M' });
    const expected = Array.from(modules.data).filter(Boolean).length;

    expect(darkSquares(qrCodeSvg(url))).toBe(expected);
  });

  it('defaults to 240px, a 2-module margin, black on white', () => {
    const { modules } = create(url, { errorCorrectionLevel: 'M' });
    const total = modules.size + 4;
    const svg = qrCodeSvg(url);

    expect(svg).toContain('width="240" height="240"');
    expect(svg).toContain(`viewBox="0 0 ${total} ${total}"`);
    expect(svg).toContain('fill="#ffffff"');
    expect(svg).toContain('<path fill="#000000"');
    expect(svg).toContain('shape-rendering="crispEdges"');
  });

  it('applies size, margin, colours and error correction', () => {
    const { modules } = create(url, { errorCorrectionLevel: 'H' });
    const svg = qrCodeSvg(url, {
      size: 400,
      margin: 0,
      dark: '#00AEA9',
      light: 'transparent',
      ecc: 'h',
    });

    expect(svg).toContain('width="400" height="400"');
    expect(svg).toContain(`viewBox="0 0 ${modules.size} ${modules.size}"`);
    expect(svg).toContain('<path fill="#00AEA9"');
    expect(svg).not.toContain('<rect');
  });

  it('clamps sizes and ignores invalid options', () => {
    const svg = qrCodeSvg(url, {
      size: 99999,
      margin: -3,
      dark: 'red" onload="alert(1)',
      ecc: 'Z',
    });

    expect(svg).toContain('width="1080"');
    expect(svg).toContain('<path fill="#000000"');
    expect(svg).not.toContain('onload');
  });

  it('escapes the label', () => {
    const svg = qrCodeSvg('https://x.test/?a=1&b=<2>', { title: 'Open "it"' });

    expect(svg).toContain('aria-label="Open &quot;it&quot;"');
    expect(svg).toContain('<title>Open &quot;it&quot;</title>');
  });

  it('throws on empty text and on text too long for a QR code', () => {
    expect(() => qrCodeSvg('')).toThrow();
    expect(() => qrCodeSvg('x'.repeat(5000))).toThrow();
  });
});
