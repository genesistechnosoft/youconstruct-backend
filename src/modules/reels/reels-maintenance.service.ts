import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Queue } from 'bullmq';
import {
  DEFAULT_QUEUE_JOB_OPTIONS,
  REELS_MAINTENANCE_QUEUE,
} from '../../queue/queue.constants';
import { ReelFilesService } from './reel-files.service';
import { ReelLifecycleService } from './reel-lifecycle.service';
import { ReelViewsService } from './reel-views.service';
import { ReelsRepository } from './reels.repository';

export const REELS_MAINTENANCE_JOBS = {
  PURGE_EXPIRED: 'purge-expired-reels',
  CLEANUP_UPLOADS: 'cleanup-abandoned-uploads',
  REPAIR_PUBLIC_FILES: 'repair-leaked-public-files',
} as const;

export type ReelsMaintenanceJobName =
  (typeof REELS_MAINTENANCE_JOBS)[keyof typeof REELS_MAINTENANCE_JOBS];

const HOUR_MS = 60 * 60 * 1000;
const BATCH_SIZE = 100;
/** Caps one run so a large backlog is worked off over several runs. */
const MAX_BATCHES_PER_RUN = 10;
/** Unfinished uploads are given up 24h after their upload URLs expired. */
const ABANDONED_UPLOAD_GRACE_MS = 24 * HOUR_MS;
const LEAK_LOOKBACK_MS = 7 * 24 * HOUR_MS;
const SCHEDULE_TIMEZONE = 'Asia/Kolkata';

/**
 * Background housekeeping for reels:
 *  - purge files of closed reels once their retention ends (legal holds skipped),
 *  - give up on uploads that were never completed,
 *  - move files back to private if a take-down failed half way.
 */
@Injectable()
export class ReelsMaintenanceService implements OnModuleInit {
  private readonly logger = new Logger(ReelsMaintenanceService.name);

  constructor(
    private readonly repo: ReelsRepository,
    private readonly files: ReelFilesService,
    private readonly views: ReelViewsService,
    private readonly lifecycle: ReelLifecycleService,
    @InjectQueue(REELS_MAINTENANCE_QUEUE)
    private readonly queue: Queue,
  ) {}

  /** Idempotent: every instance upserts the same scheduler ids. */
  async onModuleInit() {
    const jobOptions = {
      attempts: 1,
      removeOnComplete: DEFAULT_QUEUE_JOB_OPTIONS.removeOnComplete,
      removeOnFail: DEFAULT_QUEUE_JOB_OPTIONS.removeOnFail,
    };
    try {
      await this.queue.upsertJobScheduler(
        REELS_MAINTENANCE_JOBS.PURGE_EXPIRED,
        { pattern: '0 3 * * *', tz: SCHEDULE_TIMEZONE },
        { name: REELS_MAINTENANCE_JOBS.PURGE_EXPIRED, opts: jobOptions },
      );
      await this.queue.upsertJobScheduler(
        REELS_MAINTENANCE_JOBS.CLEANUP_UPLOADS,
        { pattern: '15 * * * *', tz: SCHEDULE_TIMEZONE },
        { name: REELS_MAINTENANCE_JOBS.CLEANUP_UPLOADS, opts: jobOptions },
      );
      await this.queue.upsertJobScheduler(
        REELS_MAINTENANCE_JOBS.REPAIR_PUBLIC_FILES,
        { pattern: '45 * * * *', tz: SCHEDULE_TIMEZONE },
        { name: REELS_MAINTENANCE_JOBS.REPAIR_PUBLIC_FILES, opts: jobOptions },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.error(
        `Could not register reels maintenance jobs: ${message}`,
      );
    }
  }

  run(name: string) {
    switch (name) {
      case REELS_MAINTENANCE_JOBS.PURGE_EXPIRED:
        return this.purgeExpired();
      case REELS_MAINTENANCE_JOBS.CLEANUP_UPLOADS:
        return this.cleanupAbandonedUploads();
      case REELS_MAINTENANCE_JOBS.REPAIR_PUBLIC_FILES:
        return this.repairLeakedPublicFiles();
      default:
        this.logger.warn(`Unknown reels maintenance job "${name}"`);
        return Promise.resolve({ processed: 0, failed: 0 });
    }
  }

  /** Daily. Deletes retained files whose purgeAfter has passed; rows and history stay. */
  async purgeExpired() {
    let processed = 0;
    let failed = 0;
    const now = new Date();

    for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch++) {
      const candidates = await this.repo.findPurgeCandidates(now, BATCH_SIZE);
      if (candidates.length === 0) break;

      for (const reel of candidates) {
        if (!(await this.repo.claimPurge(reel.id, now))) {
          continue; // Legal hold set or already purged meanwhile.
        }
        const media = await this.loadMedia(reel.id);
        try {
          await this.files.deleteEverywhere(
            media.map((item) => item.originalKey),
          );
        } catch (error) {
          await this.repo.releasePurgeClaim(reel.id);
          failed++;
          this.logError(`Purge of reel ${reel.id} failed`, error);
          continue;
        }
        await this.repo.completePurge({
          reelId: reel.id,
          status: reel.status,
          mediaIds: media.map((item) => item.id),
        });
        processed++;
      }
      // Failed items stay eligible; stop instead of re-reading them in a loop.
      if (failed > 0 || candidates.length < BATCH_SIZE) break;
    }

    this.logSummary('Reel retention purge', processed, failed);
    return { processed, failed };
  }

