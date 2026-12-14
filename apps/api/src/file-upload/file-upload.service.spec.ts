import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  attachmentDisplayName,
  FileUploadService,
} from './file-upload.service';

describe('FileUploadService', () => {
  const userProjectModel = {
    findOne: vi.fn(),
  };
  const attachmentModel = {
    findByPk: vi.fn(),
    create: vi.fn(),
  };

  let service: FileUploadService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new FileUploadService(
      userProjectModel as never,
      attachmentModel as never,
    );
  });

  it('deleteFile rejects when the user is not the project owner', async () => {
    attachmentModel.findByPk.mockResolvedValue({
      id: 1,
      projectId: 9,
      filepath: '/tmp/uploads/project_9/file.jpg',
      thumbnailPath: '/tmp/uploads/project_9/thumbnail_file.jpg',
      destroy: vi.fn(),
    });
    userProjectModel.findOne.mockResolvedValue(null);

    await expect(service.deleteFile(1, 1)).rejects.toThrow('Unauthorized');
  });

  it('deleteFile removes attachments whose confirmed flag is unset', async () => {
    const destroy = vi.fn().mockResolvedValue(undefined);
    attachmentModel.findByPk.mockResolvedValue({
      id: 1,
      projectId: 9,
      confirmed: null,
      internal: null,
      filepath: '/tmp/uploads/project_9/file.jpg',
      thumbnailPath: '/tmp/uploads/project_9/thumbnail_file.jpg',
      destroy,
    });
    userProjectModel.findOne.mockResolvedValue({
      userId: 1,
      projectId: 9,
      isOwner: true,
    });

    const unlinkSpy = vi
      .spyOn(fs.promises, 'unlink')
      .mockResolvedValue(undefined);

    await service.deleteFile(1, 1);

    expect(destroy).toHaveBeenCalled();
    unlinkSpy.mockRestore();
  });

  it('deleteFile rejects confirmed attachments', async () => {
    attachmentModel.findByPk.mockResolvedValue({
      id: 2,
      projectId: 9,
      confirmed: true,
      internal: null,
      destroy: vi.fn(),
    });

    await expect(service.deleteFile(1, 2)).rejects.toThrow(
      'Attachment not found',
    );
    expect(userProjectModel.findOne).not.toHaveBeenCalled();
  });

  it('deleteFile removes the attachment for the project owner', async () => {
    const destroy = vi.fn().mockResolvedValue(undefined);
    attachmentModel.findByPk.mockResolvedValue({
      id: 1,
      projectId: 9,
      filepath: '/tmp/uploads/project_9/file.jpg',
      thumbnailPath: '/tmp/uploads/project_9/thumbnail_file.jpg',
      destroy,
    });
    userProjectModel.findOne.mockResolvedValue({
      userId: 1,
      projectId: 9,
      isOwner: true,
    });

    const unlinkSpy = vi
      .spyOn(fs.promises, 'unlink')
      .mockResolvedValue(undefined);

    await service.deleteFile(1, 1);

    expect(userProjectModel.findOne).toHaveBeenCalledWith({
      where: {
        userId: 1,
        deletedAt: null,
        isOwner: true,
        projectId: 9,
      },
    });
    expect(unlinkSpy).toHaveBeenCalledTimes(2);
    expect(destroy).toHaveBeenCalled();
  });

  it('storeAttachment writes the file and thumbnail and records the flags', async () => {
    const previousRoot = process.env.UPLOAD_ROOT;
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'attachments-'));
    process.env.UPLOAD_ROOT = root;
    vi.spyOn(service, 'generateThumbnail').mockResolvedValue(
      Buffer.from('thumb'),
    );
    attachmentModel.create.mockImplementation((row: unknown) =>
      Promise.resolve({ id: 5, ...(row as object) }),
    );

    try {
      const created = (await service.storeAttachment(
        { eventId: 3, eventFolderName: 'cp2026', projectId: 12 },
        {
          fieldname: 'file',
          originalname: 'stand.jpg',
          encoding: '7bit',
          mimetype: 'image/jpeg',
          size: 4,
          buffer: Buffer.from('jpeg'),
        },
        { confirmed: true, internal: true },
      )) as unknown as {
        id: number;
        filepath: string;
        thumbnailPath: string;
      };

      expect(created.id).toBe(5);
      const folder = path.join(root, 'cp2026', 'project_12');
      expect(path.dirname(created.filepath)).toBe(folder);
      expect(created.filepath).toMatch(/\.jpg$/);
      expect(fs.readFileSync(created.filepath, 'utf8')).toBe('jpeg');
      expect(fs.readFileSync(created.thumbnailPath, 'utf8')).toBe('thumb');
      expect(attachmentModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          eventId: 3,
          projectId: 12,
          name: 'stand.jpg',
          mimetype: 'image/jpeg',
          confirmed: true,
          internal: true,
        }),
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
      process.env.UPLOAD_ROOT = previousRoot;
    }
  });

  it('attachmentDisplayName shortens long names to 50 characters, keeping the extension', () => {
    expect(attachmentDisplayName('photo.png')).toBe('photo.png');
    const long = attachmentDisplayName(`${'a'.repeat(80)}.jpeg`);
    expect(long).toHaveLength(50);
    expect(long.endsWith('.jpeg')).toBe(true);
  });
});
