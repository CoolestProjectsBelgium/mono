import { isCsrfExempt } from './csrf-exempt';

describe('isCsrfExempt', () => {
  it('exempts the presentation device heartbeat', () => {
    expect(
      isCsrfExempt({ method: 'POST', path: '/presentation/heartbeat' }),
    ).toBe(true);
  });

  it.each([
    ['POST', '/presentation/heartbeat/x'],
    ['POST', '/presentation'],
    ['POST', '/admin/presentation/heartbeat'],
    ['PUT', '/presentation/heartbeat'],
    ['DELETE', '/presentation/heartbeat'],
    ['POST', '/auth/login'],
    ['POST', '/admin/voting/extend'],
  ])('keeps CSRF protection on %s %s', (method, path) => {
    expect(isCsrfExempt({ method, path })).toBe(false);
  });
});
