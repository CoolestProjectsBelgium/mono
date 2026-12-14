/** The audit-log action name for "Log in as user". */
export const LOGIN_AS_ACTION = 'loginAsUser';

/** `Log.recordTitle` is a STRING(128) column. */
const TITLE_MAX = 128;

export interface LoginAsAuditInput {
  resourceId: string;
  adminId: number | string | undefined;
  userId: number;
  firstname?: string | null;
  lastname?: string | null;
  email?: string | null;
  expiresAt: string;
}

/**
 * The `Logs` row (the AdminJS audit log) recording that a staff member
 * created a "Log in as user" link. Throws without a staff id: the row needs
 * one, and the link must not be handed out unrecorded.
 */
export function loginAsAuditEntry(input: LoginAsAuditInput) {
  const accountId = Number(input.adminId);
  if (!Number.isInteger(accountId) || accountId <= 0) {
    throw new Error('Unknown staff account: the login link was not created.');
  }
  const name = [input.firstname, input.lastname]
    .filter((part) => part && part.trim())
    .join(' ');
  const title = [name, input.email ? `<${input.email}>` : '']
    .filter(Boolean)
    .join(' ');
  return {
    action: LOGIN_AS_ACTION,
    resource: input.resourceId,
    accountId,
    recordId: input.userId,
    recordTitle: (title || `User ${input.userId}`).slice(0, TITLE_MAX),
    difference: { loginLinkExpiresAt: input.expiresAt },
  };
}
