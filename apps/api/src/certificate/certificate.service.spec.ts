import type { Mock } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/sequelize';
import {
  Award,
  Certificate,
  CertificateTemplate,
  Event,
  Project,
  User,
  UserProject,
} from '@coolestprojects/database';
import { CertificateService } from './certificate.service';

vi.mock('node:fs/promises', () => ({
  mkdir: vi.fn().mockResolvedValue(undefined),
  writeFile: vi.fn().mockResolvedValue(undefined),
  readFile: vi.fn().mockResolvedValue(Buffer.from('asset')),
  readdir: vi.fn().mockRejectedValue(new Error('ENOENT')),
  stat: vi.fn(),
  unlink: vi.fn().mockResolvedValue(undefined),
}));

describe('CertificateService', () => {
  let service: CertificateService;
  let eventFindByPk: Mock;
  let userProjectFindAll: Mock;
  let certificateFindAll: Mock;
  let certificateTemplateFindAll: Mock;
  let certificateTemplateFindOne: Mock;
  let awardFindAll: Mock;

  const event = { id: 1, eventTitle: 'Coolest Projects' };

  const membership = (overrides: Partial<Record<string, unknown>> = {}) => ({
    projectId: 1,
    userId: 1,
    isOwner: true,
    project: { name: 'Robot Dog' },
    user: { firstname: 'Ada', lastname: 'Lovelace', language: 'en' },
    ...overrides,
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    process.env.UPLOAD_ROOT = '/tmp/uploads';

    eventFindByPk = vi.fn().mockResolvedValue(event);
    userProjectFindAll = vi.fn().mockResolvedValue([membership()]);
    certificateFindAll = vi.fn().mockResolvedValue([]);
    certificateTemplateFindAll = vi
      .fn()
      .mockResolvedValue([
        { language: 'en', bodyHtml: '<p>{{participant.firstname}}</p>' },
      ]);
    certificateTemplateFindOne = vi.fn().mockResolvedValue({
      language: 'en',
      bodyHtml: '<p>{{participant.firstname}}</p>',
    });
    awardFindAll = vi.fn().mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CertificateService,
        {
          provide: getModelToken(Event),
          useValue: { findByPk: eventFindByPk },
        },
        { provide: getModelToken(Project), useValue: {} },
        { provide: getModelToken(User), useValue: {} },
        {
          provide: getModelToken(UserProject),
          useValue: { findAll: userProjectFindAll },
        },
        {
          provide: getModelToken(Certificate),
          useValue: { findAll: certificateFindAll },
        },
        {
          provide: getModelToken(CertificateTemplate),
          useValue: {
            findAll: certificateTemplateFindAll,
            findOne: certificateTemplateFindOne,
          },
        },
        { provide: getModelToken(Award), useValue: { findAll: awardFindAll } },
      ],
    }).compile();

    service = module.get<CertificateService>(CertificateService);
  });

  describe('listParticipantStatus', () => {
    it('reports hasTemplate: false when no template exists for the language', async () => {
      certificateTemplateFindAll.mockResolvedValue([]);

      const [status] = await service.listParticipantStatus(1);

      expect(status.hasTemplate).toBe(false);
    });

    it('reflects award-won status from the Award/VoteCategory join', async () => {
      awardFindAll.mockResolvedValue([
        {
          projectId: 1,
          categoryId: 5,
          text: 'Congratulations!',
          category: { name: 'Best design' },
        },
      ]);

      const [status] = await service.listParticipantStatus(1);

      expect(status.awardWon).toBe(true);
      expect(status.awardCategoryName).toBe('Best design');
      expect(status.hasTemplate).toBe(true);
    });
  });

  describe('getCertificatePrintHtml', () => {
    const pages = (html: string) =>
      [
        ...html.matchAll(
          /<section class="certificate-page">(.*?)<\/section>/gs,
        ),
      ].map((match) => match[1]);

    it('renders one A4-landscape page per participant, in hand-out order', async () => {
      userProjectFindAll.mockResolvedValue([
        membership({
          projectId: 2,
          userId: 3,
          isOwner: false,
          project: { name: 'Zebra Bot' },
          user: { firstname: 'Grace', lastname: 'Hopper', language: 'en' },
        }),
        membership({
          projectId: 2,
          userId: 4,
          project: { name: 'Zebra Bot' },
          user: { firstname: 'Alan', lastname: 'Turing', language: 'en' },
        }),
        membership(),
      ]);

      const html = await service.getCertificatePrintHtml(1);

      expect(pages(html)).toEqual([
        '<p>Ada</p>',
        '<p>Alan</p>',
        '<p>Grace</p>',
      ]);
      expect(html).toContain('size: A4 landscape');
      expect(html).toContain('print-color-adjust: exact');
      expect(html).toContain('<title>Certificates - Coolest Projects</title>');
      expect(html).toContain('class="print-hint"');
    });

    it('narrows to a single participant and names the page after them', async () => {
      userProjectFindAll.mockResolvedValue([
        membership(),
        membership({
          userId: 2,
          user: { firstname: 'Grace', lastname: 'Hopper', language: 'en' },
        }),
      ]);

      const html = await service.getCertificatePrintHtml(1, {
        projectId: 1,
        userId: 2,
      });

      expect(pages(html)).toEqual(['<p>Grace</p>']);
      expect(html).toContain(
        '<title>Certificate - Grace Hopper - Robot Dog</title>',
      );
    });

    it("filters by language and uses each language's own template", async () => {
      certificateTemplateFindAll.mockResolvedValue([
        { language: 'en', bodyHtml: '<p>EN {{participant.firstname}}</p>' },
        { language: 'nl', bodyHtml: '<p>NL {{participant.firstname}}</p>' },
      ]);
      userProjectFindAll.mockResolvedValue([
        membership(),
        membership({
          userId: 2,
          user: { firstname: 'Jan', lastname: 'Peeters', language: 'nl' },
        }),
      ]);

      expect(pages(await service.getCertificatePrintHtml(1))).toEqual([
        '<p>EN Ada</p>',
        '<p>NL Jan</p>',
      ]);
      expect(
        pages(await service.getCertificatePrintHtml(1, { language: 'nl' })),
      ).toEqual(['<p>NL Jan</p>']);
    });

    it('leaves out participants whose language has no template', async () => {
      userProjectFindAll.mockResolvedValue([
        membership(),
        membership({
          userId: 2,
          user: { firstname: 'Marie', lastname: 'Curie', language: 'fr' },
        }),
      ]);

      expect(pages(await service.getCertificatePrintHtml(1))).toEqual([
        '<p>Ada</p>',
      ]);
    });

    it('throws NotFoundException when nothing is printable', async () => {
      certificateTemplateFindAll.mockResolvedValue([]);
      await expect(service.getCertificatePrintHtml(1)).rejects.toThrow(
        'No certificate template',
      );

      await expect(
        service.getCertificatePrintHtml(1, { projectId: 999 }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('escapes the page title but leaves template HTML as authored', async () => {
      userProjectFindAll.mockResolvedValue([
        membership({ project: { name: '<b>Bots & Co</b>' } }),
      ]);

      const html = await service.getCertificatePrintHtml(1, {
        projectId: 1,
        userId: 1,
      });

      expect(html).toContain(
        '<title>Certificate - Ada Lovelace - &lt;b&gt;Bots &amp; Co&lt;/b&gt;</title>',
      );
      expect(pages(html)).toEqual(['<p>Ada</p>']);
    });
  });

  describe('previewCertificateDraft', () => {
    it('renders the caller-supplied text into the print document without writing anything', async () => {
      const { writeFile } = (await vi.importMock('node:fs/promises')) as {
        writeFile: Mock;
      };
      writeFile.mockClear();

      const html = await service.previewCertificateDraft(1, {
        projectId: 1,
        userId: 1,
        bodyHtml: '<p>{{certificate.text}}</p>',
        text: 'Draft text',
      });

      expect(html).toContain(
        '<section class="certificate-page"><p>Draft text</p></section>',
      );
      expect(html).not.toContain('class="print-hint"');
      expect(writeFile).not.toHaveBeenCalled();
    });

    it('throws NotFoundException for an unknown participant', async () => {
      await expect(
        service.previewCertificateDraft(1, {
          projectId: 1,
          userId: 999,
          bodyHtml: '<p>x</p>',
          text: 'x',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
