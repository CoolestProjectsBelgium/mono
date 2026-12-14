import { promises as fs, mkdirSync } from 'fs';
import * as path from 'path';
import { MulterFile } from './multer-file.type';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import {
  Attachment,
  Event,
  Project,
  UserProject,
} from '@coolestprojects/database';
import sharp from 'sharp';

/** `Attachment.name` is a STRING(50) column. */
const ATTACHMENT_NAME_MAX = 50;

/** The original filename, shortened to fit `Attachment.name` with its extension kept. */
export function attachmentDisplayName(originalName: string): string {
  if (originalName.length <= ATTACHMENT_NAME_MAX) {
    return originalName;
  }
  const ext = path.extname(originalName).slice(0, 10);
  return originalName.slice(0, ATTACHMENT_NAME_MAX - ext.length) + ext;
}

@Injectable()
export class FileUploadService {
  public constructor(
    @InjectModel(UserProject)
    private readonly userProjectModel: typeof UserProject,
    @InjectModel(Attachment)
    private readonly attachmentModel: typeof Attachment,
  ) {}

  async generateThumbnail(file: MulterFile): Promise<Buffer> {
    return sharp(file.buffer)
      .resize({ width: 200, height: 200, fit: 'cover' })
      .toFormat('webp')
      .toBuffer();
  }

  async saveFile(userId: number, file: MulterFile): Promise<void> {
    const project = await this.userProjectModel.findOne({
      where: { userId, deletedAt: null, isOwner: true },
      include: [Event, Project],
    });
    if (!project) {
      throw new Error('Owner not found');
    }

    await this.storeAttachment(
      {
        eventId: project.eventId,
        eventFolderName: project.event.folderName,
        projectId: project.project.id,
      },
      file,
      { confirmed: false, internal: false },
    );
  }

  /**
   * Saves a file as one of a project's attachments: the file and a 200x200
   * webp thumbnail go to `UPLOAD_ROOT/<event folder>/project_<id>/` under a
   * random name, and an `Attachment` row points at both. Used for
   * participants' own uploads and for staff uploads from the admin.
   */
  async storeAttachment(
    target: { eventId: number; eventFolderName: string; projectId: number },
    file: MulterFile,
    flags: { confirmed: boolean; internal: boolean },
  ): Promise<Attachment> {
    if (!file.buffer) {
      throw new Error('File Error');
    }

    if (!process.env.UPLOAD_ROOT) {
      throw new Error('UPLOAD_ROOT environment variable is not set');
    }

    const folderPath = path.join(
      process.env.UPLOAD_ROOT,
      target.eventFolderName,
      `project_${target.projectId}`,
    );

    mkdirSync(folderPath, { recursive: true });

    const filename = crypto.randomUUID() + path.extname(file.originalname);
    const filepath = path.join(folderPath, filename);

    await fs.writeFile(filepath, file.buffer);

    const thumbnailBuffer = await this.generateThumbnail(file);
    const thumbnailName = 'thumbnail_' + filename;
    await fs.writeFile(path.join(folderPath, thumbnailName), thumbnailBuffer);

    return this.attachmentModel.create({
      eventId: target.eventId,
      projectId: target.projectId,
      name: attachmentDisplayName(file.originalname),
      size: file.size,
      mimetype: file.mimetype,
      filepath: filepath,
      thumbnailPath: path.join(folderPath, thumbnailName),
      confirmed: flags.confirmed,
      internal: flags.internal,
    });
  }

  async deleteFile(userId: number, attachmentId: number): Promise<void> {
    const attachment = await this.attachmentModel.findByPk(attachmentId);

    // Treat null like false: seeded and newly uploaded photos often leave these unset.
    if (
      !attachment ||
      attachment.confirmed === true ||
      attachment.internal === true
    ) {
      throw new Error('Attachment not found');
    }

    const ownerProject = await this.userProjectModel.findOne({
      where: {
        userId,
        deletedAt: null,
        isOwner: true,
        projectId: attachment.projectId,
      },
    });

    if (!ownerProject) {
      throw new Error('Unauthorized');
    }

    await this.safeUnlink(attachment.filepath);
    await this.safeUnlink(attachment.thumbnailPath);

    await attachment.destroy();
  }

  private async safeUnlink(filePath: string): Promise<void> {
    try {
      await fs.unlink(filePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
    }
  }
}
