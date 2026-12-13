import { PresentationSlide as PresentationSlideModel } from '@coolestprojects/database';
import { sequelize } from '../../database.js';
import { NestApiClient } from '../../api/nest-api-client.js';
import {
  payloadString,
  type AdminPageContext,
  type AdminPageRequest,
} from '../../admin-types.js';

const PresentationSlide = sequelize.models
  .PresentationSlide as typeof PresentationSlideModel;

export interface PresentationSlideConfig {
  id: number;
  title: string;
  order: number;
  time: number;
  dataSource: string;
  cardinality: string;
  body: string;
  imagePath: string | null;
}

export interface DeckSlideSummary {
  key: string;
  order: number;
  time: number;
  hash: string;
}

export interface ProjectOption {
  id: number;
  name: string;
}

export interface PresentationPageData {
  configs: PresentationSlideConfig[];
  slides: DeckSlideSummary[];
  deckHash: string;
  projectOptions?: ProjectOption[];
  /** Draft preview: the slide as HTML at the canonical 1920x1080. */
  previewHtml?: string;
  /** Carousel: one saved slide as HTML at the canonical 1920x1080. */
  slideHtml?: { key: string; hash: string; html: string };
}

async function listConfigs(
  eventId: number,
): Promise<PresentationSlideConfig[]> {
  const rows = await PresentationSlide.findAll({
    where: { eventId },
    order: [
      ['order', 'ASC'],
      ['id', 'ASC'],
    ],
  });

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    order: row.order,
    time: row.time,
    dataSource: row.dataSource,
    cardinality: row.cardinality,
    body: row.body ?? '',
    imagePath: row.imagePath,
  }));
}

async function loadDeck(
  api: NestApiClient,
): Promise<{ slides: DeckSlideSummary[]; deckHash: string }> {
  const response = await api.get<{
    slides: DeckSlideSummary[];
    hash: string;
  }>('/admin/presentation-slides/preview');

  return { slides: response.data.slides, deckHash: response.data.hash };
}

export const Handler = async (
  request: AdminPageRequest,
  _response: unknown,
  context: AdminPageContext,
): Promise<PresentationPageData> => {
  const eventId = context.currentAdmin?.eventId;
  if (!eventId) {
    throw new Error('No event selected');
  }

  const configs = await listConfigs(eventId);
  const api = await NestApiClient.fromExpressRequest(request);

  if (request.method?.toLowerCase() === 'post') {
    const payload = request.payload ?? {};
    const action = payloadString(payload.action);

    if (action === 'load-projects') {
      const response = await api.get<ProjectOption[]>(
        '/admin/presentation-slides/preview/projects',
      );
      const { slides, deckHash } = await loadDeck(api);
      return { configs, slides, deckHash, projectOptions: response.data };
    }

    // The browser cannot frame the API's HTML (frame-ancestors), so the
    // carousel asks for one slide at a time and shows it via srcdoc.
    if (action === 'slide-html') {
      const key = payloadString(payload.key);
      if (!key) {
        throw new Error('A slide key is required');
      }
      const response = await api.get<{ html: string; hash: string }>(
        `/admin/presentation-slides/preview/${encodeURIComponent(key)}/html`,
      );
      return {
        configs,
        slides: [],
        deckHash: '',
        slideHtml: { key, ...response.data },
      };
    }

    if (action === 'preview') {
      const slideId = Number(payload.slideId);
      if (!Number.isInteger(slideId)) {
        throw new Error('A slide must be selected');
      }
      const body = payloadString(payload.body);
      const projectId = payload.projectId
        ? Number(payload.projectId)
        : undefined;

      const response = await api.post<{ html: string }>(
        '/admin/presentation-slides/preview/draft',
        {
          slideId,
          body,
          projectId,
        },
      );
      const { slides, deckHash } = await loadDeck(api);
      return {
        configs,
        slides,
        deckHash,
        previewHtml: response.data.html,
      };
    }

    throw new Error(`Unknown action: ${action}`);
  }

  const { slides, deckHash } = await loadDeck(api);
  return { configs, slides, deckHash };
};
