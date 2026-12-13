import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const migration = require('./db-migrations/2026-12-13-presentation-checkin-device-name.cjs');

const OLD = { 'presentation-checkin-account-ip-unique': ['accountId', 'ipAddress'], PRIMARY: ['id'] };
const NEW = {
  'presentation-checkin-device-unique': ['accountId', 'ipAddress', 'deviceName'],
  PRIMARY: ['id'],
};
const COLUMNS = ['id', 'accountId', 'ipAddress', 'lastSeenAt', 'createdAt', 'updatedAt'];

test('before the API syncs: adds the column and swaps the index in one ALTER', () => {
  assert.deepEqual(migration.plan(COLUMNS, OLD), [
    "ADD COLUMN `deviceName` VARCHAR(63) NOT NULL DEFAULT '' AFTER `ipAddress`",
    'DROP INDEX `presentation-checkin-account-ip-unique`',
    'ADD UNIQUE INDEX `presentation-checkin-device-unique` (`accountId`, `ipAddress`, `deviceName`)',
  ]);
});

test('after sync added the column and the new index: drops only the old index', () => {
  assert.deepEqual(
    migration.plan([...COLUMNS, 'deviceName'], { ...OLD, ...NEW }),
    ['DROP INDEX `presentation-checkin-account-ip-unique`'],
  );
});

test('already migrated: nothing to do', () => {
  assert.deepEqual(migration.plan([...COLUMNS, 'deviceName'], NEW), []);
});

test('up skips a missing table and runs a single ALTER otherwise', async () => {
  const run = async (columns, statistics) => {
    const sql = [];
    const query = async (statement) => {
      sql.push(statement);
      if (statement.includes('information_schema.COLUMNS')) {
        return [columns.map((COLUMN_NAME) => ({ COLUMN_NAME }))];
      }
      if (statement.includes('information_schema.STATISTICS')) {
        return [statistics];
      }
      return [[]];
    };
    await migration.up({ query, log: () => {} });
    return sql.filter((statement) => statement.startsWith('ALTER'));
  };

  assert.deepEqual(await run([], []), []);
  const alters = await run(COLUMNS, [
    { INDEX_NAME: 'PRIMARY', COLUMN_NAME: 'id' },
    { INDEX_NAME: 'presentation-checkin-account-ip-unique', COLUMN_NAME: 'accountId' },
    { INDEX_NAME: 'presentation-checkin-account-ip-unique', COLUMN_NAME: 'ipAddress' },
  ]);
  assert.equal(alters.length, 1);
  assert.match(alters[0], /^ALTER TABLE `PresentationCheckins` ADD COLUMN .*, DROP INDEX .*, ADD UNIQUE INDEX /);
});