  /** Hourly. Uploads not completed within 24h of their URLs expiring become FAILED. */
  async cleanupAbandonedUploads() {
    let processed = 0;
    let failed = 0;
    const expiredBefore = new Date(Date.now() - ABANDONED_UPLOAD_GRACE_MS);

    for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch++) {
      const reels = await this.repo.findAbandonedUploads(
        expiredBefore,
        BATCH_SIZE,
      );
      if (reels.length === 0) break;

      for (const reel of reels) {
        const media = await this.loadMedia(reel.id);
        try {
          await this.files.deleteEverywhere(
            media.map((item) => item.originalKey),
          );
          await this.repo.markUploadFailed({
            reelId: reel.id,
            actorUserId: null,
            code: 'UPLOAD_ABANDONED',
            reason: 'Upload was not completed in time',
            mediaIds: media.map((item) => item.id),
          });
          processed++;
        } catch (error) {
          failed++;
          this.logError(`Cleanup of upload ${reel.id} failed`, error);
        }
      }
      if (failed > 0 || reels.length < BATCH_SIZE) break;
    }

    this.logSummary('Abandoned reel upload cleanup', processed, failed);
    return { processed, failed };
  }

  /** Hourly. Re-runs take-downs that left files in the public bucket. */
  async repairLeakedPublicFiles() {
    const reelIds = await this.repo.findReelsWithLeakedPublicFiles(
      new Date(Date.now() - LEAK_LOOKBACK_MS),
      BATCH_SIZE,
    );
    let processed = 0;
    for (const reelId of reelIds) {
      // takeDownFiles logs its own failures and leaves the row for the next run.
      await this.lifecycle.takeDownFiles(reelId, await this.loadMedia(reelId));
      processed++;
    }
    this.logSummary('Leaked public reel file repair', processed, 0);
    return { processed, failed: 0 };
  }

  private async loadMedia(reelId: string) {
    const pair = (await this.views.loadFiles([reelId])).get(reelId) ?? {};
    return [pair.video, pair.poster].filter((item) => item !== undefined);
  }

  private logSummary(label: string, processed: number, failed: number) {
    if (processed > 0 || failed > 0) {
      this.logger.log(`${label}: ${processed} done, ${failed} failed`);
    }
  }

  private logError(message: string, error: unknown) {
    const reason = error instanceof Error ? error.message : 'Unknown error';
    this.logger.error(`${message}: ${reason}`);
  }
}
