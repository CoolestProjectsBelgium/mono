/**
 * The non-file fields of the admin's "Create new" attachment form, checked
 * and reduced to what `POST /admin/attachments` takes. The form is posted
 * as multipart, so every field arrives as a string (or not at all).
 */
export interface AttachmentUploadFields {
  projectId: string;
  confirmed: 'true' | 'false';
  internal: 'true' | 'false';
}

const flag = (value: unknown): 'true' | 'false' =>
  value === true || value === 'true' ? 'true' : 'false';

/** Throws an Error with a message for the staff member when a field is wrong. */
export function attachmentUploadFields(
  payload: Record<string, unknown>,
): AttachmentUploadFields {
  const projectId =
    typeof payload.projectId === 'string' ||
    typeof payload.projectId === 'number'
      ? String(payload.projectId).trim()
      : '';
  if (!/^[1-9]\d*$/.test(projectId)) {
    throw new Error('Choose a project.');
  }
  return {
    projectId,
    confirmed: flag(payload.confirmed),
    internal: flag(payload.internal),
  };
}
