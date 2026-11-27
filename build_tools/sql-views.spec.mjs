import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import {
  listDbMigrationFiles,
  listSqlViewFiles,
  remoteApplyViewsCommand,
  sqlViewsSourceDir,
  stageSqlViews,
} from './lib/sql-views.mjs';
import { REPO_ROOT } from './lib/targets.mjs';

const require = createRequire(import.meta.url);
const { runMigrations } = require('./scripts/apply-views.cjs');
const dropRenderCaches = require('./db-migrations/2026-11-27-drop-render-caches.cjs');

test('sqlViewsSourceDir points at admin SQL-data', () => {
  const dir = sqlViewsSourceDir(REPO_ROOT);
  assert.match(dir, /SQL-data$/);
  assert.equal(fs.existsSync(dir), true);
});

test('listSqlViewFiles returns view files without README', () => {
  const files = listSqlViewFiles(sqlViewsSourceDir(REPO_ROOT));
  assert.ok(files.length >= 1);
  assert.ok(files.some((name) => name.includes('Export')));
  assert.equal(files.includes('README.md'), false);
});

test('stageSqlViews copies views and apply script into api artifact', () => {
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdj-views-'));
  const files = stageSqlViews({ repoRoot: REPO_ROOT, stageDir });

  assert.ok(files.length >= 1);
  assert.equal(fs.existsSync(path.join(stageDir, 'apply-views.cjs')), true);
  for (const name of files) {
    assert.equal(fs.existsSync(path.join(stageDir, 'sql-views', name)), true);
  }

  fs.rmSync(stageDir, { recursive: true, force: true });
});

test('remoteApplyViewsCommand runs apply-views in remote app dir', () => {
  const command = remoteApplyViewsCommand({ remotePath: 'app' });
  assert.match(command, /cd 'app' && node apply-views\.cjs/);
});

test('stageSqlViews also stages the db-migrations', () => {
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdj-views-'));
  stageSqlViews({ repoRoot: REPO_ROOT, stageDir });

  const migrations = listDbMigrationFiles();
  assert.ok(migrations.includes('2026-11-27-drop-render-caches.cjs'));
  for (const name of migrations) {
    assert.equal(fs.existsSync(path.join(stageDir, 'db-migrations', name)), true);
  }

  fs.rmSync(stageDir, { recursive: true, force: true });
});

test('runMigrations runs every migration in file-name order', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdj-migrations-'));
  for (const name of ['002-b.cjs', '001-a.cjs']) {
    fs.writeFileSync(
      path.join(dir, name),
      `module.exports = { description: '${name}', up: ({ query }) => query('${name}') };`,
    );
  }
  fs.writeFileSync(path.join(dir, 'README.md'), 'not a migration');

  const queries = [];
  await runMigrations({ query: async (sql) => queries.push(sql) }, dir);

  assert.deepEqual(queries, ['001-a.cjs', '002-b.cjs']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('drop-render-caches drops both tables and only the cached files', async () => {
  const uploadRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cdj-uploads-'));
  const files = {
    'presentations/1/slide-3-1920x1080.png': false,
    'presentations/1/slide-3-2-1280x720.png': false,
    'presentations/1/slide-3-upload.png': true,
    'presentations/1/assets/logo.png': true,
    'certificates/1/certificate-4-7.pdf': false,
    'certificates/1/assets/seal.png': true,
    'certificates/notes.pdf': true,
  };
  for (const file of Object.keys(files)) {
    fs.mkdirSync(path.dirname(path.join(uploadRoot, file)), { recursive: true });
    fs.writeFileSync(path.join(uploadRoot, file), 'x');
  }

  const queries = [];
  const logs = [];
  await dropRenderCaches.up({
    query: async (sql) => queries.push(sql),
    uploadRoot,
    log: (message) => logs.push(message),
  });

  assert.deepEqual(queries, [
    'DROP TABLE IF EXISTS `CertificateRenders`, `PresentationRenders`',
  ]);
  for (const [file, kept] of Object.entries(files)) {
    assert.equal(fs.existsSync(path.join(uploadRoot, file)), kept, file);
  }
  assert.deepEqual(logs, ['Removed 3 cached render file(s).']);

  // Idempotent: a second deploy finds nothing left to remove.
  await dropRenderCaches.up({ query: async () => {}, uploadRoot, log: (m) => logs.push(m) });
  assert.equal(logs.at(-1), 'Removed 0 cached render file(s).');

  fs.rmSync(uploadRoot, { recursive: true, force: true });
});
