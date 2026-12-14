import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, Matches } from 'class-validator';

/**
 * Form fields of `POST /admin/attachments` (multipart, next to `file`).
 * Multipart fields always arrive as strings, so the flags are 'true'/'false'.
 */
export class AdminAttachmentUploadDto {
  @ApiProperty({ example: '12', description: 'Project in the staff event' })
  @Matches(/^[1-9]\d*$/, { message: 'projectId must be a project id' })
  projectId!: string;

  @ApiPropertyOptional({ enum: ['true', 'false'], default: 'false' })
  @IsOptional()
  @IsIn(['true', 'false'])
  confirmed?: string;

  @ApiPropertyOptional({ enum: ['true', 'false'], default: 'false' })
  @IsOptional()
  @IsIn(['true', 'false'])
  internal?: string;
}

export class AdminAttachmentUploadResultDto {
  id!: number;
}
