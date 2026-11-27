import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express/multer';
import {
  ApiCookieAuth,
  ApiProduces,
  ApiQuery,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { MandatoryAdminCookieGuard } from '../auth/mandatory-admin-cookie.guard';
import { MulterFile } from '../file-upload/multer-file.type';
import {
  CertificateAssetsOverviewDto,
  ParticipantCertificateStatusDto,
  PreviewCertificateDraftDto,
  PreviewCertificateDraftResponseDto,
} from '../dto/certificate.dto';
import { CertificateService } from './certificate.service';
import { sendStandaloneHtml } from '../render/standalone-html';

interface AdminRequestUser {
  adminUser?: {
    eventId?: number;
  };
}

@Controller()
@ApiTags('admin')
@ApiCookieAuth('admin-cookie')
export class CertificateController {
  constructor(private readonly certificateService: CertificateService) {}

  @Get('admin/certificates/status')
  @UseGuards(MandatoryAdminCookieGuard)
  listStatus(
    @Req() req: { user?: AdminRequestUser },
  ): Promise<ParticipantCertificateStatusDto[]> {
    return this.certificateService.listParticipantStatus(this.getEventId(req));
  }

  @Post('admin/certificates/preview')
  @UseGuards(MandatoryAdminCookieGuard)
  @ApiSecurity('csrf')
  async previewDraft(
    @Req() req: { user?: AdminRequestUser },
    @Body() body: PreviewCertificateDraftDto,
  ): Promise<PreviewCertificateDraftResponseDto> {
    const html = await this.certificateService.previewCertificateDraft(
      this.getEventId(req),
      body,
    );
    return { html };
  }

  /**
   * Printable page with every matching certificate (one A4-landscape page
   * each); the browser's "Save as PDF" produces the PDF. No query = the whole
   * event.
   */
  @Get('admin/certificates/print')
  @UseGuards(MandatoryAdminCookieGuard)
  @ApiProduces('text/html')
  @ApiQuery({ name: 'projectId', required: false, type: Number })
  @ApiQuery({ name: 'language', required: false, type: String })
  async printCertificates(
    @Req() req: { user?: AdminRequestUser },
    @Res() res: Response,
    @Query('projectId') projectId?: string,
    @Query('language') language?: string,
  ): Promise<void> {
    const html = await this.certificateService.getCertificatePrintHtml(
      this.getEventId(req),
      {
        projectId: parseOptionalId(projectId, 'projectId'),
        language: language?.trim() || undefined,
      },
    );
    sendStandaloneHtml(res, html);
  }

  @Get('admin/certificates/:projectId/:userId/print')
  @UseGuards(MandatoryAdminCookieGuard)
  @ApiProduces('text/html')
  async printCertificate(
    @Req() req: { user?: AdminRequestUser },
    @Param('projectId', ParseIntPipe) projectId: number,
    @Param('userId', ParseIntPipe) userId: number,
    @Res() res: Response,
  ): Promise<void> {
    const html = await this.certificateService.getCertificatePrintHtml(
      this.getEventId(req),
      { projectId, userId },
    );
    sendStandaloneHtml(res, html);
  }

  @Get('admin/certificates/assets')
  @UseGuards(MandatoryAdminCookieGuard)
  listAssets(
    @Req() req: { user?: AdminRequestUser },
  ): Promise<CertificateAssetsOverviewDto> {
    return this.certificateService.listCertificateAssets(this.getEventId(req));
  }

  @Post('admin/certificates/assets')
  @UseGuards(MandatoryAdminCookieGuard)
  @ApiSecurity('csrf')
  @UseInterceptors(FileInterceptor('file'))
  uploadAsset(
    @Req() req: { user?: AdminRequestUser },
    @UploadedFile() file: MulterFile,
  ): Promise<CertificateAssetsOverviewDto> {
    return this.certificateService.uploadCertificateAsset(
      this.getEventId(req),
      file,
    );
  }

  @Delete('admin/certificates/assets/:filename')
  @UseGuards(MandatoryAdminCookieGuard)
  @ApiSecurity('csrf')
  deleteAsset(
    @Req() req: { user?: AdminRequestUser },
    @Param('filename') filename: string,
  ): Promise<CertificateAssetsOverviewDto> {
    return this.certificateService.deleteCertificateAsset(
      this.getEventId(req),
      filename,
    );
  }

  private getEventId(req: { user?: AdminRequestUser }): number {
    const eventId = req.user?.adminUser?.eventId;
    if (!eventId) {
      throw new BadRequestException('No event selected');
    }
    return eventId;
  }
}

function parseOptionalId(
  value: string | undefined,
  name: string,
): number | undefined {
  if (value === undefined || value === '') {
    return undefined;
  }
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new BadRequestException(`${name} must be a positive integer`);
  }
  return id;
}
