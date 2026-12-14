import { createReadStream } from 'node:fs';
import FormData from 'form-data';
import type { Project as ProjectModel } from '@coolestprojects/database';
import { NestApiClient } from '../../api/nest-api-client.js';
import { sequelize } from '../../database.js';
import type { AdminPageContext, AdminPageRequest } from '../../admin-types.js';
import { attachmentUploadFields } from './upload-fields.js';

const Project = sequelize.models.Project as typeof ProjectModel;

/** What express-formidable leaves in the payload for an uploaded file. */
interface FormidableFile {
  path: string;
  name: string | null;
  type: string | null;
}

/** The parts of AdminJS's action context this handler uses. */
interface AttachmentActionContext extends AdminPageContext {
  resource: {
    id(): string;
    findOne(id: string): Promise<{ toJSON(admin?: unknown): unknown } | null>;
  };
  h: {
    recordActionUrl(options: {
      resourceId: string;
      recordId: string;
      actionName: string;
    }): string;
  };
}

export interface AttachmentProjectOption {
  id: number;
  name: string;
}

export interface AttachmentUploadFormData {
  projects: AttachmentProjectOption[];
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
  return apiMessage || axiosError?.message || 'Upload failed.';
}

/**
 * The Attachment resource's "Create new" action. GET lists the projects of
 * the staff member's event for the form. POST sends the uploaded file to the
 * API (`POST /admin/attachments`), which stores it with a thumbnail on the
 * API server, as for a participant's upload: the admin never writes
 * UPLOAD_ROOT itself (see docs/architecture.md). Then it opens the new
 * attachment.
 */
export const attachmentNewHandler = async (
  request: AdminPageRequest,
  _response: unknown,
  context: AttachmentActionContext,
) => {
  const eventId = context.currentAdmin?.eventId;
  if (!eventId) {
    throw new Error('No event selected');
  }

  if (request.method?.toLowerCase() !== 'post') {
    const projects = await Project.findAll({
      where: { eventId, deletedAt: null },
      attributes: ['id', 'name'],
      order: [['name', 'ASC']],
    });
    const formData: AttachmentUploadFormData = {
      projects: projects.map((project) => ({
        id: project.id,
        name: project.name || `Project ${project.id}`,
      })),
    };
    return formData;
  }

  try {
    const payload = request.payload ?? {};
    const fields = attachmentUploadFields(payload);
    const file = payload.file as FormidableFile | undefined;
    if (!file?.path) {
      throw new Error('Choose a file to upload.');
    }

    const form = new FormData();
    form.append('projectId', fields.projectId);
    form.append('confirmed', fields.confirmed);
    form.append('internal', fields.internal);
    form.append('file', createReadStream(file.path), {
      filename: file.name || 'upload',
      contentType: file.type || 'application/octet-stream',
    });

    const api = await NestApiClient.fromExpressRequest(request);
    const { id } = (
      await api.postForm<{ id: number }>('/admin/attachments', form)
    ).data;

    const resourceId = context.resource.id();
    const record = await context.resource.findOne(String(id));
    return {
      // Returned so the audit log (loggerFeature) records the new row.
      record: record?.toJSON(context.currentAdmin),
      redirectUrl: context.h.recordActionUrl({
        resourceId,
        recordId: String(id),
        actionName: 'show',
      }),
      notice: { message: 'Attachment uploaded.', type: 'success' },
    };
  } catch (error) {
    return { notice: { message: errorMessage(error), type: 'error' } };
  }
};
