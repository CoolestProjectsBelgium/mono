import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import {
  Award,
  Certificate,
  CertificateTemplate,
  Event,
  Project,
  User,
  UserProject,
  VoteCategory,
} from '@coolestprojects/database';
import { Op } from 'sequelize';
import * as Handlebars from 'handlebars';
import {
  mkdir,
  readdir,
  readFile,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import * as path from 'node:path';
import { MulterFile } from '../file-upload/multer-file.type';
import {
  CertificateAssetsOverviewDto,
  ParticipantCertificateStatusDto,
} from '../dto/certificate.dto';
import {
  getCertificateAssetsDir,
  resolveCertificateAssetFilePath,
  sanitizeCertificateAssetFilename,
} from './certificate-path';

/**
 * Admin logo/seal/signature uploads end up as a `data:` URI inlined into
 * the certificate print page — the extension just needs to match what a
 * browser can decode. Keyed by mimetype rather than trusting the
 * client-supplied filename, so the saved extension and actual content can
 * never disagree. Mirrors the identical map in `admin.service.ts` for
 * presentation assets.
 */
const BROWSER_IMAGE_MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
};

/** Re-uploading the same original name overwrites its asset. */
function slugifyAssetFilename(originalName: string, ext: string): string {
  const base = path.basename(originalName, path.extname(originalName));
  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return `${slug || 'asset'}.${ext}`;
}

/** A participant's raw, DB-only data — cheap to fetch, safe to hash directly (no file reads). */
interface ParticipantRecord {
  projectId: number;
  projectName: string;
  userId: number;
  firstname: string;
  lastname: string;
  language: string;
  isOwner: boolean;
  certificateText: string;
  awardWon: boolean;
  awardCategoryName: string | null;
}

export interface CertificatePrintFilter {
  projectId?: number;
  userId?: number;
  language?: string;
}

/** Project by project, owner first, then by name — the order staff hand them out in. */
function compareParticipants(
  left: ParticipantRecord,
  right: ParticipantRecord,
): number {
  return (
    left.projectName.localeCompare(right.projectName) ||
    left.projectId - right.projectId ||
    Number(right.isOwner) - Number(left.isOwner) ||
    left.lastname.localeCompare(right.lastname) ||
    left.firstname.localeCompare(right.firstname)
  );
}

/** Also the browser's default file name for "Save as PDF". */
function certificateTitle(participant: ParticipantRecord): string {
  const name = `${participant.firstname} ${participant.lastname}`.trim();
  return `Certificate - ${name} - ${participant.projectName}`;
}

/**
 * Wraps rendered certificate bodies in a print document: one A4-landscape
 * page each, margin 0 — the page setup server-side Chrome used
 * (`format: 'A4', landscape: true, printBackground: true`). Each page is a
 * fixed 297x210mm box that clips overflow, so a long text can never spill a
 * certificate onto a second sheet. On screen the pages are laid out like
 * sheets, with a short hint that is hidden when printing.
 */
