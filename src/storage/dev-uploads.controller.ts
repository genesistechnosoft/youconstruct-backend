import {
  BadRequestException,
  Controller,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../common/decorators/public.decorator';
import { StorageService } from './storage.service';

/**
 * Local-driver stand-in for R2 presigned URLs. Every route returns 404 unless
 * STORAGE_DRIVER=local, so it is inert in production.
 */
@ApiExcludeController()
@Public()
@Controller('dev/uploads')
export class DevUploadsController {
  constructor(private readonly storageService: StorageService) {}

  @Put(':token')
  @HttpCode(200)
  async upload(
    @Param('token') token: string,
    @Headers('content-type') contentType: string | undefined,
    @Headers('content-length') contentLength: string | undefined,
    @Req() req: Request,
  ) {
    this.assertEnabled();
    const length = Number(contentLength);
    if (!Number.isInteger(length) || length <= 0) {
      throw new BadRequestException('Content-Length is required');
    }
    await this.storageService.acceptSignedUpload({
      token,
      contentType,
      contentLength: length,
      body: req,
    });
    return { message: 'Upload stored', data: null };
  }

  @Get(':token')
  async download(@Param('token') token: string, @Res() res: Response) {
    this.assertEnabled();
    const file = await this.storageService.resolveSignedDownload(token);
    if (file.mimeType) {
      res.type(file.mimeType);
    }
    res.sendFile(file.filePath);
  }

  private assertEnabled() {
    if (!this.storageService.isLocalSigningEnabled) {
      throw new NotFoundException();
    }
  }
}
