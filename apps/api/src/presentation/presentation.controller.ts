import {
  Body,
  Controller,
  Get,
  Head,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { PresentationService } from './presentation.service';
import { PresentationAuthGuard } from '../auth/presentation-auth.guard';
import { Info } from '../info.decorator';
import { InfoDto } from '../dto/info.dto';
import { HeartbeatDto } from '../dto/heartbeat.dto';
import {
  PresentationResolutionsResponseDto,
  SlideListResponseDto,
} from '../dto/slide.dto';
import { DEFAULT_PRESENTATION_RESOLUTION_KEY } from './presentation-resolutions';
import { sendStandaloneHtml } from '../render/standalone-html';

@Controller('presentation')
@ApiTags('presentation')
@UseGuards(PresentationAuthGuard)
export class PresentationController {
  constructor(private presentationService: PresentationService) {}

  @Get()
  async listSlides(
    @Info() info: InfoDto,
    @Query('resolution') resolution?: string,
  ): Promise<SlideListResponseDto> {
    return this.presentationService.listSlides(info.currentEvent, resolution);
  }

  // Called by sync-deck.sh once per poll pass so staff can see which Pis are
  // actively checking in (and their last IP) — separate from listSlides so a
  // heartbeat never depends on/blocks on deck-generation logic.
  @Post('heartbeat')
  async heartbeat(
    @Req() req: Request,
    @Body() body?: HeartbeatDto,
  ): Promise<void> {
    const account = req.user as { id: number };
    await this.presentationService.recordCheckin(
      account.id,
      req.ip ?? '',
      body?.deviceName ?? '',
    );
  }

  // Declared before `@Get(':key')`: Nest matches routes in declaration order
  // per HTTP method, so `resolutions` would otherwise be swallowed as
  // `key = 'resolutions'` by the dynamic route below.
  @Get('resolutions')
  getAllowedResolutions(): PresentationResolutionsResponseDto {
    return {
      resolutions: this.presentationService
        .getAllowedResolutions()
        .map((resolution) => ({ ...resolution })),
      default: DEFAULT_PRESENTATION_RESOLUTION_KEY,
    };
  }

  /**
   * The slide as a self-contained HTML document laid out for `resolution`.
   * `sync-deck.sh` downloads it and renders the PNG on the device itself
   * (headless Chromium), so the API never runs a browser. Answers 304 when
   * the caller already has this hash.
   */
  @Get(':key/html')
  @ApiProduces('text/html')
  async getSlideHtml(
    @Info() info: InfoDto,
    @Param('key') key: string,
    @Req() req: Request,
    @Res() res: Response,
    @Query('resolution') resolution?: string,
  ): Promise<void> {
    const { html, hash } = await this.presentationService.getSlideHtml(
      info.currentEvent,
      key,
      resolution,
    );

    const etag = `"${hash}"`;
    res.setHeader('ETag', etag);
    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return;
    }
    sendStandaloneHtml(res, html, 'no-cache');
  }

  // Hash-only lookup: lets a device check one slide without downloading it.
  @Head(':key')
  async getSlideMeta(
    @Info() info: InfoDto,
    @Param('key') key: string,
    @Res({ passthrough: true }) res: Response,
    @Query('resolution') resolution?: string,
  ) {
    const { hash } = await this.presentationService.getSlideMeta(
      info.currentEvent,
      key,
      resolution,
    );

    res.setHeader('ETag', `"${hash}"`);
    res.setHeader('Cache-Control', 'no-cache');
  }
}
