import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LOGIN_AS_ACTION, loginAsAuditEntry } from './login-as-audit.js';

const base = {
  resourceId: 'Users',
  adminId: '3',
  userId: 42,
  expiresAt: '2026-12-14T05:00:00.000Z',
};

test('records the staff member, the user and when the link expires', () => {
  assert.deepEqual(
    loginAsAuditEntry({
      ...base,
      firstname: 'Ada',
      lastname: 'Lovelace',
      email: 'ada@example.test',
    }),
    {
      action: LOGIN_AS_ACTION,
      resource: 'Users',
      accountId: 3,
      recordId: 42,
      recordTitle: 'Ada Lovelace <ada@example.test>',
      difference: { loginLinkExpiresAt: '2026-12-14T05:00:00.000Z' },
    },
  );
});

test('falls back to the user id and fits the 128-character title column', () => {
  assert.equal(loginAsAuditEntry(base).recordTitle, 'User 42');
  const long = loginAsAuditEntry({ ...base, email: `${'x'.repeat(200)}@t` });
  assert.equal(long.recordTitle.length, 128);
});

test('refuses without a staff account id', () => {
  for (const adminId of [undefined, '', 'abc', 0]) {
    assert.throws(
      () => loginAsAuditEntry({ ...base, adminId }),
      /Unknown staff account/,
    );
  }
});
