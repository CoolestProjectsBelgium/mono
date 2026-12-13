import * as Handlebars from 'handlebars';
import { compileSlideTemplate } from './presentation-template';

describe('compileSlideTemplate', () => {
  it('renders {{qrcode}} as inline SVG with hash options', () => {
    const html = compileSlideTemplate(
      '<div>{{qrcode record.eventguideUrl size=300 dark="#00AEA9"}}</div>',
    )({
      record: { eventguideUrl: 'https://eventguide.test/event/1?project=2' },
    });

    expect(html).toMatch(/^<div><svg [^>]*class="qrcode"/);
    expect(html).toContain('width="300"');
    expect(html).toContain('fill="#00AEA9"');
    expect(html).toContain('https://eventguide.test/event/1?project=2');
  });

  it('renders nothing for an empty or missing value', () => {
    const template = compileSlideTemplate(
      '[{{qrcode missing}}][{{qrcode ""}}]',
    );

    expect(template({})).toBe('[][]');
  });

  it('renders a comment instead of failing for text too long to encode', () => {
    const html = compileSlideTemplate('{{qrcode text}}')({
      text: 'x'.repeat(5000),
    });

    expect(html).toMatch(/^<!-- qrcode: .* -->$/);
  });

  it('keeps slide bodies unescaped, as before', () => {
    expect(compileSlideTemplate('{{html}}')({ html: '<b>x</b>' })).toBe(
      '<b>x</b>',
    );
  });

  it('does not register qrcode on the global Handlebars used by mail and certificates', () => {
    expect(Handlebars.helpers.qrcode).toBeUndefined();
  });
});
