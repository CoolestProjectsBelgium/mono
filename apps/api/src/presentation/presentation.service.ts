import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import {
  Attachment,
  Event,
  EventTable,
  PresentationCheckin,
  PresentationSlide,
  Project,
} from '@coolestprojects/database';
import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import * as path from 'node:path';
import { parseTableNumber } from '../eventguide/parse-table-number';
import { eventguideLinks, resolveEventguideBaseUrl } from './eventguide-links';
import {
  getPresentationAssetsDir,
  getPresentationDir,
  sanitizePresentationAssetFilename,
} from './presentation-path';
import { compileSlideTemplate } from './presentation-template';
import {
  CANONICAL_RESOLUTION,
  PRESENTATION_RESOLUTIONS,
  PresentationResolution,
  resolvePresentationResolution,
} from './presentation-resolutions';

/** A visible project's raw, DB-only data — cheap to fetch, safe to hash directly (no file reads). */
interface ProjectRecord {
  id: number;
  name: string;
  description: string;
  language: string;
  tableName: string | null;
  tableNumber: number | null;
  attachmentFilePath: string | null;
}

type SlideData =
  | { kind: 'none' }
  | { kind: 'single'; records: ProjectRecord[] }
  | { kind: 'perRecord'; record: ProjectRecord };

interface SlideSpec {
  key: string;
  order: number;
  time: number;
  body: string;
  imagePath: string | null;
  data: SlideData;
}

export interface SlideSummary {
  key: string;
  order: number;
  time: number;
  hash: string;
}

export interface SlideListResult {
  slides: SlideSummary[];
  hash: string;
}

export interface SlideMeta {
  hash: string;
}

/**
 * A slide as a self-contained HTML document (images and fonts inlined as
 * `data:` URIs), laid out for the requested resolution. Devices render it to
 * an image themselves; the API no longer runs a browser.
 */
export interface SlideHtmlResult {
  html: string;
  hash: string;
}

@Injectable()
export class PresentationService {
  constructor(
    @InjectModel(Event)
    private readonly eventModel: typeof Event,
    @InjectModel(Project)
    private readonly projectModel: typeof Project,
    @InjectModel(PresentationSlide)
    private readonly presentationSlideModel: typeof PresentationSlide,
    @InjectModel(PresentationCheckin)
    private readonly presentationCheckinModel: typeof PresentationCheckin,
  ) {}

  /**
   * Called on every heartbeat from a Pi's `sync-deck.sh`. Upserted by
   * (accountId, ipAddress) rather than appended as a log: the fleet commonly
   * shares one Account, so IP is what actually distinguishes devices, and
   * staff only care about each device's *last* check-in, not history.
   */
  /**
   * One row per (account, IP, device name): Pis behind one venue NAT share an
   * IP, so the hostname `sync-deck.sh` sends tells them apart. Older scripts
   * send none (`''`), which keeps one row per IP.
   */
  async recordCheckin(
    accountId: number,
    ipAddress: string,
    deviceName = '',
  ): Promise<void> {
    await this.presentationCheckinModel.upsert({
      accountId,
      ipAddress,
      deviceName: deviceName.toLowerCase(),
      lastSeenAt: new Date(),
    });
  }

  /** The fixed list of resolutions a Pi may request a rendered slide at. */
  getAllowedResolutions(): readonly PresentationResolution[] {
    return PRESENTATION_RESOLUTIONS;
  }

  async listSlides(
    eventId: number,
    resolutionKey?: string,
  ): Promise<SlideListResult> {
    // Validates the key (400 on an unsupported value) even though the hash
    // itself does not depend on it — a device renders at its own size.
    resolvePresentationResolution(resolutionKey);
    const { specs, assetsFingerprint } = await this.loadDeckContext(eventId);

    const slides: SlideSummary[] = specs.map((spec) => ({
      key: spec.key,
      order: spec.order,
      time: spec.time,
      hash: this.hashSlide(spec, assetsFingerprint),
    }));

    const rollup = createHash('sha256')
      .update(slides.map((slide) => `${slide.key}:${slide.hash}`).join('|'))
      .digest('hex');

    return { slides, hash: rollup };
  }

  /** Hash lookup only — never builds the HTML. Backs the `HEAD` route. */
  async getSlideMeta(
    eventId: number,
    key: string,
    resolutionKey?: string,
  ): Promise<SlideMeta> {
    resolvePresentationResolution(resolutionKey);
    const { specs, assetsFingerprint } = await this.loadDeckContext(eventId);
    const spec = this.findSpec(specs, key);
    return { hash: this.hashSlide(spec, assetsFingerprint) };
  }