export function buildCertificateDocument(
  title: string,
  pages: string[],
  options: { printHint: boolean },
): string {
  const hint = options.printHint
    ? `<p class="print-hint">${pages.length} certificate${pages.length === 1 ? '' : 's'}.
Print with your browser (Ctrl+P / &#8984;P) and choose <strong>Save as PDF</strong>:
paper <strong>A4 landscape</strong>, margins <strong>none</strong>, scale <strong>100%</strong>,
<strong>background graphics</strong> on. Chrome or Edge give the most faithful result.</p>
`
    : '';
  const body = pages
    .map((page) => `<section class="certificate-page">${page}</section>`)
    .join('\n');

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>${Handlebars.escapeExpression(title)}</title>
<style>
  @page {
    size: A4 landscape;
    margin: 0;
  }
  html,
  body {
    margin: 0;
    padding: 0;
  }
  body {
    font-family: Arial, sans-serif;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .certificate-page {
    position: relative;
    box-sizing: border-box;
    width: 297mm;
    height: 210mm;
    overflow: hidden;
    break-after: page;
    page-break-after: always;
  }
  .certificate-page:last-of-type {
    break-after: auto;
    page-break-after: auto;
  }
  @media screen {
    body {
      background: #e5e7eb;
      padding: 16px 0;
    }
    .certificate-page {
      margin: 0 auto 16px;
      background: #fff;
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
    }
    .print-hint {
      max-width: 297mm;
      margin: 0 auto 16px;
      font-size: 14px;
      line-height: 1.5;
      color: #1f2937;
    }
  }
  @media print {
    .print-hint {
      display: none;
    }
  }
</style>
</head>
<body>
${hint}${body}
</body>
</html>`;
}

@Injectable()
export class CertificateService {
  constructor(
    @InjectModel(Event)
    private readonly eventModel: typeof Event,
    @InjectModel(Project)
    private readonly projectModel: typeof Project,
    @InjectModel(User)
    private readonly userModel: typeof User,
    @InjectModel(UserProject)
    private readonly userProjectModel: typeof UserProject,
    @InjectModel(Certificate)
    private readonly certificateModel: typeof Certificate,
    @InjectModel(CertificateTemplate)
    private readonly certificateTemplateModel: typeof CertificateTemplate,
    @InjectModel(Award)
    private readonly awardModel: typeof Award,
  ) {}

  async listParticipantStatus(
    eventId: number,
  ): Promise<ParticipantCertificateStatusDto[]> {
    const participants = await this.loadParticipants(eventId);
    const templatesByLanguage = await this.loadTemplatesByLanguage(eventId);

    return participants.map((participant) => ({
      userId: participant.userId,
      projectId: participant.projectId,
      userName: `${participant.firstname} ${participant.lastname}`.trim(),
      projectName: participant.projectName,
      isOwner: participant.isOwner,
      language: participant.language,
      certificateText: participant.certificateText,
      awardWon: participant.awardWon,
      awardCategoryName: participant.awardCategoryName,
      hasTemplate: templatesByLanguage.has(participant.language),
    }));
  }

  /**
   * Renders a certificate with caller-supplied `bodyHtml`/`text` instead of
   * the saved ones — for the admin quick-edit preview. Returns the same
   * document the print page would, so the preview matches the printout.
   */
  async previewCertificateDraft(
    eventId: number,
    input: {
      projectId: number;
      userId: number;
      bodyHtml: string;
      text: string;
    },
  ): Promise<string> {
    const event = await this.loadEvent(eventId);
    const participant = await this.findParticipant(
      eventId,
      input.projectId,
      input.userId,
    );
    const assets = await this.loadAssetsContext(eventId);
    const context = this.buildCertificateContext(
      event,
      { ...participant, certificateText: input.text },
      assets,
    );
    return buildCertificateDocument(
      certificateTitle(participant),
      [this.renderCertificateBody(input.bodyHtml, context)],
      { printHint: false },
    );
  }

  /**
   * One printable HTML document holding a page per certificate: the browser's
   * "Print → Save as PDF" turns it into the PDF that server-side Chrome used to
   * produce. With no filter it covers every participant of the event; each
   * filter narrows it (a single participant is `projectId` + `userId`).
   * Participants whose language has no template are left out.
   */
  async getCertificatePrintHtml(
    eventId: number,
    filter: CertificatePrintFilter = {},
  ): Promise<string> {
    const event = await this.loadEvent(eventId);
    const templatesByLanguage = await this.loadTemplatesByLanguage(eventId);
    const participants = (await this.loadParticipants(eventId))
      .filter(
        (participant) =>
          (filter.projectId === undefined ||
            participant.projectId === filter.projectId) &&
          (filter.userId === undefined ||
            participant.userId === filter.userId) &&
          (filter.language === undefined ||
            participant.language === filter.language),
      )
      .sort(compareParticipants);

    const printable = participants.filter((participant) =>
      templatesByLanguage.has(participant.language),
    );
    if (printable.length === 0) {
      throw new NotFoundException(
        participants.length === 0
          ? 'No participants match this selection'
          : "No certificate template for the selected participants' language",
      );
    }

    const assets = await this.loadAssetsContext(eventId);
    const pages = printable.map((participant) =>
      this.renderCertificateBody(
        templatesByLanguage.get(participant.language)!.bodyHtml,
        this.buildCertificateContext(event, participant, assets),
      ),
    );

    const title =
      printable.length === 1
        ? certificateTitle(printable[0])
        : `Certificates - ${event.eventTitle}`;
    return buildCertificateDocument(title, pages, { printHint: true });
  }

  async listCertificateAssets(
    eventId: number,
  ): Promise<CertificateAssetsOverviewDto> {
    const dir = getCertificateAssetsDir(eventId);
    await mkdir(dir, { recursive: true });

    const entries = await readdir(dir, { withFileTypes: true });
    const assets = await Promise.all(
      entries
        .filter(
          (entry) =>
            entry.isFile() && sanitizeCertificateAssetFilename(entry.name),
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

  async uploadCertificateAsset(
    eventId: number,
    file: MulterFile,
  ): Promise<CertificateAssetsOverviewDto> {
    const ext = BROWSER_IMAGE_MIME_TO_EXT[file.mimetype];
    if (!ext) {
      throw new BadRequestException(`Unsupported image type: ${file.mimetype}`);
    }

    const buffer = file.buffer ?? Buffer.alloc(0);
    if (buffer.length === 0) {
      throw new BadRequestException('Invalid image content');
    }

    const filename = slugifyAssetFilename(file.originalname, ext);
    const dir = getCertificateAssetsDir(eventId);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, filename), buffer);

    return this.listCertificateAssets(eventId);
  }

  async deleteCertificateAsset(
    eventId: number,
    filename: string,
  ): Promise<CertificateAssetsOverviewDto> {
    const filePath = resolveCertificateAssetFilePath(eventId, filename);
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

    return this.listCertificateAssets(eventId);
  }

  private participantKey(projectId: number, userId: number): string {
    return `${projectId}-${userId}`;
  }

  private async loadEvent(eventId: number): Promise<Event> {
    const event = await this.eventModel.findByPk(eventId, {
      attributes: ['id', 'eventTitle'],
    });
    if (!event) {
      throw new NotFoundException('Event not found');
    }
    return event;
  }

  private async loadTemplate(
    eventId: number,
    language: string,
  ): Promise<CertificateTemplate | null> {
    return this.certificateTemplateModel.findOne({
      where: { eventId, language },
    });
  }

  private async loadTemplatesByLanguage(
    eventId: number,
  ): Promise<Map<string, CertificateTemplate>> {
    const templates = await this.certificateTemplateModel.findAll({
      where: { eventId },
    });
    return new Map(templates.map((template) => [template.language, template]));
  }

  private async findParticipant(
    eventId: number,
    projectId: number,
    userId: number,
  ): Promise<ParticipantRecord> {
    const participants = await this.loadParticipants(eventId);
    const participant = participants.find(
      (candidate) =>
        candidate.projectId === projectId && candidate.userId === userId,
    );
    if (!participant) {
      throw new NotFoundException('Participant not found');
    }
    return participant;
  }

  /**
   * Every participant (project + user, via `UserProject`) for the event,
   * joined with that project's certificate text (falling back to the
   * project's award text if no `Certificate` row has been created/edited
   * yet) and award-won status.
   */
  private async loadParticipants(
    eventId: number,
  ): Promise<ParticipantRecord[]> {
    const memberships = await this.userProjectModel.findAll({
      where: { eventId, deletedAt: null, userId: { [Op.ne]: null } },
      include: [
        {
          model: this.projectModel,
          where: { deletedAt: null },
          required: true,
        },
        { model: this.userModel, required: true },
      ],
    });

    const projectIds = [...new Set(memberships.map((m) => m.projectId))];

    const certificates = projectIds.length
      ? await this.certificateModel.findAll({
          where: { eventId, projectId: { [Op.in]: projectIds } },
        })
      : [];
    const certificateByProject = new Map(
      certificates.map((certificate) => [certificate.projectId, certificate]),
    );

    const awards = projectIds.length
      ? await this.awardModel.findAll({
          where: { eventId, projectId: { [Op.in]: projectIds } },
          include: [VoteCategory],
        })
      : [];
    const awardByProject = new Map(
      awards.map((award) => [award.projectId, award]),
    );

    return memberships.map((membership) => {
      const award = awardByProject.get(membership.projectId) ?? null;
      const certificate = certificateByProject.get(membership.projectId);
      return {
        projectId: membership.projectId,
        projectName: membership.project.name,
        userId: membership.userId,
        firstname: membership.user.firstname,
        lastname: membership.user.lastname,
        language: membership.user.language ?? 'en',
        isOwner: membership.isOwner,
        certificateText: certificate?.text ?? award?.text?.toString() ?? '',
        awardWon: Boolean(award?.categoryId),
        awardCategoryName: award?.category?.name ?? null,
      };
    });
  }

  private buildCertificateContext(
    event: Event,
    participant: ParticipantRecord,
    assets: Record<string, string>,
  ): Record<string, unknown> {
    return {
      event: { eventTitle: event.eventTitle },
      project: { id: participant.projectId, name: participant.projectName },
      participant: {
        firstname: participant.firstname,
        lastname: participant.lastname,
        isOwner: participant.isOwner,
        language: participant.language,
      },
      certificate: { text: participant.certificateText },
      award: {
        won: participant.awardWon,
        categoryName: participant.awardCategoryName,
      },
      assets,
    };
  }

  private renderCertificateBody(
    bodyHtml: string,
    context: Record<string, unknown>,
  ): string {
    return Handlebars.compile(bodyHtml, { noEscape: true })(context);
  }

  /** Logos/seals/signatures uploaded for the event, inlined as data URIs so the print page is fully self-contained. */
  private async loadAssetsContext(
    eventId: number,
  ): Promise<Record<string, string>> {
    const assets: Record<string, string> = {};
    let entries;
    try {
      entries = await readdir(getCertificateAssetsDir(eventId), {
        withFileTypes: true,
      });
    } catch {
      return assets;
    }

    for (const entry of entries) {
      if (!entry.isFile() || !sanitizeCertificateAssetFilename(entry.name)) {
        continue;
      }
      const dataUri = await this.toDataUri(
        path.join(getCertificateAssetsDir(eventId), entry.name),
      );
      if (dataUri) {
        assets[entry.name] = dataUri;
      }
    }
    return assets;
  }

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
}
