import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkinStatusLabel,
  isStaleCheckin,
  staleCutoff,
} from './checkin-stale.js';

const now = Date.parse('2026-12-13T15:00:00.000Z');

test('a Pi seen within 15 minutes is online', () => {
  assert.equal(isStaleCheckin('2026-12-13T14:50:00.000Z', now), false);
  assert.equal(
    isStaleCheckin(new Date('2026-12-13T14:45:00.000Z'), now),
    false,
  );
  assert.equal(checkinStatusLabel('2026-12-13T14:59:00.000Z', now), 'Online');
});

test('a Pi not seen for over 15 minutes is stale', () => {
  assert.equal(isStaleCheckin('2026-12-13T14:44:59.000Z', now), true);
  assert.equal(isStaleCheckin('2026-11-29T10:00:00.000Z', now), true);
  assert.equal(
    checkinStatusLabel('2026-12-12T10:00:00.000Z', now),
    'Stale (no check-in for 15+ min)',
  );
});

test('a missing or unreadable time is never stale, so it cannot be deleted by mistake', () => {
  for (const value of [undefined, null, '', 'not a date', {}]) {
    assert.equal(isStaleCheckin(value, now), false);
  }
});

test('staleCutoff is 15 minutes before now', () => {
  assert.equal(staleCutoff(now).toISOString(), '2026-12-13T14:45:00.000Z');
});