  /**
   * The slide as standalone HTML for `resolutionKey`. Built on demand (it is
   * Handlebars plus inlined images, no browser involved), so there is no
   * server-side render cache; `hash` lets the caller skip unchanged slides.
   */
  async getSlideHtml(
    eventId: number,
    key: string,
    resolutionKey?: string,
  ): Promise<SlideHtmlResult> {
    const resolution = resolvePresentationResolution(resolutionKey);
    const { common, specs, assetsFingerprint } =
      await this.loadDeckContext(eventId);
    const spec = this.findSpec(specs, key);

    return {
      html: await this.buildSlideHtml(eventId, common, spec, resolution),
      hash: this.hashSlide(spec, assetsFingerprint),
    };
  }

  private findSpec(specs: SlideSpec[], key: string): SlideSpec {
    const spec = specs.find((candidate) => candidate.key === key);
    if (!spec) {
      throw new NotFoundException('Slide not found');
    }
    return spec;
  }

  private hashSlide(spec: SlideSpec, assetsFingerprint: string): string {
    return createHash('sha256')
      .update(
        JSON.stringify({
          body: spec.body,
          imagePath: spec.imagePath,
          data: spec.data,
          assetsFingerprint,
          // Links in the slide (QR codes) change with the event guide's URL.
          eventguideUrl: resolveEventguideBaseUrl(),
        }),
      )
      .digest('hex');
  }

  /**
   * Renders a slide with a caller-supplied `body` instead of the saved one —
   * for the admin quick-edit preview. Uses the slide's real, saved
   * `dataSource`/`cardinality`/`imagePath` and real project data. Laid out
   * at the canonical 1920x1080; the admin page scales it to fit.
   */
  async previewSlideDraft(
    eventId: number,
    input: { slideId: number; body: string; projectId?: number },
  ): Promise<string> {
    const config = await this.presentationSlideModel.findOne({
      where: { id: input.slideId, eventId },
    });
    if (!config) {
      throw new NotFoundException('Slide not found');
    }

    const event = await this.loadEvent(eventId);
    const common = {
      ...this.buildCommonContext(event),
      assets: await this.loadAssetsContext(eventId),
    };

    let data: SlideData = { kind: 'none' };
    if (config.dataSource === 'projects') {
      const records = await this.loadVisibleProjects(eventId);
      if (config.cardinality === 'perRecord') {
        const record = input.projectId
          ? records.find((candidate) => candidate.id === input.projectId)
          : records[0];
        if (!record) {
          throw new NotFoundException(
            'No visible project available to preview with',
          );
        }
        data = { kind: 'perRecord', record };
      } else {
        data = { kind: 'single', records };
      }
    }

    const templateContext = await this.buildTemplateContext(
      common,
      data,
      eventId,
    );
    const backgroundDataUri = config.imagePath
      ? await this.toDataUri(
          path.join(getPresentationDir(eventId), config.imagePath),
        )
      : null;

    return this.compileSlideHtml(
      input.body,
      backgroundDataUri,
      templateContext,
      resolvePresentationResolution(),
    );
  }

  /** Visible-project options for the admin's perRecord preview picker. */
  async listVisibleProjectOptions(
    eventId: number,
  ): Promise<{ id: number; name: string }[]> {
    const records = await this.loadVisibleProjects(eventId);
    return records.map((record) => ({ id: record.id, name: record.name }));
  }

  private async loadEvent(eventId: number): Promise<Event> {
    const event = await this.eventModel.findByPk(eventId, {
      attributes: [
        'id',
        'eventTitle',
        'eventBeginDate',
        'eventEndDate',
        'registrationOpenDate',
        'registrationClosedDate',
        'projectClosedDate',
        'officialStartDate',
        'floorplanPath',
      ],
    });
    if (!event) {
      throw new NotFoundException('Event not found');
    }
    return event;
  }

  /**
   * Loads the event, its slide configs, and (if any config needs it) the
   * visible-projects data source once — pure DB reads, no rendering, no
   * file I/O, so this stays cheap enough to run on every list/meta/image
   * request without penalizing a Pi that's just checking for changes.
   */
  private async loadDeckContext(eventId: number): Promise<{
    event: Event;
    common: Record<string, unknown>;
    specs: SlideSpec[];
    assetsFingerprint: string;
  }> {
    const event = await this.loadEvent(eventId);
    const common = this.buildCommonContext(event);
    const assetsFingerprint = await this.loadAssetsFingerprint(eventId);
    const configs = await this.presentationSlideModel.findAll({
      where: { eventId },
      order: [
        ['order', 'ASC'],
        ['id', 'ASC'],
      ],
    });

    let projectRecords: ProjectRecord[] | null = null;
    const loadProjects = async (): Promise<ProjectRecord[]> => {
      if (!projectRecords) {
        projectRecords = await this.loadVisibleProjects(eventId);
      }
      return projectRecords;
    };

    const specs: SlideSpec[] = [];
    for (const config of configs) {
      if (config.dataSource === 'projects') {
        const records = await loadProjects();

        if (config.cardinality === 'perRecord') {
          for (const record of records) {
            specs.push({
              key: `slide-${config.id}-${record.id}`,
              order: config.order,
              time: config.time,
              body: config.body ?? '',
              imagePath: config.imagePath,
              data: { kind: 'perRecord', record },
            });
          }
        } else {
          specs.push({
            key: `slide-${config.id}`,
            order: config.order,
            time: config.time,
            body: config.body ?? '',
            imagePath: config.imagePath,
            data: { kind: 'single', records },
          });
        }
      } else {
        specs.push({
          key: `slide-${config.id}`,
          order: config.order,
          time: config.time,
          body: config.body ?? '',
          imagePath: config.imagePath,
          data: { kind: 'none' },
        });
      }
    }

    return { event, common, specs, assetsFingerprint };
  }

