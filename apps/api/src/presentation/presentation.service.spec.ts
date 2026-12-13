import type { Mock } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/sequelize';
import {
  Attachment,
  Event,
  PresentationCheckin,
  PresentationSlide,
  Project,
} from '@coolestprojects/database';
import { PresentationService } from './presentation.service';

vi.mock('node:fs/promises', () => ({
  readFile: vi.fn().mockResolvedValue(Buffer.from('image-bytes')),
  readdir: vi.fn().mockRejectedValue(new Error('ENOENT')),
  stat: vi.fn(),
}));

describe('PresentationService', () => {
  let service: PresentationService;
  let eventFindByPk: Mock;
  let projectFindAll: Mock;
  let presentationSlideFindAll: Mock;
  let presentationSlideFindOne: Mock;
  let presentationCheckinUpsert: Mock;

  const event = {
    id: 1,
    eventTitle: 'Coolest Projects',
    eventBeginDate: new Date('2026-06-01'),
    eventEndDate: new Date('2026-06-02'),
    registrationOpenDate: new Date('2026-01-01'),
    registrationClosedDate: new Date('2026-05-01'),
    projectClosedDate: new Date('2026-05-15'),
    officialStartDate: new Date('2026-06-01'),
    floorplanPath: 'zaal.svg',
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    process.env.UPLOAD_ROOT = '/tmp/uploads';

    eventFindByPk = vi.fn().mockResolvedValue(event);
    projectFindAll = vi.fn().mockResolvedValue([]);
    presentationSlideFindAll = vi.fn().mockResolvedValue([]);
    presentationSlideFindOne = vi.fn().mockResolvedValue(null);
    presentationCheckinUpsert = vi.fn().mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PresentationService,
        {
          provide: getModelToken(Event),
          useValue: { findByPk: eventFindByPk },
        },
        {
          provide: getModelToken(Project),
          useValue: { findAll: projectFindAll },
        },
        { provide: getModelToken(Attachment), useValue: {} },
        {
          provide: getModelToken(PresentationSlide),
          useValue: {
            findAll: presentationSlideFindAll,
            findOne: presentationSlideFindOne,
          },
        },
        {
          provide: getModelToken(PresentationCheckin),
          useValue: { upsert: presentationCheckinUpsert },
        },
      ],
    }).compile();

    service = module.get<PresentationService>(PresentationService);
  });

  function tabledProject(overrides: Partial<Record<string, unknown>> = {}) {
    return {
      id: 1,
      name: 'Robot Dog',
      description: 'A dog that is also a robot',
      language: 'en',
      table: { name: 'Tafel_5' },
      attachments: [],
      ...overrides,
    };
  }

  describe('listSlides', () => {
    it('throws when the event does not exist', async () => {
      eventFindByPk.mockResolvedValue(null);

      await expect(service.listSlides(999)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('expands a perRecord/projects config into one slide per visible project, in table order', async () => {
      presentationSlideFindAll.mockResolvedValue([
        {
          id: 10,
          order: 0,
          time: 20,
          dataSource: 'projects',
          cardinality: 'perRecord',
          body: '{{record.name}}',
          imagePath: null,
        },
      ]);
      projectFindAll.mockResolvedValue([
        tabledProject({ id: 2, name: 'B project', table: { name: 'Tafel_9' } }),
        tabledProject({ id: 1, name: 'A project', table: { name: 'Tafel_3' } }),
      ]);

      const { slides } = await service.listSlides(1);

      expect(slides.map((slide) => slide.key)).toEqual([
        'slide-10-1',
        'slide-10-2',
      ]);
    });

    it('excludes projects with no table assignment entirely', async () => {
      presentationSlideFindAll.mockResolvedValue([
        {
          id: 10,
          order: 0,
          time: 20,
          dataSource: 'projects',
          cardinality: 'perRecord',
          body: 'x',
          imagePath: null,
        },
      ]);
      projectFindAll.mockResolvedValue([tabledProject({ id: 1 })]);

      await service.listSlides(1);

      // The visibility filter is a query-level `required: true` include —
      // confirm the query actually asks for it, not just that a JS filter
      // happens to hide untabled projects afterwards.
      expect(projectFindAll).toHaveBeenCalledWith(
        expect.objectContaining({
          include: expect.arrayContaining([
            expect.objectContaining({ required: true }),
          ]),
        }),
      );
    });

    it('produces exactly one overview slide for a single/projects config, regardless of project count', async () => {
      presentationSlideFindAll.mockResolvedValue([
        {
          id: 11,
          order: 0,
          time: 20,
          dataSource: 'projects',
          cardinality: 'single',
          body: 'overview',
          imagePath: null,
        },
      ]);
      projectFindAll.mockResolvedValue([
        tabledProject({ id: 1 }),
        tabledProject({ id: 2 }),
      ]);

      const { slides } = await service.listSlides(1);

      expect(slides).toHaveLength(1);
      expect(slides[0].key).toBe('slide-11');
    });

    it('produces one slide for a none-sourced (custom/static) config', async () => {
      presentationSlideFindAll.mockResolvedValue([
        {
          id: 12,
          order: 0,
          time: 10,
          dataSource: 'none',
          cardinality: 'single',
          body: '<h1>Sponsor</h1>',
          imagePath: null,
        },
      ]);

      const { slides } = await service.listSlides(1);

      expect(slides).toEqual([
        expect.objectContaining({ key: 'slide-12', order: 0, time: 10 }),
      ]);
      expect(projectFindAll).not.toHaveBeenCalled();
    });

    it('keeps the same hash across calls when nothing changed, and changes it when the body changes', async () => {
      const config = {
        id: 12,
        order: 0,
        time: 10,
        dataSource: 'none',
        cardinality: 'single',
        body: '<h1>v1</h1>',
        imagePath: null,
      };
      presentationSlideFindAll.mockResolvedValue([config]);

      const first = await service.listSlides(1);

      presentationSlideFindAll.mockResolvedValue([
        { ...config, body: '<h1>v2</h1>' },
      ]);
      const second = await service.listSlides(1);

      expect(first.slides[0].hash).not.toBe(second.slides[0].hash);
      expect(first.hash).not.toBe(second.hash);
    });
  });

  describe('getSlideMeta', () => {
    it('returns the same hash as the slide list', async () => {
      presentationSlideFindAll.mockResolvedValue([
        {
          id: 12,
          order: 0,
          time: 10,
          dataSource: 'none',
          cardinality: 'single',
          body: '<h1>hi</h1>',
          imagePath: null,
        },
      ]);

      const meta = await service.getSlideMeta(1, 'slide-12');
      const { slides } = await service.listSlides(1);

      expect(meta).toEqual({ hash: slides[0].hash });
    });

    it('throws for an unknown slide key', async () => {
      presentationSlideFindAll.mockResolvedValue([]);

      await expect(service.getSlideMeta(1, 'slide-999')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('getSlideHtml', () => {
    it('returns the compiled slide as a standalone document with the list hash', async () => {
      presentationSlideFindAll.mockResolvedValue([
        {
          id: 12,
          order: 0,
          time: 10,
          dataSource: 'none',
          cardinality: 'single',
          body: '<h1>{{event.eventTitle}}</h1>',
          imagePath: null,
        },
      ]);

      const result = await service.getSlideHtml(1, 'slide-12');
      const { slides } = await service.listSlides(1);

      expect(result.hash).toBe(slides[0].hash);
      expect(result.html).toMatch(/^<!DOCTYPE html>/);
      expect(result.html).toContain(
        '<div class="presentation-canonical-canvas"><h1>Coolest Projects</h1></div>',
      );
    });

    it('fills a perRecord slide from its project', async () => {
      presentationSlideFindAll.mockResolvedValue([
        {
          id: 10,
          order: 0,
          time: 20,
          dataSource: 'projects',
          cardinality: 'perRecord',
          body: '{{record.name}} @ {{record.tableName}}',
          imagePath: null,
        },
      ]);
      projectFindAll.mockResolvedValue([tabledProject({ id: 4 })]);

      const { html } = await service.getSlideHtml(1, 'slide-10-4');

      expect(html).toContain('Robot Dog @ Tafel_5');
    });

    it('gives each project its event guide links and draws QR codes for them', async () => {
      process.env.EVENTGUIDE_URL = 'https://eventguide.test';
      presentationSlideFindAll.mockResolvedValue([
        {
          id: 10,
          order: 0,
          time: 20,
          dataSource: 'projects',
          cardinality: 'perRecord',
          body: '{{record.eventguideUrl}}|{{record.eventguideMapUrl}}|{{eventguide.url}}|{{qrcode record.eventguideUrl size=320}}',
          imagePath: null,
        },
      ]);
      projectFindAll.mockResolvedValue([tabledProject({ id: 4 })]);

      try {
        const { html } = await service.getSlideHtml(1, 'slide-10-4');

        expect(html).toContain(
          'https://eventguide.test/event/1?project=4|https://eventguide.test/event/1/map?project=4|https://eventguide.test/event/1|<svg',
        );
        expect(html).toContain('width="320" height="320"');
      } finally {
        delete process.env.EVENTGUIDE_URL;
      }
    });

    it('changes the slide hash when the event guide URL changes', async () => {
      presentationSlideFindAll.mockResolvedValue([
        {
          id: 3,
          order: 0,
          time: 10,
          dataSource: 'none',
          cardinality: 'single',
          body: '{{qrcode eventguide.url}}',
          imagePath: null,
        },
      ]);

      try {
        process.env.EVENTGUIDE_URL = 'https://one.test';
        const first = await service.listSlides(1);
        process.env.EVENTGUIDE_URL = 'https://two.test';
        const second = await service.listSlides(1);

        expect(first.slides[0].hash).not.toBe(second.slides[0].hash);
      } finally {
        delete process.env.EVENTGUIDE_URL;
      }
    });

    it('renders a slide without a body (background image only) as an empty canvas', async () => {
      presentationSlideFindAll.mockResolvedValue([
        {
          id: 10,
          order: 0,
          time: 10,
          dataSource: 'none',
          cardinality: 'single',
          body: null,
          imagePath: 'assets/backdrop.png',
        },
      ]);

      const { html } = await service.getSlideHtml(1, 'slide-10');

      expect(html).toContain(
        '<div class="presentation-canonical-canvas"></div>',
      );
      expect(html).toContain('background-image');
    });

    it('inlines the slide background as a data URI', async () => {
      presentationSlideFindAll.mockResolvedValue([
        {
          id: 12,
          order: 0,
          time: 10,
          dataSource: 'none',
          cardinality: 'single',
          body: 'x',
          imagePath: 'backdrop.png',
        },
      ]);

      const { html } = await service.getSlideHtml(1, 'slide-12');

      expect(html).toContain(
        `url('data:image/png;base64,${Buffer.from('image-bytes').toString('base64')}')`,
      );
    });

    it('throws for an unknown slide key', async () => {
      presentationSlideFindAll.mockResolvedValue([]);

      await expect(service.getSlideHtml(1, 'slide-999')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('resolutions', () => {
    it('lists the fixed allowed resolutions', () => {
      expect(service.getAllowedResolutions()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: '1920x1080',
            width: 1920,
            height: 1080,
          }),
          expect.objectContaining({
            key: '1280x720',
            width: 1280,
            height: 720,
          }),
        ]),
      );
    });

    it('rejects an unsupported resolution', async () => {
      presentationSlideFindAll.mockResolvedValue([
        {
          id: 12,
          order: 0,
          time: 10,
          dataSource: 'none',
          cardinality: 'single',
          body: '<h1>hi</h1>',
          imagePath: null,
        },
      ]);

      await expect(
        service.getSlideHtml(1, 'slide-12', '999x999'),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.listSlides(1, '999x999')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('lays the slide out for the requested resolution, scaling the 1920x1080 canvas', async () => {
      presentationSlideFindAll.mockResolvedValue([
        {
          id: 12,
          order: 0,
          time: 10,
          dataSource: 'none',
          cardinality: 'single',
          body: '<h1>hi</h1>',
          imagePath: null,
        },
      ]);

      const { html } = await service.getSlideHtml(1, 'slide-12', '1280x720');

      expect(html).toContain('width: 1280px;');
      expect(html).toContain('height: 720px;');
      expect(html).toContain(`transform: scale(${1280 / 1920});`);
    });

    it('defaults to 1920x1080 when no resolution is given', async () => {
      presentationSlideFindAll.mockResolvedValue([
        {
          id: 12,
          order: 0,
          time: 10,
          dataSource: 'none',
          cardinality: 'single',
          body: '<h1>hi</h1>',
          imagePath: null,
        },
      ]);

      const { html } = await service.getSlideHtml(1, 'slide-12');

      expect(html).toContain('width: 1920px;');
      expect(html).toContain('transform: scale(1);');
    });
  });

  describe('previewSlideDraft', () => {
    it('throws when the slide does not exist', async () => {
      presentationSlideFindOne.mockResolvedValue(null);

      await expect(
        service.previewSlideDraft(1, { slideId: 999, body: 'x' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('renders a none-sourced slide with the caller-supplied body at the canonical size', async () => {
      presentationSlideFindOne.mockResolvedValue({
        id: 12,
        dataSource: 'none',
        cardinality: 'single',
        imagePath: null,
      });

      const html = await service.previewSlideDraft(1, {
        slideId: 12,
        body: '<h1>draft</h1>',
      });

      expect(html).toContain('<h1>draft</h1>');
      expect(html).toContain('width: 1920px;');
      expect(projectFindAll).not.toHaveBeenCalled();
    });

    it('renders a single/projects slide against every visible project', async () => {
      presentationSlideFindOne.mockResolvedValue({
        id: 11,
        dataSource: 'projects',
        cardinality: 'single',
        imagePath: null,
      });
      projectFindAll.mockResolvedValue([
        tabledProject({ id: 1 }),
        tabledProject({ id: 2 }),
      ]);

      const html = await service.previewSlideDraft(1, {
        slideId: 11,
        body: '<p>{{records.length}}</p>',
      });

      expect(projectFindAll).toHaveBeenCalledTimes(1);
      expect(html).toContain('<p>2</p>');
    });

    it('renders a perRecord/projects slide against the requested project', async () => {
      presentationSlideFindOne.mockResolvedValue({
        id: 10,
        dataSource: 'projects',
        cardinality: 'perRecord',
        imagePath: null,
      });
      projectFindAll.mockResolvedValue([
        tabledProject({ id: 1, name: 'A project' }),
        tabledProject({ id: 2, name: 'B project' }),
      ]);

      const html = await service.previewSlideDraft(1, {
        slideId: 10,
        body: '<p>{{record.name}}</p>',
        projectId: 2,
      });

      expect(html).toContain('<p>B project</p>');
    });

    it('falls back to the first visible project when no projectId is given', async () => {
      presentationSlideFindOne.mockResolvedValue({
        id: 10,
        dataSource: 'projects',
        cardinality: 'perRecord',
        imagePath: null,
      });
      projectFindAll.mockResolvedValue([tabledProject({ id: 1 })]);

      await expect(
        service.previewSlideDraft(1, {
          slideId: 10,
          body: '<p>{{record.name}}</p>',
        }),
      ).resolves.toContain('<p>Robot Dog</p>');
    });

    it('throws when a perRecord/projects slide has no visible project to preview with', async () => {
      presentationSlideFindOne.mockResolvedValue({
        id: 10,
        dataSource: 'projects',
        cardinality: 'perRecord',
        imagePath: null,
      });
      projectFindAll.mockResolvedValue([]);

      await expect(
        service.previewSlideDraft(1, { slideId: 10, body: '{{record.name}}' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('listVisibleProjectOptions', () => {
    it('maps visible projects to id/name options', async () => {
      projectFindAll.mockResolvedValue([
        tabledProject({ id: 1, name: 'A project' }),
        tabledProject({ id: 2, name: 'B project' }),
      ]);

      const options = await service.listVisibleProjectOptions(1);

      expect(options).toEqual(
        expect.arrayContaining([
          { id: 1, name: 'A project' },
          { id: 2, name: 'B project' },
        ]),
      );
    });
  });

  describe('recordCheckin', () => {
    it('upserts a check-in keyed by account and IP', async () => {
      await service.recordCheckin(7, '203.0.113.5');

      expect(presentationCheckinUpsert).toHaveBeenCalledWith(
        expect.objectContaining({ accountId: 7, ipAddress: '203.0.113.5' }),
      );
    });

    it('keys Pis behind one IP by their lowercased hostname', async () => {
      await service.recordCheckin(7, '203.0.113.5', 'Display-Hall-A');

      expect(presentationCheckinUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: 7,
          ipAddress: '203.0.113.5',
          deviceName: 'display-hall-a',
        }),
      );
    });

    it('stores an empty name for a script that sends none', async () => {
      await service.recordCheckin(7, '203.0.113.5');

      expect(presentationCheckinUpsert).toHaveBeenCalledWith(
        expect.objectContaining({ deviceName: '' }),
      );
    });
  });
});
