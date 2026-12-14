import { NestApiClient } from '../../api/nest-api-client.js';
import type { AdminPageContext, AdminPageRequest } from '../../admin-types.js';

interface EventguideProjectsResponse {
  projects: { id: number }[];
}

export interface ArchivingPageData {
  eventId: number;
  projectCount: number;
  /**
   * The API's archive download (`<API_BASE_URL>/archiving/projects`). The
   * route lives on the API, not on this admin server, so the browser must be
   * sent there; it carries the same admin cookie the handlers forward.
   */
  downloadUrl: string;
}

export function archiveDownloadUrl(apiBaseUrl: string): string {
  return `${apiBaseUrl.replace(/\/+$/, '')}/archiving/projects`;
}

export const Handler = async (
  request: AdminPageRequest,
  _response: unknown,
  context: AdminPageContext,
): Promise<ArchivingPageData> => {
  const eventId = context.currentAdmin?.eventId;
  if (!eventId) {
    throw new Error('No event selected');
  }

  const api = await NestApiClient.fromExpressRequest(request);
  const response = await api.get<EventguideProjectsResponse>(
    `/eventguide/events/${eventId}/projects`,
  );

  return {
    eventId,
    projectCount: response.data.projects.length,
    downloadUrl: archiveDownloadUrl(process.env.API_BASE_URL!),
  };
};
