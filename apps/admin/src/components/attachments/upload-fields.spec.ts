import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attachmentUploadFields } from './upload-fields.js';

test('keeps the project id and turns the checkboxes into true/false', () => {
  assert.deepEqual(
    attachmentUploadFields({ projectId: '12', confirmed: 'true' }),
    { projectId: '12', confirmed: 'true', internal: 'false' },
  );
  assert.deepEqual(
    attachmentUploadFields({ projectId: 7, confirmed: true, internal: true }),
    { projectId: '7', confirmed: 'true', internal: 'true' },
  );
});

test('treats anything but true as an unticked box', () => {
  assert.deepEqual(
    attachmentUploadFields({ projectId: '3', confirmed: 'on', internal: '1' }),
    { projectId: '3', confirmed: 'false', internal: 'false' },
  );
});

test('requires a project', () => {
  for (const projectId of [undefined, '', '0', 'abc', '-4', '1.5']) {
    assert.throws(
      () => attachmentUploadFields({ projectId }),
      /Choose a project/,
    );
  }
});
