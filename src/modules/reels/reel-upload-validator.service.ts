import { Injectable } from '@nestjs/common';
import sharp from 'sharp';
import { MediaBucket } from '../../../generated/prisma/client.js';
import { domainBadRequest } from '../../common/errors/domain-exception';
import { DOMAIN_ERROR_CODES } from '../../common/errors/domain-error-code';
import { StorageService } from '../../storage/storage.service';
import {
  Mp4HeaderError,
  Mp4HeaderInfo,
  readMp4Header,
} from './reel-video-header.parser';
import {
  REEL_ALLOWED_AUDIO_CODECS,
  REEL_ALLOWED_VIDEO_CODECS,
  REEL_MAX_AVERAGE_BITRATE,
  REEL_MAX_VIDEO_SIDE,
  REEL_POSTER_MAX_SIDE,
  REEL_POSTER_MIN_SIDE,
} from './reels.constants';

export type ReelVideoLimits = {
  minDurationSeconds: number;
  maxDurationSeconds: number;
};

/** Why an uploaded file was refused. `code` goes into the error details. */
export class ReelUploadRejection {
  constructor(
    readonly field: 'video' | 'poster',
    readonly code: string,
    readonly message: string,
  ) {}

  toException() {
    return domainBadRequest(
      this.field === 'video'
        ? DOMAIN_ERROR_CODES.REEL_VIDEO_INVALID
        : DOMAIN_ERROR_CODES.REEL_POSTER_INVALID,
      this.message,
      [{ field: this.field, code: this.code, message: this.message }],
    );
  }
}

const POSTER_FORMAT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/**
 * Checks uploaded reel files from their headers only: no transcoding and no
 * full download of the video.
 */
@Injectable()
export class ReelUploadValidatorService {
  constructor(private readonly storageService: StorageService) {}

  async validateVideo(
    key: string,
    bucket: MediaBucket,
    sizeBytes: number,
    limits: ReelVideoLimits,
  ): Promise<Mp4HeaderInfo | ReelUploadRejection> {
    let info: Mp4HeaderInfo;
    try {
      info = await readMp4Header(
        (start, end) =>
          this.storageService.getObjectRange(key, bucket, start, end),
        sizeBytes,
      );
    } catch (error) {
      if (error instanceof Mp4HeaderError) {
        return new ReelUploadRejection('video', error.code, error.message);
      }
      throw error;
    }

    if (!REEL_ALLOWED_VIDEO_CODECS.includes(info.videoCodec)) {
      return new ReelUploadRejection(
        'video',
        'UNSUPPORTED_VIDEO_CODEC',
        'Video must be encoded as H.264',
      );
    }
    if (
      info.audioCodec !== null &&
      !REEL_ALLOWED_AUDIO_CODECS.includes(info.audioCodec)
    ) {
      return new ReelUploadRejection(
        'video',
        'UNSUPPORTED_AUDIO_CODEC',
        'Audio must be AAC',
      );
    }
    if (info.durationSeconds < limits.minDurationSeconds) {
      return new ReelUploadRejection(
        'video',
        'TOO_SHORT',
        `Reels must be at least ${limits.minDurationSeconds} seconds long`,
      );
    }
    // Small tolerance: encoders often pad the last frame.
    if (info.durationSeconds > limits.maxDurationSeconds + 0.5) {
      return new ReelUploadRejection(
        'video',
        'TOO_LONG',
        `Reels can be at most ${limits.maxDurationSeconds} seconds long`,
      );
    }
    if (
      info.width <= 0 ||
      info.height <= 0 ||
      Math.max(info.width, info.height) > REEL_MAX_VIDEO_SIDE
    ) {
      return new ReelUploadRejection(
        'video',
        'RESOLUTION_TOO_HIGH',
        `Video resolution must be at most ${REEL_MAX_VIDEO_SIDE}px on the longest side`,
      );
    }
    const averageBitrate = (sizeBytes * 8) / info.durationSeconds;
    if (averageBitrate > REEL_MAX_AVERAGE_BITRATE) {
      return new ReelUploadRejection(
        'video',
        'BITRATE_TOO_HIGH',
        'Video is not compressed enough; compress it before uploading',
      );
    }

    return info;
  }

  async validatePoster(
    key: string,
    bucket: MediaBucket,
    mimeType: string,
  ): Promise<{ width: number; height: number } | ReelUploadRejection> {
    const buffer = await this.storageService.getObject(key, bucket);
    let metadata: sharp.Metadata;
    try {
      metadata = await sharp(buffer).metadata();
    } catch {
      return new ReelUploadRejection(
        'poster',
        'NOT_AN_IMAGE',
        'Poster is not a valid image',
      );
    }

    if (metadata.format !== POSTER_FORMAT_BY_MIME[mimeType]) {
      return new ReelUploadRejection(
        'poster',
        'TYPE_MISMATCH',
        'Poster file type does not match its content',
      );
    }
    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;
    if (
      Math.min(width, height) < REEL_POSTER_MIN_SIDE ||
      Math.max(width, height) > REEL_POSTER_MAX_SIDE
    ) {
      return new ReelUploadRejection(
        'poster',
        'BAD_DIMENSIONS',
        `Poster must be between ${REEL_POSTER_MIN_SIDE}px and ${REEL_POSTER_MAX_SIDE}px on each side`,
      );
    }
    return { width, height };
  }
}