  /**
   * Visible-projects data source: only projects with a table assignment are
   * shown (no `EventTable` row → hidden from the deck entirely — `required:
   * true` is the visibility filter, deliberately the opposite of the event
   * guide's `required: false`). Image is just the first confirmed
   * attachment, no photo-consent gate (that's an event-guide-only rule).
   */
  private async loadVisibleProjects(eventId: number): Promise<ProjectRecord[]> {
    const projects = await this.projectModel.findAll({
      where: { eventId, deletedAt: null },
      include: [
        { model: EventTable, required: true },
        { model: Attachment, where: { confirmed: true }, required: false },
      ],
    });

    const records: ProjectRecord[] = projects.map((project) => {
      const tableName = project.table?.name ?? null;
      return {
        id: project.id,
        name: project.name,
        description: project.description,
        language: project.language,
        tableName,
        tableNumber: parseTableNumber(tableName),
        attachmentFilePath: project.attachments?.[0]?.filepath ?? null,
      };
    });

    records.sort((left, right) => {
      const leftTable = left.tableNumber ?? Number.MAX_SAFE_INTEGER;
      const rightTable = right.tableNumber ?? Number.MAX_SAFE_INTEGER;
      if (leftTable !== rightTable) {
        return leftTable - rightTable;
      }
      return left.name.localeCompare(right.name);
    });

    return records;
  }

  private buildCommonContext(event: Event): Record<string, unknown> {
    return {
      year: new Date(event.officialStartDate).getFullYear(),
      website: process.env.WEBSITE_URL || 'https://coolestprojects.be',
      event: {
        eventTitle: event.eventTitle,
        eventBeginDate: event.eventBeginDate,
        eventEndDate: event.eventEndDate,
        registrationOpenDate: event.registrationOpenDate,
        registrationClosedDate: event.registrationClosedDate,
        projectClosedDate: event.projectClosedDate,
        officialStartDate: event.officialStartDate,
        floorplanPath: event.floorplanPath,
      },
      // Event guide pages for this event, e.g. `{{qrcode eventguide.url}}`.
      eventguide: eventguideLinks(resolveEventguideBaseUrl(), event.id),
    };
  }

  /** The only step that reads files (images become data URIs); everything before it is DB reads. */
  private async buildSlideHtml(
    eventId: number,
    common: Record<string, unknown>,
    spec: SlideSpec,
    resolution: PresentationResolution,
  ): Promise<string> {
    const assets = await this.loadAssetsContext(eventId);
    const templateContext = await this.buildTemplateContext(
      { ...common, assets },
      spec.data,
      eventId,
    );
    const backgroundDataUri = spec.imagePath
      ? await this.toDataUri(
          path.join(getPresentationDir(eventId), spec.imagePath),
        )
      : null;

    return this.compileSlideHtml(
      spec.body,
      backgroundDataUri,
      templateContext,
      resolution,
    );
  }

  private async buildTemplateContext(
    common: Record<string, unknown>,
    data: SlideData,
    eventId: number,
  ): Promise<Record<string, unknown>> {
    if (data.kind === 'perRecord') {
      return {
        ...common,
        record: await this.projectRecordForTemplate(data.record, eventId),
      };
    }
    if (data.kind === 'single') {
      const records = await Promise.all(
        data.records.map((record) =>
          this.projectRecordForTemplate(record, eventId),
        ),
      );
      return { ...common, records };
    }
    return { ...common };
  }

  private async projectRecordForTemplate(
    record: ProjectRecord,
    eventId: number,
  ): Promise<Record<string, unknown>> {
    // The project in the event guide: its list entry opened, or its table
    // on the map, e.g. `{{qrcode record.eventguideUrl}}`.
    const links = eventguideLinks(
      resolveEventguideBaseUrl(),
      eventId,
      record.id,
    );
    return {
      id: record.id,
      name: record.name,
      description: record.description,
      language: record.language,
      tableName: record.tableName,
      tableNumber: record.tableNumber,
      thumbnailDataUri: record.attachmentFilePath
        ? await this.toDataUri(record.attachmentFilePath)
        : null,
      eventguideUrl: links.url,
      eventguideMapUrl: links.mapUrl,
    };
  }

