import { eventguideLinks, resolveEventguideBaseUrl } from './eventguide-links';

describe('resolveEventguideBaseUrl', () => {
  it('uses EVENTGUIDE_URL without a trailing slash', () => {
    expect(
      resolveEventguideBaseUrl({
        EVENTGUIDE_URL: 'https://guide.example.org/',
        API_BASE_URL: 'https://api-dev.coolestprojects.be',
      }),
    ).toBe('https://guide.example.org');
  });

  it.each([
    [
      'https://api-dev.coolestprojects.be',
      'https://eventguide-dev.coolestprojects.be',
    ],
    ['https://api.coolestprojects.be', 'https://eventguide.coolestprojects.be'],
    [
      'https://api.coolestprojects.localhost:8443',
      'https://eventguide.coolestprojects.localhost:8443',
    ],
  ])('derives it from API_BASE_URL %s', (apiBase, expected) => {
    expect(resolveEventguideBaseUrl({ API_BASE_URL: apiBase })).toBe(expected);
  });

  it('falls back to production when it cannot derive one', () => {
    expect(resolveEventguideBaseUrl({})).toBe(
      'https://eventguide.coolestprojects.be',
    );
    expect(
      resolveEventguideBaseUrl({ API_BASE_URL: 'http://localhost:3001' }),
    ).toBe('https://eventguide.coolestprojects.be');
    expect(resolveEventguideBaseUrl({ API_BASE_URL: 'not a url' })).toBe(
      'https://eventguide.coolestprojects.be',
    );
  });
});

describe('eventguideLinks', () => {
  it('links to the event, or to one project of it', () => {
    expect(eventguideLinks('https://g.test', 3)).toEqual({
      url: 'https://g.test/event/3',
      mapUrl: 'https://g.test/event/3/map',
    });
    expect(eventguideLinks('https://g.test', 3, 42)).toEqual({
      url: 'https://g.test/event/3?project=42',
      mapUrl: 'https://g.test/event/3/map?project=42',
    });
  });
});
