import assert from 'node:assert/strict';
import { test } from 'node:test';
import { archiveDownloadUrl } from './handler.js';

test('the archive is downloaded from the API, not the admin host', () => {
  assert.equal(
    archiveDownloadUrl('https://api.coolestprojects.be'),
    'https://api.coolestprojects.be/archiving/projects',
  );
});

test('a trailing slash on API_BASE_URL is ignored', () => {
  assert.equal(
    archiveDownloadUrl('https://api-dev.coolestprojects.be/'),
    'https://api-dev.coolestprojects.be/archiving/projects',
  );
});