  /**
   * Cheap stand-in for the assets folder's content on the hot list/meta poll
   * path: a hash of filenames + mtimes + sizes, not file contents, so a Pi
   * checking for changes doesn't pay for reading/base64-encoding every logo
   * on every poll. Only building a slide's HTML
   * (`buildSlideHtml`/`previewSlideDraft`) loads the real data URIs via
   * `loadAssetsContext`.
   */
  private async loadAssetsFingerprint(eventId: number): Promise<string> {
    let entries;
    try {
      entries = await readdir(getPresentationAssetsDir(eventId), {
        withFileTypes: true,
      });
    } catch {
      return 'none';
    }

    const stats = await Promise.all(
      entries
        .filter(
          (entry) =>
            entry.isFile() && sanitizePresentationAssetFilename(entry.name),
        )
        .map(async (entry) => {
          const fileStat = await stat(
            path.join(getPresentationAssetsDir(eventId), entry.name),
          );
          return `${entry.name}:${fileStat.mtimeMs}:${fileStat.size}`;
        }),
    );
    stats.sort();

    return createHash('sha256').update(stats.join('|')).digest('hex');
  }

  /**
   * Logos/art uploaded for the event (see `AdminService.listPresentationAssets`),
   * keyed by filename and pre-inlined as data URIs so a slide's Handlebars `body`
   * can reference one directly, e.g. `<img src="{{lookup assets 'logo.png'}}">`.
   * Only called on an actual render (cache miss or preview) — never on the
   * hot list/meta poll path, see `loadAssetsFingerprint`.
   */
  private async loadAssetsContext(
    eventId: number,
  ): Promise<Record<string, string>> {
    let entries;
    try {
      entries = await readdir(getPresentationAssetsDir(eventId), {
        withFileTypes: true,
      });
    } catch {
      return {};
    }

    const assets: Record<string, string> = {};
    for (const entry of entries) {
      if (!entry.isFile() || !sanitizePresentationAssetFilename(entry.name)) {
        continue;
      }
      const dataUri = await this.toDataUri(
        path.join(getPresentationAssetsDir(eventId), entry.name),
      );
      if (dataUri) {
        assets[entry.name] = dataUri;
      }
    }
    return assets;
  }

  /** Inlines a file as a data URI so the slide HTML is self-contained — the device renders it from a local file, offline. */
  private async toDataUri(filePath: string): Promise<string | null> {
    try {
      const buffer = await readFile(filePath);
      const ext = path.extname(filePath).slice(1).toLowerCase();
      const mime =
        ext === 'jpg' ? 'jpeg' : ext === 'svg' ? 'svg+xml' : ext || 'png';
      return `data:image/${mime};base64,${buffer.toString('base64')}`;
    } catch {
      return null;
    }
  }

  /**
   * Slide `body` is always authored (and every already-saved slide in the DB
   * was written) against the `CANONICAL_RESOLUTION` (1920x1080) coordinate
   * space — see `presentation-resolutions.ts`. Rendering at a different
   * `resolution` never touches that content: it wraps it in a container
   * fixed at the canonical size and uniformly `transform: scale()`s that
   * container to fit the real (target-sized) `<body>`/viewport, so admins
   * never need to author per-resolution content. The background image stays
   * on the outer, target-sized `<body>` — `background-size: cover` already
   * scales it correctly per resolution without the transform.
   */
  private compileSlideHtml(
    body: string,
    backgroundDataUri: string | null,
    context: Record<string, unknown>,
    resolution: PresentationResolution,
  ): string {
    const template = compileSlideTemplate(body);
    const contentHtml = template(context);
    const backgroundStyle = backgroundDataUri
      ? `background-image: url('${backgroundDataUri}'); background-size: cover; background-position: center;`
      : '';
    const scale = resolution.width / CANONICAL_RESOLUTION.width;

    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  body {
    margin: 0;
    width: ${resolution.width}px;
    height: ${resolution.height}px;
    overflow: hidden;
    font-family: Arial, sans-serif;
    ${backgroundStyle}
  }
  .presentation-canonical-canvas {
    width: ${CANONICAL_RESOLUTION.width}px;
    height: ${CANONICAL_RESOLUTION.height}px;
    transform-origin: top left;
    transform: scale(${scale});
  }
</style>
</head>
<body><div class="presentation-canonical-canvas">${contentHtml}</div></body>
</html>`;
  }
}
