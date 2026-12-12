import { Injectable, Logger } from '@nestjs/common';
import {
  MediaBucket,
  ReelModerationAction,
} from '../../../generated/prisma/client.js';
import { PlatformSettingsService } from '../platform-settings/platform-settings.service';
import { ReelFilesService } from './reel-files.service';
import { ReelMediaRecord, ReelsRepository } from './reels.repository';
import { REEL_SETTINGS_NAMESPACE, REEL_SETTING_KEYS } from './reels.constants';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Status changes that also move files between buckets. Shared by author
 * flows (auto-approve, delete) and admin moderation.
 */
@Injectable()
export class ReelLifecycleService {
  private readonly logger = new Logger(ReelLifecycleService.name);

  constructor(
    private readonly repo: ReelsRepository,
    private readonly files: ReelFilesService,
    private readonly platformSettings: PlatformSettingsService,
  ) {}

  /**
   * PENDING_REVIEW -> PUBLISHED: copy files to the public bucket, then flip the
   * status. Returns false (files moved back) if the reel changed meanwhile.
   */
  async publish(input: {
    reelId: string;
    media: ReelMediaRecord[];
    actorUserId: string | null;
    action: ReelModerationAction;
  }) {
    const keys = input.media.map((media) => media.originalKey);
    try {
      await this.files.moveToPublic(keys);
    } catch (error) {
      // Put back any file that already moved so the reel stays reviewable.
      await this.files.moveToPrivate(keys).catch(() => undefined);
      throw error;
    }

    const isPublished = await this.repo.publish({
      reelId: input.reelId,
      actorUserId: input.actorUserId,
      action: input.action,
      mediaIds: input.media.map((media) => media.id),
    });
    if (!isPublished) {
      await this.files.moveToPrivate(keys);
    }
    return isPublished;
  }

  /**
   * Moves public files back to the private bucket after a reel stops being
   * public. The status change has already hidden the reel from feeds; a failure
   * here is logged and leaves media.bucket = PUBLIC for reconciliation.
   */
  async takeDownFiles(reelId: string, media: ReelMediaRecord[]) {
    const publicMedia = media.filter(
      (item) => item.bucket === MediaBucket.PUBLIC,
    );
    if (publicMedia.length === 0) {
      return;
    }
    try {
      await this.files.moveToPrivate(
        publicMedia.map((item) => item.originalKey),
      );
      await this.repo.setMediaBucket(
        publicMedia.map((item) => item.id),
        MediaBucket.PRIVATE,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.error(`Take-down of reel ${reelId} files failed: ${message}`);
    }
  }

  async retentionPurgeAfter() {
    const days = await this.platformSettings.getNumber(
      REEL_SETTINGS_NAMESPACE,
      REEL_SETTING_KEYS.RETENTION_DAYS,
    );
    return new Date(Date.now() + Math.max(days, 1) * DAY_MS);
  }
}
