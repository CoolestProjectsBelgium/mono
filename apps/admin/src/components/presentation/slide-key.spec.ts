import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PRESENTATION_SLIDE_RESOURCE_ID,
  parseSlideKey,
  presentationEditUrl,
} from './slide-key.js';

test('parseSlideKey reads the template id of a single slide', () => {
  assert.deepEqual(parseSlideKey('slide-12'), { configId: 12, recordId: null });
});

test('parseSlideKey reads the template and project id of a per-project slide', () => {
  assert.deepEqual(parseSlideKey('slide-3-41'), { configId: 3, recordId: 41 });
});

test('parseSlideKey rejects keys it does not know', () => {
  assert.equal(parseSlideKey('map'), null);
  assert.equal(parseSlideKey('slide-'), null);
  assert.equal(parseSlideKey('slide-1-2-3'), null);
});

test('presentationEditUrl links the Presentation page to one slide template', () => {
  assert.equal(
    presentationEditUrl('/admin', 7),
    '/admin/pages/Presentation?slide=7',
  );
});

test('quick-edit saves to the resource id AdminJS registers (the table name)', () => {
  assert.equal(PRESENTATION_SLIDE_RESOURCE_ID, 'PresentationSlides');
});
