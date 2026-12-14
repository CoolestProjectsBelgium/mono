import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { tinymceDir } from './tinymce-static.js';

const adminPackage = JSON.parse(
  readFileSync(
    path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      '..',
      'package.json',
    ),
    'utf8',
  ),
) as { dependencies: Record<string, string> };

test('serves the TinyMCE version pinned in the admin package.json', () => {
  const pinned = adminPackage.dependencies.tinymce;
  assert.match(
    pinned,
    /^\d+\.\d+\.\d+$/,
    'tinymce must be pinned to an exact version',
  );
  const installed = JSON.parse(
    readFileSync(path.join(tinymceDir(), 'package.json'), 'utf8'),
  ) as { version: string };
  assert.equal(installed.version, pinned);
});

test('contains every file the email template editor loads', () => {
  const dir = tinymceDir();
  for (const file of [
    'tinymce.min.js',
    'themes/silver/theme.min.js',
    'models/dom/model.min.js',
    'icons/default/icons.min.js',
    'skins/ui/oxide/skin.min.css',
    'skins/content/default/content.min.css',
    'plugins/code/plugin.min.js',
    'plugins/link/plugin.min.js',
    'plugins/lists/plugin.min.js',
  ]) {
    assert.ok(existsSync(path.join(dir, file)), `${file} is missing`);
  }
});
