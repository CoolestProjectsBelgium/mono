import {
  BadRequestException,
  Injectable,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import {
  Event,
  PresentationSlide,
  Project,
  Registration,
  User,
  UserProject,
} from '@coolestprojects/database';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { FloorplansOverviewDto } from '../dto/floorplans-overview.dto';
import { MailTemplateContextRequestDto } from '../dto/mail-template-context.dto';
import { PresentationAssetsOverviewDto } from '../dto/presentation-assets.dto';
import { MulterFile } from '../file-upload/multer-file.type';
import { FileUploadService } from '../file-upload/file-upload.service';
import {
  AdminAttachmentUploadDto,
  AdminAttachmentUploadResultDto,
} from '../dto/admin-attachment-upload.dto';
import {
  getFloorplanDir,
  resolveFloorplanFilePath,
  sanitizeFloorplanFilename,
} from '../eventguide/floorplan-path';
import {
  isProcessedSvgCorrupt,
  processVisioSvg,
} from '../eventguide/process-visio-svg';
import {
  buildLoginUrl,
  buildMailContext,
  PREVIEW_TOKEN,
  registrationAppUrl,
} from '../mailer/mail-context';
import {
  LOGIN_AS_TOKEN_TTL_SECONDS,
  TokensService,
} from '../tokens/tokens.service';
import { LoginAsLinkDto } from '../dto/login-as-link.dto';
import {
  getPresentationAssetsDir,
  getPresentationDir,
  resolvePresentationAssetFilePath,
  sanitizePresentationAssetFilename,
} from '../presentation/presentation-path';
import {
  PresentationService,
  SlideHtmlResult,
  SlideListResult,
} from '../presentation/presentation.service';
import { PreviewPresentationSlideDraftDto } from '../dto/presentation-preview.dto';

function slugifyFilename(originalName: string): string {
  const base = path.basename(originalName, path.extname(originalName));
  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return `${slug || 'floorplan'}.svg`;
}

/**
 * Admin image uploads (slide backgrounds, presentation assets) end up as a
 * `data:` URI inlined into slide HTML that a browser renders (headless
 * Chromium on the Pi, or the admin preview) — the extension just needs to
 * match what a browser can decode, not feh (the Pi's display client only
 * ever sees the PNG rendered from that HTML, never these source files).
 * Keyed by mimetype rather than trusting the client-supplied filename, so
 * the saved extension and actual content can never disagree.
 */
const BROWSER_IMAGE_MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
};

/** Re-uploading the same original name overwrites its asset, same as `slugifyFilename` does for floor plans. */
function slugifyAssetFilename(originalName: string, ext: string): string {
  const base = path.basename(originalName, path.extname(originalName));
  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return `${slug || 'asset'}.${ext}`;
}

/** Content types of the asset formats the upload accepts. */
const PRESENTATION_ASSET_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
};

@Injectable()
export class AdminService {
  constructor(
    @InjectModel(Event)
    private readonly eventModel: typeof Event,
    @InjectModel(Registration)
    private readonly registrationModel: typeof Registration,
    @InjectModel(User)
    private readonly userModel: typeof User,
    @InjectModel(UserProject)
    private readonly userProjectModel: typeof UserProject,
    @InjectModel(PresentationSlide)
    private readonly presentationSlideModel: typeof PresentationSlide,
    private readonly presentationService: PresentationService,
    @InjectModel(Project)
    private readonly projectModel: typeof Project,
    private readonly fileUploadService: FileUploadService,
    private readonly tokensService: TokensService,
  ) {}

  /**
   * "Log in as user" from the admin: a login link for a participant of the
   * staff member's event, the same link a login mail carries, but valid for
   * only a few minutes. Opening it logs the browser in as that user.
   */
  async createLoginAsLink(
    eventId: number,
    userId: number,
    staffEmail: string,
  ): Promise<LoginAsLinkDto> {
    const user = await this.userModel.findOne({
      where: { id: userId, eventId },
    });
    if (!user) {
      throw new NotFoundException('User not found in this event');
    }

    const token = this.tokensService.generateLoginAsToken(user.id, staffEmail);
    return {
      url: buildLoginUrl(registrationAppUrl(), user.language ?? 'nl', token),
      expiresAt: new Date(
        Date.now() + LOGIN_AS_TOKEN_TTL_SECONDS * 1000,
      ).toISOString(),
    };
  }

