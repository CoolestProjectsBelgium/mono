import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assetImagePath, imagePathOptions } from './image-path.js';

test('assets are stored relative to the event presentation folder', () => {
  assert.equal(assetImagePath('logo.png'), 'assets/logo.png');
});

test('options offer no image and every asset', () => {
  assert.deepEqual(imagePathOptions(['a.png', 'b.jpg'], ''), [
    { value: '', label: 'No background image' },
    { value: 'assets/a.png', label: 'a.png' },
    { value: 'assets/b.jpg', label: 'b.jpg' },
  ]);
});

test('a current asset is not listed twice', () => {
  assert.equal(imagePathOptions(['a.png'], 'assets/a.png').length, 2);
});

test('a current value that is not an asset stays selectable', () => {
  const options = imagePathOptions(['a.png'], 'slide-3.png');
  assert.deepEqual(options.at(-1), {
    value: 'slide-3.png',
    label: 'slide-3.png (current, not an asset)',
  });
});
