import assert from 'node:assert/strict';
import { test } from 'node:test';
import { presentationAssetUrl, withThumbnailUrls } from './asset-urls.js';

test('presentationAssetUrl points at the API route with a version', () => {
  assert.equal(
    presentationAssetUrl(
      'https://api-dev.coolestprojects.be/',
      'logo 2026.png',
      '2026-12-13T10:00:00.000Z',
    ),
    'https://api-dev.coolestprojects.be/admin/presentation-assets/logo%202026.png?v=1797156000000',
  );
});

test('presentationAssetUrl leaves out an unreadable version', () => {
  assert.equal(
    presentationAssetUrl('https://api.test', 'a.svg', 'not a date'),
    'https://api.test/admin/presentation-assets/a.svg',
  );
});

test('withThumbnailUrls adds a thumbnail URL to each asset', () => {
  const overview = withThumbnailUrls(
    {
      assets: [
        { filename: 'logo.png', uploadedAt: '2026-12-13T10:00:00.000Z' },
      ],
    },
    'https://api.test',
  );

  assert.deepEqual(overview.assets, [
    {
      filename: 'logo.png',
      uploadedAt: '2026-12-13T10:00:00.000Z',
      thumbnailUrl:
        'https://api.test/admin/presentation-assets/logo.png?v=1797156000000',
    },
  ]);
});
