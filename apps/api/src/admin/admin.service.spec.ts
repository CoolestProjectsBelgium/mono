import type { Mock } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { mkdir, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { Registration, User } from '@coolestprojects/database';
import { AdminService } from './admin.service';
import { getFloorplanDir } from '../eventguide/floorplan-path';
import { MulterFile } from '../file-upload/multer-file.type';

function makeFile(overrides: Partial<MulterFile> = {}): MulterFile {
  return {
    fieldname: 'file',
    originalname: 'upload.png',
    encoding: '7bit',
    mimetype: 'image/png',
    size: overrides.buffer?.length ?? 0,
    buffer: Buffer.alloc(0),
    ...overrides,
  };
}

vi.mock('node:fs/promises', () => ({
  mkdir: vi.fn(),
  readdir: vi.fn(),
  stat: vi.fn(),
  writeFile: vi.fn(),
  unlink: vi.fn(),
}));

vi.mock('../eventguide/floorplan-path', async () => ({
  ...(await vi.importActual('../eventguide/floorplan-path')),
  getFloorplanDir: vi.fn(),
}));

describe('AdminService floorplans', () => {
  const eventModel = {
    findByPk: vi.fn(),
    update: vi.fn(),
    count: vi.fn(),
  };
  const registrationModel = { findOne: vi.fn() };
  const userModel = { findOne: vi.fn() };
  const userProjectModel = { findOne: vi.fn() };
  const presentationSlideModel = { findOne: vi.fn() };
  const projectModel = { findOne: vi.fn() };
  const fileUploadService = { storeAttachment: vi.fn() };
  const presentationService = {
    listSlides: vi.fn(),
    getSlideHtml: vi.fn(),
    listVisibleProjectOptions: vi.fn(),
    previewSlideDraft: vi.fn(),
  };
  const service = new AdminService(
    eventModel as never,
    registrationModel as never,
    userModel as never,
    userProjectModel as never,
    presentationSlideModel as never,
    presentationService as never,
    projectModel as never,
    fileUploadService as never,
    {} as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.UPLOAD_ROOT = '/tmp/uploads';
    (getFloorplanDir as Mock).mockReturnValue('/tmp/uploads/floorplans');
  });

  it('lists floorplans and marks the active event file', async () => {
    eventModel.findByPk.mockResolvedValue({ floorplanPath: 'cp2025_zaal.svg' });
    (readdir as Mock).mockResolvedValue([
      { isFile: () => true, name: 'cp2025_zaal.svg' },
      { isFile: () => true, name: '../secret.svg' },
      { isFile: () => true, name: 'other.svg' },
    ]);
    (stat as Mock).mockImplementation(async (filePath: string) => ({
      mtime: filePath.endsWith('other.svg')
        ? new Date('2026-01-02T00:00:00.000Z')
        : new Date('2026-01-01T00:00:00.000Z'),
    }));

    const result = await service.listFloorplans(1);

    expect(result.activeFilename).toBe('cp2025_zaal.svg');
    expect(result.floorplans).toHaveLength(2);
    expect(
      result.floorplans.find((item) => item.filename === 'cp2025_zaal.svg')
        ?.isActive,
    ).toBe(true);
    expect(
      result.floorplans.find((item) => item.filename === 'other.svg')?.isActive,
    ).toBe(false);
  });

  it('uploads a processed SVG and activates it for the event', async () => {
    const svg = `
      <svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
        <g id="group1">
          <title>Tafel.1</title>
          <text>26.</text>
        </g>
      </svg>
    `;
    eventModel.findByPk.mockResolvedValue({
      floorplanPath: 'grondplan-cp-2026.svg',
    });
    (readdir as Mock).mockResolvedValue([
      { isFile: () => true, name: 'map.svg' },
    ]);
    (stat as Mock).mockResolvedValue({
      mtime: new Date('2026-01-01T00:00:00.000Z'),
    });

    const result = await service.uploadFloorplan(
      1,
      makeFile({
        originalname: 'Grondplan CP 2026.svg',
        mimetype: 'image/svg+xml',
        buffer: Buffer.from(svg, 'utf8'),
      }),
    );

    expect(writeFile).toHaveBeenCalledWith(
      path.join('/tmp/uploads/floorplans', 'grondplan-cp-2026.svg'),
      expect.stringContaining('id="table_26"'),
      'utf8',
    );
    expect(eventModel.update).toHaveBeenCalledWith(
      { floorplanPath: 'grondplan-cp-2026.svg' },
      { where: { id: 1 } },
    );
    expect(result.activeFilename).toBe('grondplan-cp-2026.svg');
  });

  it('rejects corrupt SVG uploads', async () => {
    await expect(
      service.uploadFloorplan(
        1,
        makeFile({
          originalname: 'bad.svg',
          mimetype: 'image/svg+xml',
          buffer: Buffer.from('<text><g id="table_01"></g></text>', 'utf8'),
        }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('activates an existing floorplan file', async () => {
    eventModel.findByPk.mockResolvedValue({ floorplanPath: 'cp2025_zaal.svg' });
    (readdir as Mock).mockResolvedValue([
      { isFile: () => true, name: 'cp2025_zaal.svg' },
    ]);
    (stat as Mock).mockResolvedValue({
      mtime: new Date('2026-01-01T00:00:00.000Z'),
    });

    const result = await service.activateFloorplan(1, 'cp2025_zaal.svg');

    expect(eventModel.update).toHaveBeenCalledWith(
      { floorplanPath: 'cp2025_zaal.svg' },
      { where: { id: 1 } },
    );
    expect(result.floorplans[0]?.isActive).toBe(true);
  });

  it('rejects activating a missing floorplan file', async () => {
    (stat as Mock).mockRejectedValue(new Error('ENOENT'));

    await expect(
      service.activateFloorplan(1, 'missing.svg'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('deletes a floorplan not active for any event and tolerates it already being gone', async () => {
    eventModel.count.mockResolvedValue(0);
    eventModel.findByPk.mockResolvedValue({ floorplanPath: 'cp2025_zaal.svg' });
    (readdir as Mock).mockResolvedValue([
      { isFile: () => true, name: 'cp2025_zaal.svg' },
    ]);
    (stat as Mock).mockResolvedValue({
      mtime: new Date('2026-01-01T00:00:00.000Z'),
    });

    const result = await service.deleteFloorplan(1, 'old-map.svg');

    expect(eventModel.count).toHaveBeenCalledWith({
      where: { floorplanPath: 'old-map.svg' },
    });
    expect(unlink).toHaveBeenCalledWith(
      path.join('/tmp/uploads/floorplans', 'old-map.svg'),
    );
    expect(result.floorplans).toHaveLength(1);
  });

  it('rejects deleting a floorplan active for an event', async () => {
    eventModel.count.mockResolvedValue(1);

    await expect(
      service.deleteFloorplan(1, 'cp2025_zaal.svg'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(unlink).not.toHaveBeenCalled();
  });

  it('rejects an unsafe floorplan filename', async () => {
    await expect(
      service.deleteFloorplan(1, '../../etc/passwd'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(eventModel.count).not.toHaveBeenCalled();
    expect(unlink).not.toHaveBeenCalled();
  });

  describe('getMailTemplateContext', () => {
    const event = { id: 1, officialStartDate: new Date('2026-06-01') };

    /**
     * A real `User`/`Registration` instance (via prototype, no DB needed) — `buildMailContext`
     * tells the two apart with `instanceof`, so a plain object literal won't do. It also resolves
     * the Event through the record's own `getEvent()` association, so every fixture needs one.
     */
    function fakePerson<T extends object>(
      Ctor: { prototype: T },
      fields: Record<string, unknown>,
      resolvedEvent: unknown = event,
    ): T {
      return Object.assign(Object.create(Ctor.prototype) as T, {
        getEvent: vi.fn().mockResolvedValue(resolvedEvent),
        ...fields,
      });
    }

    it('rejects when no record type is given', async () => {
      await expect(
        service.getMailTemplateContext({} as never),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(registrationModel.findOne).not.toHaveBeenCalled();
      expect(userModel.findOne).not.toHaveBeenCalled();
    });

    it('previews with the first record of the given kind when no record id is given', async () => {
      registrationModel.findOne.mockResolvedValue(
        fakePerson(Registration, {
          id: 3,
          eventId: 1,
          firstname: 'First',
          lastname: 'Registrant',
          email: 'first@test.be',
          email_guardian: null,
          language: 'nl',
        }),
      );

      const context = await service.getMailTemplateContext({
        recordType: 'registration',
      });

      expect(registrationModel.findOne).toHaveBeenCalledWith({
        order: [['id', 'ASC']],
      });
      expect(context.registration).toEqual(
        expect.objectContaining({ firstname: 'First' }),
      );
      expect(context.user).toBeUndefined();
    });

    it('rejects when no record of the given kind exists to preview with', async () => {
      userModel.findOne.mockResolvedValue(null);

      await expect(
        service.getMailTemplateContext({ recordType: 'user' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('loads a real user and their owned project', async () => {
      userModel.findOne.mockResolvedValue(
        fakePerson(User, {
          id: 5,
          eventId: 1,
          firstname: 'Real',
          lastname: 'User',
          email: 'real@test.be',
          email_guardian: null,
          language: 'en',
        }),
      );
      userProjectModel.findOne.mockResolvedValue({
        project: { id: 9, name: 'Real Project' },
      });

      const context = await service.getMailTemplateContext({
        recordType: 'user',
        recordId: 5,
      });

      expect(userModel.findOne).toHaveBeenCalledWith({ where: { id: 5 } });
      expect(context.user).toEqual(
        expect.objectContaining({ firstname: 'Real' }),
      );
      expect(context.project).toEqual({ id: 9, title: 'Real Project' });
      expect(context.token).toBeTruthy();
    });

    it("derives the event from the record's own association, not the admin's selected one", async () => {
      const pastEvent = { id: 7, officialStartDate: new Date('2024-06-01') };
      userModel.findOne.mockResolvedValue(
        fakePerson(
          User,
          {
            id: 5,
            eventId: 7,
            firstname: 'Past',
            lastname: 'Participant',
            email: 'past@test.be',
            email_guardian: null,
            language: 'en',
          },
          pastEvent,
        ),
      );
      userProjectModel.findOne.mockResolvedValue(null);

      // Admin is currently working the (unrelated) active event 1, but is
      // previewing e.g. a login mail for a participant of a past event.
      const context = await service.getMailTemplateContext({
        recordType: 'user',
        recordId: 5,
      });

      expect(context.year).toBe(2024);
    });

    it("rejects when the record's own event no longer exists", async () => {
      userModel.findOne.mockResolvedValue(
        fakePerson(
          User,
          {
            id: 5,
            eventId: 999,
            firstname: 'Orphan',
            lastname: 'Record',
            email: 'orphan@test.be',
            language: 'en',
          },
          null,
        ),
      );

      await expect(
        service.getMailTemplateContext({ recordType: 'user', recordId: 5 }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('does not look up a project for a registration record', async () => {
      registrationModel.findOne.mockResolvedValue(
        fakePerson(Registration, {
          id: 3,
          eventId: 1,
          firstname: 'Reg',
          lastname: 'Istration',
          email: 'reg@test.be',
          email_guardian: 'parent@test.be',
          language: 'nl',
        }),
      );

      const context = await service.getMailTemplateContext({
        recordType: 'registration',
        recordId: 3,
      });

      expect(context.registration).toEqual(
        expect.objectContaining({ firstname: 'Reg' }),
      );
      expect(context.project).toBeUndefined();
      expect(userProjectModel.findOne).not.toHaveBeenCalled();
    });

    it('rejects an unknown record id', async () => {
      userModel.findOne.mockResolvedValue(null);

      await expect(
        service.getMailTemplateContext({ recordType: 'user', recordId: 999 }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('uploadPresentationSlideImage', () => {
    it('writes the uploaded image under UPLOAD_ROOT/presentations/<eventId>/ and stores the filename', async () => {
      const update = vi.fn().mockResolvedValue(undefined);
      presentationSlideModel.findOne.mockResolvedValue({ id: 5, update });

      await service.uploadPresentationSlideImage(
        1,
        5,
        makeFile({
          originalname: 'Sponsor Logo.PNG',
          mimetype: 'image/png',
          buffer: Buffer.from('fake-png'),
        }),
      );

      expect(presentationSlideModel.findOne).toHaveBeenCalledWith({
        where: { id: 5, eventId: 1 },
      });
      expect(mkdir).toHaveBeenCalledWith('/tmp/uploads/presentations/1', {
        recursive: true,
      });
      expect(writeFile).toHaveBeenCalledWith(
        path.join('/tmp/uploads/presentations/1', 'slide-5-upload.png'),
        expect.any(Buffer),
      );
      expect(update).toHaveBeenCalledWith({ imagePath: 'slide-5-upload.png' });
    });

    it('rejects an unknown slide', async () => {
      presentationSlideModel.findOne.mockResolvedValue(null);

      await expect(
        service.uploadPresentationSlideImage(
          1,
          999,
          makeFile({ buffer: Buffer.from('x') }),
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('rejects a mimetype Chromium cannot render as an image', async () => {
      presentationSlideModel.findOne.mockResolvedValue({
        id: 5,
        update: vi.fn(),
      });

      await expect(
        service.uploadPresentationSlideImage(
          1,
          5,
          makeFile({
            originalname: 'a.pdf',
            mimetype: 'application/pdf',
            buffer: Buffer.from('x'),
          }),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects empty image content', async () => {
      presentationSlideModel.findOne.mockResolvedValue({
        id: 5,
        update: vi.fn(),
      });

      await expect(
        service.uploadPresentationSlideImage(
          1,
          5,
          makeFile({ buffer: Buffer.alloc(0) }),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('presentation assets', () => {
    it('lists assets under UPLOAD_ROOT/presentations/<eventId>/assets/', async () => {
      (readdir as Mock).mockResolvedValue([
        { isFile: () => true, name: 'logo.png' },
        { isFile: () => true, name: '../secret.png' },
      ]);
      (stat as Mock).mockResolvedValue({
        mtime: new Date('2026-01-01T00:00:00.000Z'),
      });

      const result = await service.listPresentationAssets(1);

      expect(mkdir).toHaveBeenCalledWith(
        '/tmp/uploads/presentations/1/assets',
        { recursive: true },
      );
      expect(result.assets).toEqual([
        { filename: 'logo.png', uploadedAt: '2026-01-01T00:00:00.000Z' },
      ]);
    });

    it('writes an uploaded asset and returns the refreshed list', async () => {
      (readdir as Mock).mockResolvedValue([
        { isFile: () => true, name: 'logo.png' },
      ]);
      (stat as Mock).mockResolvedValue({
        mtime: new Date('2026-01-01T00:00:00.000Z'),
      });

      await service.uploadPresentationAsset(
        1,
        makeFile({
          originalname: 'Sponsor Logo.png',
          mimetype: 'image/png',
          buffer: Buffer.from('fake-png'),
        }),
      );

      expect(writeFile).toHaveBeenCalledWith(
        path.join('/tmp/uploads/presentations/1/assets', 'sponsor-logo.png'),
        expect.any(Buffer),
      );
    });

    it('rejects a mimetype Chromium cannot render as an image', async () => {
      await expect(
        service.uploadPresentationAsset(
          1,
          makeFile({
            originalname: 'a.pdf',
            mimetype: 'application/pdf',
            buffer: Buffer.from('x'),
          }),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects empty asset content', async () => {
      await expect(
        service.uploadPresentationAsset(
          1,
          makeFile({ buffer: Buffer.alloc(0) }),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('deletes an asset and tolerates it already being gone', async () => {
      (readdir as Mock).mockResolvedValue([]);

      const result = await service.deletePresentationAsset(1, 'logo.png');

      expect(unlink).toHaveBeenCalledWith(
        path.join('/tmp/uploads/presentations/1/assets', 'logo.png'),
      );
      expect(result.assets).toEqual([]);
    });

    it('serves an asset with its image type', async () => {
      (stat as Mock).mockResolvedValue({ isFile: () => true, size: 3 });

      const file = await service.getPresentationAssetFile(1, 'logo.svg');

      expect(stat).toHaveBeenCalledWith(
        path.join('/tmp/uploads/presentations/1/assets', 'logo.svg'),
      );
      expect(file.getHeaders()).toMatchObject({
        type: 'image/svg+xml',
        length: 3,
      });
    });

    it('answers 404 for a missing asset', async () => {
      (stat as Mock).mockRejectedValue(
        Object.assign(new Error('gone'), { code: 'ENOENT' }),
      );

      await expect(
        service.getPresentationAssetFile(1, 'logo.png'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('refuses unsafe names and formats it does not serve', async () => {
      for (const name of ['../../etc/passwd', 'notes.txt', 'page.html']) {
        await expect(
          service.getPresentationAssetFile(1, name),
        ).rejects.toBeInstanceOf(BadRequestException);
      }
      expect(stat).not.toHaveBeenCalled();
    });

    it('rejects an unsafe asset filename', async () => {
      await expect(
        service.deletePresentationAsset(1, '../../etc/passwd'),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(unlink).not.toHaveBeenCalled();
    });
  });

  describe('presentation preview bridges', () => {
    it('delegates listPresentationSlides to PresentationService.listSlides', async () => {
      const result = { slides: [], hash: 'abc' };
      presentationService.listSlides.mockResolvedValue(result);

      await expect(service.listPresentationSlides(1)).resolves.toBe(result);
      expect(presentationService.listSlides).toHaveBeenCalledWith(1);
    });

    it('delegates getPresentationSlideHtml to PresentationService.getSlideHtml', async () => {
      const result = { html: '<html>slide</html>', hash: 'abc' };
      presentationService.getSlideHtml.mockResolvedValue(result);

      await expect(
        service.getPresentationSlideHtml(1, 'slide-1'),
      ).resolves.toBe(result);
      expect(presentationService.getSlideHtml).toHaveBeenCalledWith(
        1,
        'slide-1',
      );
    });

    it('delegates listPresentationPreviewProjects to PresentationService.listVisibleProjectOptions', async () => {
      const options = [{ id: 1, name: 'A project' }];
      presentationService.listVisibleProjectOptions.mockResolvedValue(options);

      await expect(service.listPresentationPreviewProjects(1)).resolves.toBe(
        options,
      );
      expect(
        presentationService.listVisibleProjectOptions,
      ).toHaveBeenCalledWith(1);
    });

    it('returns the draft slide HTML', async () => {
      presentationService.previewSlideDraft.mockResolvedValue(
        '<html>draft</html>',
      );

      const result = await service.previewPresentationSlideDraft(1, {
        slideId: 5,
        body: '<h1>x</h1>',
      });

      expect(presentationService.previewSlideDraft).toHaveBeenCalledWith(1, {
        slideId: 5,
        body: '<h1>x</h1>',
      });
      expect(result).toEqual({ html: '<html>draft</html>' });
    });
  });
});

describe('AdminService attachment uploads', () => {
  const projectModel = { findOne: vi.fn() };
  const fileUploadService = { storeAttachment: vi.fn() };
  const service = new AdminService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    projectModel as never,
    fileUploadService as never,
    {} as never,
  );
  const event = {
    folderName: 'cp2026',
    maxFileSize: 1000,
    allowedMimeTypes: ['image/png', 'image/jpeg'],
  };
  const photo = () => makeFile({ buffer: Buffer.from('png-bytes') });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('stores the file for a project of the staff event with the chosen flags', async () => {
    projectModel.findOne.mockResolvedValue({ id: 12, event });
    fileUploadService.storeAttachment.mockResolvedValue({ id: 99 });
    const file = photo();

    await expect(
      service.uploadAttachment(
        4,
        { projectId: '12', confirmed: 'true', internal: 'false' },
        file,
      ),
    ).resolves.toEqual({ id: 99 });

    expect(projectModel.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 12, eventId: 4, deletedAt: null },
      }),
    );
    expect(fileUploadService.storeAttachment).toHaveBeenCalledWith(
      { eventId: 4, eventFolderName: 'cp2026', projectId: 12 },
      file,
      { confirmed: true, internal: false },
    );
  });

  it('leaves both flags off when the form omits them', async () => {
    projectModel.findOne.mockResolvedValue({ id: 12, event });
    fileUploadService.storeAttachment.mockResolvedValue({ id: 1 });

    await service.uploadAttachment(4, { projectId: '12' }, photo());

    expect(fileUploadService.storeAttachment).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { confirmed: false, internal: false },
    );
  });

  it('rejects a request without a file', async () => {
    await expect(
      service.uploadAttachment(4, { projectId: '12' }, undefined),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(projectModel.findOne).not.toHaveBeenCalled();
  });

  it('rejects a project outside the staff event', async () => {
    projectModel.findOne.mockResolvedValue(null);

    await expect(
      service.uploadAttachment(4, { projectId: '12' }, photo()),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(fileUploadService.storeAttachment).not.toHaveBeenCalled();
  });

  it('applies the event file type and size limits', async () => {
    projectModel.findOne.mockResolvedValue({ id: 12, event });

    await expect(
      service.uploadAttachment(
        4,
        { projectId: '12' },
        makeFile({ buffer: Buffer.from('x'), mimetype: 'application/pdf' }),
      ),
    ).rejects.toThrow('Invalid file type: application/pdf');
    await expect(
      service.uploadAttachment(
        4,
        { projectId: '12' },
        makeFile({ buffer: Buffer.alloc(1001) }),
      ),
    ).rejects.toThrow('File too large');
    expect(fileUploadService.storeAttachment).not.toHaveBeenCalled();
  });
});

describe('AdminService login as user', () => {
  const userModel = { findOne: vi.fn() };
  const tokensService = { generateLoginAsToken: vi.fn() };
  const service = new AdminService(
    {} as never,
    {} as never,
    userModel as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    tokensService as never,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    tokensService.generateLoginAsToken.mockReturnValue('signed.token');
  });

  it("builds a login link in the user's language for a user of the staff event", async () => {
    userModel.findOne.mockResolvedValue({ id: 7, language: 'fr' });
    const before = Date.now();

    const link = await service.createLoginAsLink(4, 7, 'staff@example.test');

    expect(userModel.findOne).toHaveBeenCalledWith({
      where: { id: 7, eventId: 4 },
    });
    expect(tokensService.generateLoginAsToken).toHaveBeenCalledWith(
      7,
      'staff@example.test',
    );
    expect(link.url).toMatch(/\/fr\/login\?token=signed\.token$/);
    const expiresIn = Date.parse(link.expiresAt) - before;
    expect(expiresIn).toBeGreaterThan(290_000);
    expect(expiresIn).toBeLessThanOrEqual(301_000);
  });

  it('rejects a user of another event', async () => {
    userModel.findOne.mockResolvedValue(null);

    await expect(
      service.createLoginAsLink(4, 7, 'staff@example.test'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(tokensService.generateLoginAsToken).not.toHaveBeenCalled();
  });
});
