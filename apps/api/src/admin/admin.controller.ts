import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiCookieAuth, ApiSecurity, ApiTags } from '@nestjs/swagger';
import {
  AdminAttachmentUploadDto,
  AdminAttachmentUploadResultDto,
} from '../dto/admin-attachment-upload.dto';
import { FloorplansOverviewDto } from '../dto/floorplans-overview.dto';
import { LoginAsLinkDto } from '../dto/login-as-link.dto';
import { MailTemplateContextRequestDto } from '../dto/mail-template-context.dto';
import { PresentationAssetsOverviewDto } from '../dto/presentation-assets.dto';
import { PreviewPresentationSlideDraftDto } from '../dto/presentation-preview.dto';
import { SlideListResponseDto } from '../dto/slide.dto';
import { MulterFile } from '../file-upload/multer-file.type';
import { AdminService } from './admin.service';
import type { SlideHtmlResult } from '../presentation/presentation.service';
import { MandatoryAdminCookieGuard } from '../auth/mandatory-admin-cookie.guard';

interface AdminRequestUser {
  adminUser?: {
    eventId?: number;
    email?: string;
  };
}

@Controller('admin')
@ApiTags('admin')
@ApiCookieAuth('admin-cookie')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('floorplans')
  @UseGuards(MandatoryAdminCookieGuard)
  listFloorplans(
    @Req() req: { user?: AdminRequestUser },
  ): Promise<FloorplansOverviewDto> {
    return this.adminService.listFloorplans(this.getEventId(req));
  }

  @Post('floorplans')
  @UseGuards(MandatoryAdminCookieGuard)
  @ApiSecurity('csrf')
  @UseInterceptors(FileInterceptor('file'))
  uploadFloorplan(
    @Req() req: { user?: AdminRequestUser },
    @UploadedFile() file: MulterFile,
  ): Promise<FloorplansOverviewDto> {
    return this.adminService.uploadFloorplan(this.getEventId(req), file);
  }

  @Post('floorplans/:filename/activate')
  @UseGuards(MandatoryAdminCookieGuard)
  @ApiSecurity('csrf')
  activateFloorplan(
    @Req() req: { user?: AdminRequestUser },
    @Param('filename') filename: string,
  ): Promise<FloorplansOverviewDto> {
    return this.adminService.activateFloorplan(this.getEventId(req), filename);
  }

  @Delete('floorplans/:filename')
  @UseGuards(MandatoryAdminCookieGuard)
  @ApiSecurity('csrf')
  deleteFloorplan(
    @Req() req: { user?: AdminRequestUser },
    @Param('filename') filename: string,
  ): Promise<FloorplansOverviewDto> {
    return this.adminService.deleteFloorplan(this.getEventId(req), filename);
  }

  @Post('mail-templates/context')
  @UseGuards(MandatoryAdminCookieGuard)
  @ApiSecurity('csrf')
  getMailTemplateContext(
    @Body() body: MailTemplateContextRequestDto,
  ): Promise<Record<string, unknown>> {
    return this.adminService.getMailTemplateContext(body);
  }

  @Post('presentation-slides/:id/image')
  @UseGuards(MandatoryAdminCookieGuard)
  @ApiSecurity('csrf')
  @UseInterceptors(FileInterceptor('file'))
  uploadPresentationSlideImage(
    @Req() req: { user?: AdminRequestUser },
    @Param('id') id: string,
    @UploadedFile() file: MulterFile,
  ): Promise<void> {
    return this.adminService.uploadPresentationSlideImage(
      this.getEventId(req),
      Number(id),
      file,
    );
  }

  /** Staff upload of a project attachment (the admin's "Create new" form). */
  @Post('attachments')
  @UseGuards(MandatoryAdminCookieGuard)
  @ApiSecurity('csrf')
  @UseInterceptors(FileInterceptor('file'))
  uploadAttachment(
    @Req() req: { user?: AdminRequestUser },
    @Body() body: AdminAttachmentUploadDto,
    @UploadedFile() file: MulterFile | undefined,
  ): Promise<AdminAttachmentUploadResultDto> {
    return this.adminService.uploadAttachment(this.getEventId(req), body, file);
  }

  /** "Log in as user": a short-lived login link for a user of the staff event. */
  @Post('users/:id/login-link')
  @UseGuards(MandatoryAdminCookieGuard)
  @ApiSecurity('csrf')
  createLoginAsLink(
    @Req() req: { user?: AdminRequestUser },
    @Param('id', ParseIntPipe) id: number,
  ): Promise<LoginAsLinkDto> {
    return this.adminService.createLoginAsLink(
      this.getEventId(req),
      id,
      req.user?.adminUser?.email ?? 'unknown',
    );
  }

  @Get('presentation-assets')
  @UseGuards(MandatoryAdminCookieGuard)
  listPresentationAssets(
    @Req() req: { user?: AdminRequestUser },
  ): Promise<PresentationAssetsOverviewDto> {
    return this.adminService.listPresentationAssets(this.getEventId(req));
  }

  @Post('presentation-assets')
  @UseGuards(MandatoryAdminCookieGuard)
  @ApiSecurity('csrf')
  @UseInterceptors(FileInterceptor('file'))
  uploadPresentationAsset(
    @Req() req: { user?: AdminRequestUser },
    @UploadedFile() file: MulterFile,
  ): Promise<PresentationAssetsOverviewDto> {
    return this.adminService.uploadPresentationAsset(
      this.getEventId(req),
      file,
    );
  }

  /**
   * The asset itself, for the admin's thumbnails (loaded in the browser with
   * the staff cookie, like attachment thumbnails). An uploaded SVG could
   * carry script, so the response forbids running or loading anything: it
   * can only be displayed.
   */
  @Get('presentation-assets/:filename')
  @UseGuards(MandatoryAdminCookieGuard)
  getPresentationAsset(
    @Req() req: { user?: AdminRequestUser },
    @Param('filename') filename: string,
    @Res({ passthrough: true })
    res: { setHeader(name: string, value: string): void },
  ): Promise<StreamableFile> {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox",
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    return this.adminService.getPresentationAssetFile(
      this.getEventId(req),
      filename,
    );
  }

  @Delete('presentation-assets/:filename')
  @UseGuards(MandatoryAdminCookieGuard)
  @ApiSecurity('csrf')
  deletePresentationAsset(
    @Req() req: { user?: AdminRequestUser },
    @Param('filename') filename: string,
  ): Promise<PresentationAssetsOverviewDto> {
    return this.adminService.deletePresentationAsset(
      this.getEventId(req),
      filename,
    );
  }

  @Get('presentation-slides/preview')
  @UseGuards(MandatoryAdminCookieGuard)
  listPresentationSlides(
    @Req() req: { user?: AdminRequestUser },
  ): Promise<SlideListResponseDto> {
    return this.adminService.listPresentationSlides(this.getEventId(req));
  }

  @Get('presentation-slides/preview/projects')
  @UseGuards(MandatoryAdminCookieGuard)
  listPresentationPreviewProjects(
    @Req() req: { user?: AdminRequestUser },
  ): Promise<{ id: number; name: string }[]> {
    return this.adminService.listPresentationPreviewProjects(
      this.getEventId(req),
    );
  }

  /**
   * JSON rather than a text/html page: the admin page handler fetches it
   * server-side and shows it in a sandboxed `srcdoc` iframe (the API's
   * `frame-ancestors 'self'` would block framing it from the admin origin).
   */
  @Get('presentation-slides/preview/:key/html')
  @UseGuards(MandatoryAdminCookieGuard)
  getPresentationSlideHtml(
    @Req() req: { user?: AdminRequestUser },
    @Param('key') key: string,
  ): Promise<SlideHtmlResult> {
    return this.adminService.getPresentationSlideHtml(
      this.getEventId(req),
      key,
    );
  }

  @Post('presentation-slides/preview/draft')
  @UseGuards(MandatoryAdminCookieGuard)
  @ApiSecurity('csrf')
  previewPresentationSlideDraft(
    @Req() req: { user?: AdminRequestUser },
    @Body() body: PreviewPresentationSlideDraftDto,
  ): Promise<{ html: string }> {
    return this.adminService.previewPresentationSlideDraft(
      this.getEventId(req),
      body,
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