  /**
   * A staff upload from the admin's "Create new" attachment form. The project
   * must belong to the staff member's event, and the file must pass the same
   * event limits (type and size) as a participant's own upload. Stored like
   * a participant upload (file plus thumbnail on the API's disk).
   */
  async uploadAttachment(
    eventId: number,
    body: AdminAttachmentUploadDto,
    file: MulterFile | undefined,
  ): Promise<AdminAttachmentUploadResultDto> {
    if (!file?.buffer || file.buffer.length === 0) {
      throw new BadRequestException('No file uploaded');
    }

    const project = await this.projectModel.findOne({
      where: { id: Number(body.projectId), eventId, deletedAt: null },
      include: [Event],
    });
    if (!project) {
      throw new NotFoundException('Project not found in this event');
    }

    const { event } = project;
    if (file.size > event.maxFileSize) {
      throw new BadRequestException(
        `File too large. Max allowed is ${event.maxFileSize} bytes`,
      );
    }
    if (!event.allowedMimeTypes.includes(file.mimetype)) {
      throw new BadRequestException(
        `Invalid file type: ${file.mimetype}. Allowed: ${event.allowedMimeTypes.join(', ')}`,
      );
    }

    const attachment = await this.fileUploadService.storeAttachment(
      { eventId, eventFolderName: event.folderName, projectId: project.id },
      file,
      {
        confirmed: body.confirmed === 'true',
        internal: body.internal === 'true',
      },
    );
    return { id: attachment.id };
  }

  async listFloorplans(eventId: number): Promise<FloorplansOverviewDto> {
    const floorplanDir = getFloorplanDir();
    await mkdir(floorplanDir, { recursive: true });

    const event = await this.eventModel.findByPk(eventId, {
      attributes: ['floorplanPath'],
    });
    const activeFilename = event?.floorplanPath ?? null;

    const entries = await readdir(floorplanDir, { withFileTypes: true });
    const floorplans = await Promise.all(
      entries
        .filter(
          (entry) => entry.isFile() && sanitizeFloorplanFilename(entry.name),
        )
        .map(async (entry) => {
          const filePath = path.join(floorplanDir, entry.name);
          const fileStat = await stat(filePath);
          return {
            filename: entry.name,
            uploadedAt: fileStat.mtime.toISOString(),
            isActive: entry.name === activeFilename,
          };
        }),
    );

    floorplans.sort((left, right) =>
      right.uploadedAt.localeCompare(left.uploadedAt),
    );

    return {
      floorplans,
      activeFilename,
    };
  }

  async uploadFloorplan(
    eventId: number,
    file: MulterFile,
  ): Promise<FloorplansOverviewDto> {
    const svgContent = (file.buffer ?? Buffer.alloc(0)).toString('utf8');
    const originalName = file.originalname || 'floorplan.svg';

    if (!svgContent.trim().startsWith('<')) {
      throw new BadRequestException('Upload must be an SVG file');
    }
    if (isProcessedSvgCorrupt(svgContent)) {
      throw new BadRequestException(
        'This SVG looks corrupted. Upload the original Visio export, not a previously processed floor plan.',
      );
    }

    const processed = processVisioSvg(svgContent);
    if (processed.tableNumbers.length === 0) {
      throw new BadRequestException('No tables were detected in this SVG');
    }
    if (isProcessedSvgCorrupt(processed.processedSvg)) {
      throw new BadRequestException(
        'Floor plan processing failed: SVG structure was corrupted',
      );
    }

    const filename = slugifyFilename(originalName);
    const floorplanDir = getFloorplanDir();
    await mkdir(floorplanDir, { recursive: true });
    await writeFile(
      path.join(floorplanDir, filename),
      processed.processedSvg,
      'utf8',
    );
    await this.eventModel.update(
      { floorplanPath: filename },
      { where: { id: eventId } },
    );

    return this.listFloorplans(eventId);
  }

  async activateFloorplan(
    eventId: number,
    filename: string,
  ): Promise<FloorplansOverviewDto> {
    const safeFilename = sanitizeFloorplanFilename(filename);
    if (!safeFilename) {
      throw new BadRequestException('Invalid floor plan filename');
    }

    const filePath = resolveFloorplanFilePath(safeFilename);
    if (!filePath) {
      throw new NotFoundException('Floor plan file not found');
    }

    try {
      await stat(filePath);
    } catch {
      throw new NotFoundException('Floor plan file not found');
    }

    await this.eventModel.update(
      { floorplanPath: safeFilename },
      { where: { id: eventId } },
    );

    return this.listFloorplans(eventId);
  }

