import assert from 'node:assert/strict';
import { test } from 'node:test';
import { badgeFor, countTests } from './lib/test-counts.mjs';

test('sums Vitest and node --test summaries, ignoring Test Files', () => {
  const log = [
    'ℹ tests 9',
    'ℹ suites 0',
    'ℹ pass 9',
    'ℹ fail 0',
    ' Test Files  62 passed (62)',
    '      Tests  406 passed (406)',
    '# pass 15',
    '# fail 0',
  ].join('\n');
  assert.deepEqual(countTests(log), { passed: 430, failed: 0, suites: 3 });
});

test('reads failures and skips from a Vitest summary', () => {
  const log = '      Tests  2 failed | 400 passed | 4 skipped (406)';
  assert.deepEqual(countTests(log), { passed: 400, failed: 2, suites: 1 });
});

test('strips colour codes', () => {
  const log =
    '\x1b[2m      Tests \x1b[22m \x1b[1m\x1b[32m44 passed\x1b[39m\x1b[22m\x1b[90m (44)\x1b[39m';
  assert.deepEqual(countTests(log), { passed: 44, failed: 0, suites: 1 });
});

test('finds nothing in unrelated output', () => {
  assert.deepEqual(countTests('Tests are great\n✓ passed 3 checks'), {
    passed: 0,
    failed: 0,
    suites: 0,
  });
});

test('badge is green when everything passes and red otherwise', () => {
  assert.deepEqual(badgeFor({ passed: 943, failed: 0 }), {
    schemaVersion: 1,
    label: 'unit tests',
    message: '943 passed',
    color: 'brightgreen',
  });
  assert.equal(badgeFor({ passed: 940, failed: 3 }).color, 'red');
  assert.equal(
    badgeFor({ passed: 940, failed: 3 }).message,
    '3 failed, 940 passed',
  );
});
