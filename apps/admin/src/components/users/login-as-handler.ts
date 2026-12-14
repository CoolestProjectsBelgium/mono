import type { Log as LogModel } from '@coolestprojects/database';
import { NestApiClient } from '../../api/nest-api-client.js';
import { sequelize } from '../../database.js';
import type { AdminPageContext, AdminPageRequest } from '../../admin-types.js';
import { loginAsAuditEntry } from './login-as-audit.js';

const Log = sequelize.models.Log as typeof LogModel;

/** The parts of AdminJS's record-action context this handler uses. */
interface LoginAsContext extends AdminPageContext {
  record?: {
    params: Record<string, unknown>;
    toJSON(admin?: unknown): unknown;
  };
  resource: { id(): string };
}

export interface LoginAsLink {
  url: string;
  expiresAt: string;
}

function errorMessage(error: unknown): string {
  const axiosError = error as {
    response?: { data?: { message?: string | string[] } };
    message?: string;
  };
  const apiMessage = axiosError?.response?.data?.message;
  if (Array.isArray(apiMessage)) {
    return apiMessage.join(', ');
  }
  return apiMessage || axiosError?.message || 'Could not create the link.';
}

const text = (value: unknown): string | null =>
  typeof value === 'string' ? value : null;

/**
 * The User resource's "Log in as user" action. GET only shows the record.
 * POST asks the API (`POST /admin/users/:id/login-link`) for a login link
 * that works for a few minutes, records that in the audit log, and returns
 * the link for the staff member to open in a new tab. Opening it logs that
 * browser in to the registration app as the user, as the user's own login
 * mail would.
 */
export const loginAsUserHandler = async (
  request: AdminPageRequest,
  _response: unknown,
  context: LoginAsContext,
) => {
  const { record, currentAdmin } = context;
  if (!record) {
    throw new Error('User not found');
  }
  const recordJson = record.toJSON(currentAdmin);

  if (request.method?.toLowerCase() !== 'post') {
    return { record: recordJson };
  }

  const userId = Number(record.params.id);
  try {
    const api = await NestApiClient.fromExpressRequest(request);
    const link = (
      await api.post<LoginAsLink>(`/admin/users/${userId}/login-link`)
    ).data;

    await Log.create(
      loginAsAuditEntry({
        resourceId: context.resource.id(),
        adminId: currentAdmin?.id,
        userId,
        firstname: text(record.params.firstname),
        lastname: text(record.params.lastname),
        email: text(record.params.email),
        expiresAt: link.expiresAt,
      }),
    );

    return { record: recordJson, link };
  } catch (error) {
    return {
      record: recordJson,
      notice: { message: errorMessage(error), type: 'error' },
    };
  }
};