  /**
   * Floor plans are a shared pool (`UPLOAD_ROOT/floorplans/`, no per-event
   * subdir — see `getFloorplanDir`), not per-event like presentation assets,
   * so deleting one can't just check the currently-selected event: any
   * event (past or present) whose `floorplanPath` still points at this file
   * would lose its floor map. Blocked rather than silently orphaning that
   * reference.
   */
  async deleteFloorplan(
    eventId: number,
    filename: string,
  ): Promise<FloorplansOverviewDto> {
    const safeFilename = sanitizeFloorplanFilename(filename);
    if (!safeFilename) {
      throw new BadRequestException('Invalid floor plan filename');
    }

    const activeForEvent = await this.eventModel.count({
      where: { floorplanPath: safeFilename },
    });
    if (activeForEvent > 0) {
      throw new BadRequestException(
        'Cannot delete a floor plan that is active for an event',
      );
    }

    const filePath = resolveFloorplanFilePath(safeFilename);
    if (filePath) {
      try {
        await unlink(filePath);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw error;
        }
      }
    }

    return this.listFloorplans(eventId);
  }

  /**
   * Static art for a `dataSource: 'none'` presentation slide (e.g. a sponsor
   * backdrop) — a plain file under `UPLOAD_ROOT/presentations/<eventId>/`,
   * no `Attachment` row. No size limit —
   * gated by admin/super_admin auth (`MandatoryAdminCookieGuard`), not by
   * content restrictions the way the participant-facing attachment upload is.
   */
  async uploadPresentationSlideImage(
    eventId: number,
    slideId: number,
    file: MulterFile,
  ): Promise<void> {
    const slide = await this.presentationSlideModel.findOne({
      where: { id: slideId, eventId },
    });
    if (!slide) {
      throw new NotFoundException('Slide not found');
    }

    const ext = BROWSER_IMAGE_MIME_TO_EXT[file.mimetype];
    if (!ext) {
      throw new BadRequestException(`Unsupported image type: ${file.mimetype}`);
    }

    const buffer = file.buffer ?? Buffer.alloc(0);
    if (buffer.length === 0) {
      throw new BadRequestException('Invalid image content');
    }

    const filename = `slide-${slideId}-upload.${ext}`;
    const dir = getPresentationDir(eventId);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, filename), buffer);

    await slide.update({ imagePath: filename });
  }

  /**
   * Logos/art an admin uploads for reuse across slides (as opposed to a
   * single slide's own `imagePath`). Available to slide `body` templates
   * via the `assets` Handlebars context (see `PresentationService`).
   */
  async listPresentationAssets(
    eventId: number,
  ): Promise<PresentationAssetsOverviewDto> {
    const dir = getPresentationAssetsDir(eventId);
    await mkdir(dir, { recursive: true });

    const entries = await readdir(dir, { withFileTypes: true });
    const assets = await Promise.all(
      entries
        .filter(
          (entry) =>
            entry.isFile() && sanitizePresentationAssetFilename(entry.name),
        )
        .map(async (entry) => {
          const fileStat = await stat(path.join(dir, entry.name));
          return {
            filename: entry.name,
            uploadedAt: fileStat.mtime.toISOString(),
          };
        }),
    );

    assets.sort((left, right) =>
      right.uploadedAt.localeCompare(left.uploadedAt),
    );

    return { assets };
  }

  async uploadPresentationAsset(
    eventId: number,
    file: MulterFile,
  ): Promise<PresentationAssetsOverviewDto> {
    const ext = BROWSER_IMAGE_MIME_TO_EXT[file.mimetype];
    if (!ext) {
      throw new BadRequestException(`Unsupported image type: ${file.mimetype}`);
    }

    const buffer = file.buffer ?? Buffer.alloc(0);
    if (buffer.length === 0) {
      throw new BadRequestException('Invalid image content');
    }

    const filename = slugifyAssetFilename(file.originalname, ext);
    const dir = getPresentationAssetsDir(eventId);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, filename), buffer);

    return this.listPresentationAssets(eventId);
  }

  /**
   * One uploaded asset as a file, for the admin's thumbnails. Only the
   * formats the upload accepts are served, each with its own image type.
   */
  async getPresentationAssetFile(
    eventId: number,
    filename: string,
  ): Promise<StreamableFile> {
    const filePath = resolvePresentationAssetFilePath(eventId, filename);
    const type = filePath
      ? PRESENTATION_ASSET_TYPES[path.extname(filePath).slice(1).toLowerCase()]
      : undefined;
    if (!filePath || !type) {
      throw new BadRequestException('Invalid asset filename');
    }

    try {
      const fileStat = await stat(filePath);
      if (!fileStat.isFile()) {
        throw new NotFoundException('Asset not found');
      }
      return new StreamableFile(createReadStream(filePath), {
        type,
        length: fileStat.size,
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new NotFoundException('Asset not found');
      }
      throw error;
    }
  }

  async deletePresentationAsset(
    eventId: number,
    filename: string,
  ): Promise<PresentationAssetsOverviewDto> {
    const filePath = resolvePresentationAssetFilePath(eventId, filename);
    if (!filePath) {
      throw new BadRequestException('Invalid asset filename');
    }

    try {
      await unlink(filePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
    }

    return this.listPresentationAssets(eventId);
  }

  /**
   * Builds the same Handlebars context `MailerService` uses for a real send,
   * for previewing templates in the admin. `recordId` loads a specific
   * User/Registration; without it, the first one (by id) stands in — always
   * a real row, never a hand-rolled placeholder, so the preview reflects a
   * real Event too.
   *
   * There is no `eventId` parameter: an admin's currently selected event is
   * just a UI convenience with no bearing on which record can be previewed.
   * `buildMailContext` resolves the Event itself from the loaded record's
   * own `eventId` — a person's event can be over (or differ from whatever
   * the admin currently has selected) and mail must still render correctly
   * for it, same as a real send.
   */
  async getMailTemplateContext(
    body: MailTemplateContextRequestDto,
  ): Promise<Record<string, unknown>> {
    const kind = body.recordType;
    if (!kind) {
      throw new BadRequestException('recordType is required');
    }

    const Model = (
      kind === 'registration' ? this.registrationModel : this.userModel
    ) as typeof User;
    const person = await (body.recordId
      ? Model.findOne({ where: { id: body.recordId } })
      : Model.findOne({ order: [['id', 'ASC']] }));

    if (!person) {
      throw new NotFoundException(
        body.recordId
          ? 'Context record not found'
          : `No ${kind} record found to preview with`,
      );
    }

    const project =
      kind === 'user'
        ? await this.loadOwnedProject(person.eventId, person.id)
        : undefined;

    const { context } = await buildMailContext({
      person,
      token: PREVIEW_TOKEN,
      project,
    }).catch(() => {
      throw new NotFoundException('Event not found for this record');
    });

    return context;
  }

  private async loadOwnedProject(
    eventId: number,
    userId: number,
  ): Promise<{ id: number; name: string } | undefined> {
    const membership = await this.userProjectModel.findOne({
      where: { eventId, userId, deletedAt: null },
      include: [
        {
          model: Project,
          required: true,
          where: { deletedAt: null },
          attributes: ['id', 'name'],
        },
      ],
      order: [
        ['isOwner', 'DESC'],
        ['id', 'ASC'],
      ],
    });

    const project = membership?.project;
    return project ? { id: project.id, name: project.name } : undefined;
  }

  /**
   * Bridges for the AdminJS Presentation preview page: `PresentationController`'s
   * own routes are guarded by HTTP Basic auth for Pi devices, so the admin's
   * cookie session calls these instead — same service, different guard.
   */
  async listPresentationSlides(eventId: number): Promise<SlideListResult> {
    return this.presentationService.listSlides(eventId);
  }

  /** Canonical-resolution HTML for the admin carousel (scaled to fit there). */
  async getPresentationSlideHtml(
    eventId: number,
    key: string,
  ): Promise<SlideHtmlResult> {
    return this.presentationService.getSlideHtml(eventId, key);
  }

  async listPresentationPreviewProjects(
    eventId: number,
  ): Promise<{ id: number; name: string }[]> {
    return this.presentationService.listVisibleProjectOptions(eventId);
  }

  async previewPresentationSlideDraft(
    eventId: number,
    body: PreviewPresentationSlideDraftDto,
  ): Promise<{ html: string }> {
    const html = await this.presentationService.previewSlideDraft(
      eventId,
      body,
    );
    return { html };
  }
}
