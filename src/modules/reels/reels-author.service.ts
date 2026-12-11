import { randomInt, randomUUID } from 'node:crypto';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  MediaAccessLevel,
  MediaContext,
  MediaFileType,
  MediaOwnerType,
  MediaProcessingStatus,
  MediaBucket,
  ProfessionalOnboardingStatus,
  ReelAuthorType,
  ReelModerationAction,
  ReelStatus,
} from '../../../generated/prisma/client.js';
import {
  domainBadRequest,
  domainForbidden,
} from '../../common/errors/domain-exception';
import { DOMAIN_ERROR_CODES } from '../../common/errors/domain-error-code';
import { paginationMeta } from '../../common/utils/pagination.util';
import { StorageService } from '../../storage/storage.service';
import { PlatformSettingsService } from '../platform-settings/platform-settings.service';
import { ReelPosterFileDto, ReelVideoFileDto } from './dto/create-reel.dto';
import { ReelFiltersDto } from './dto/reel-filters.dto';
import { ReelFilesService } from './reel-files.service';
import { ReelLifecycleService } from './reel-lifecycle.service';
import {
  ReelUploadRejection,
  ReelUploadValidatorService,
} from './reel-upload-validator.service';
import {
  ReelAuthor,
  ReelMediaLinkRecord,
  ReelMediaRecord,
  ReelOwnerRecord,
  ReelsRepository,
} from './reels.repository';
import {
  REEL_SETTINGS_NAMESPACE,
  REEL_SETTING_KEYS,
  REEL_SHORT_CODE_ALPHABET,
  REEL_SHORT_CODE_LENGTH,
  REEL_UPLOAD_URL_EXPIRES_SECONDS,
} from './reels.constants';

export type CreateReelInput = {
  caption?: string | null;
  video: ReelVideoFileDto;
  poster: ReelPosterFileDto;
  productIds?: string[];
  projectId?: string;
};

export type UpdateReelInput = {
  caption?: string | null;
  productIds?: string[];
  projectId?: string | null;
};

type ReelFilePair = { video?: ReelMediaRecord; poster?: ReelMediaRecord };

const DAY_MS = 24 * 60 * 60 * 1000;
const MB = 1024 * 1024;

const EDITABLE_STATUSES: ReelStatus[] = [
  ReelStatus.UPLOADING,
  ReelStatus.PENDING_REVIEW,
  ReelStatus.PUBLISHED,
];

/** Vendor / professional reel flows. Controllers resolve the author from the active context. */
@Injectable()
export class ReelsAuthorService {
  private readonly logger = new Logger(ReelsAuthorService.name);

  constructor(
    private readonly repo: ReelsRepository,
    private readonly files: ReelFilesService,
    private readonly lifecycle: ReelLifecycleService,
    private readonly validator: ReelUploadValidatorService,
    private readonly platformSettings: PlatformSettingsService,
    private readonly storageService: StorageService,
  ) {}

  // ── Reads (allowed even when not approved / suspended) ─────────────────────

  async listMyReels(author: ReelAuthor, filters: ReelFiltersDto) {
    const { items, total } = await this.repo.findOwnerReels(author, filters);
    const media = await this.groupMedia(items.map((item) => item.id));
    return {
      message: 'Reels fetched successfully',
      data: await Promise.all(
        items.map((item) => this.toOwnerView(item, media.get(item.id))),
      ),
      meta: paginationMeta(filters.page, filters.limit, total),
    };
  }

  async getMyReel(author: ReelAuthor, reelId: string) {
    const reel = await this.requireOwnerReel(author, reelId);
    return {
      message: 'Reel fetched successfully',
      data: await this.loadOwnerView(reel),
    };
  }

  // ── Upload flow ────────────────────────────────────────────────────────────

  async createReel(author: ReelAuthor, userId: string, input: CreateReelInput) {
    await this.requireCanPost(author);
    await this.assertUploadAllowed(author, input.video.sizeBytes);
    const links = await this.resolveLinks(author, {
      productIds: input.productIds,
      projectId: input.projectId,
    });

    const reelId = randomUUID();
    const { videoKey, posterKey } = this.files.buildKeys(
      reelId,
      input.poster.mimeType,
    );
    const ownerType =
      author.type === ReelAuthorType.VENDOR
        ? MediaOwnerType.VENDOR
        : MediaOwnerType.PROFESSIONAL;
    // PRIVATE access level keeps reel files out of the store media library.
    const mediaBase = {
      uploadedBy: userId,
      ownerType,
      ownerId: author.profileId,
      storageDriver: this.storageService.driver,
      accessLevel: MediaAccessLevel.PRIVATE,
      bucket: MediaBucket.PRIVATE,
      processingStatus: MediaProcessingStatus.PENDING,
    };
    const uploadExpiresAt = new Date(
      Date.now() + REEL_UPLOAD_URL_EXPIRES_SECONDS * 1000,
    );

    await this.repo.createWithUploads({
      reelId,
      author,
      createdByUserId: userId,
      caption: input.caption ?? null,
      projectId: links.projectId ?? null,
      productIds: links.productIds ?? [],
      uploadExpiresAt,
      generateShortCode: () => this.generateShortCode(),
      video: {
        ...mediaBase,
        id: randomUUID(),
        fileName: videoKey.split('/').pop()!,
        originalName: 'reel.mp4',
        fileType: MediaFileType.VIDEO,
        mimeType: input.video.mimeType,
        sizeBytes: input.video.sizeBytes,
        originalKey: videoKey,
      },
      poster: {
        ...mediaBase,
        id: randomUUID(),
        fileName: posterKey.split('/').pop()!,
        originalName: `poster${posterKey.slice(posterKey.lastIndexOf('.'))}`,
        fileType: MediaFileType.IMAGE,
        mimeType: input.poster.mimeType,
        sizeBytes: input.poster.sizeBytes,
        originalKey: posterKey,
      },
    });

    const [videoUpload, posterUpload] = await Promise.all([
      this.files.createUploadUrl(
        videoKey,
        input.video.mimeType,
        input.video.sizeBytes,
      ),
      this.files.createUploadUrl(
        posterKey,
        input.poster.mimeType,
        input.poster.sizeBytes,
      ),
    ]);
    const reel = await this.requireOwnerReel(author, reelId);

    return {
      message: 'Reel created. Upload the files, then call complete.',
      data: {
        reel: await this.loadOwnerView(reel),
        upload: {
          video: {
            url: videoUpload.url,
            method: videoUpload.method,
            headers: videoUpload.headers,
          },
          poster: {
            url: posterUpload.url,
            method: posterUpload.method,
            headers: posterUpload.headers,
          },
          expiresAt: uploadExpiresAt,
        },
      },
    };
  }

  async completeUpload(author: ReelAuthor, userId: string, reelId: string) {
    const reel = await this.requireOwnerReel(author, reelId);
    if (
      reel.status === ReelStatus.PENDING_REVIEW ||
      reel.status === ReelStatus.PUBLISHED
    ) {
      return {
        message: 'Reel already submitted',
        data: await this.loadOwnerView(reel),
      };
    }
    if (reel.status !== ReelStatus.UPLOADING) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.REEL_NOT_EDITABLE,
        'This reel can no longer be completed; create a new reel',
      );
    }
    await this.requireCanPost(author);

    const files = this.pickFiles(await this.repo.findReelMedia([reel.id]));
    const { video, poster } = files;
    if (!video || !poster) {
      throw new NotFoundException('Reel files not found');
    }

    const [videoHead, posterHead] = await Promise.all([
      this.files.headObject({ key: video.originalKey, bucket: video.bucket }),
      this.files.headObject({ key: poster.originalKey, bucket: poster.bucket }),
    ]);
    const missing = [
      ...(videoHead ? [] : ['video']),
      ...(posterHead ? [] : ['poster']),
    ];
    if (missing.length > 0) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.REEL_UPLOAD_INCOMPLETE,
        `Upload not finished: ${missing.join(' and ')} missing`,
        missing.map((field) => ({
          field,
          code: 'NOT_UPLOADED',
          message: `${field} file has not been uploaded`,
        })),
      );
    }
    if (videoHead!.sizeBytes !== video.sizeBytes) {
      return this.rejectUpload(
        reel.id,
        userId,
        files,
        new ReelUploadRejection(
          'video',
          'SIZE_MISMATCH',
          'Uploaded video size does not match the declared size',
        ),
      );
    }
    if (posterHead!.sizeBytes !== poster.sizeBytes) {
      return this.rejectUpload(
        reel.id,
        userId,
        files,
        new ReelUploadRejection(
          'poster',
          'SIZE_MISMATCH',
          'Uploaded poster size does not match the declared size',
        ),
      );
    }

    const [minDurationSeconds, maxDurationSeconds] = await Promise.all([
      this.setting(REEL_SETTING_KEYS.MIN_DURATION_SECONDS),
      this.setting(REEL_SETTING_KEYS.MAX_DURATION_SECONDS),
    ]);
    const videoInfo = await this.validator.validateVideo(
      video.originalKey,
      video.bucket,
      video.sizeBytes,
      { minDurationSeconds, maxDurationSeconds },
    );
    if (videoInfo instanceof ReelUploadRejection) {
      return this.rejectUpload(reel.id, userId, files, videoInfo);
    }
    const posterInfo = await this.validator.validatePoster(
      poster.originalKey,
      poster.bucket,
      poster.mimeType,
    );
    if (posterInfo instanceof ReelUploadRejection) {
      return this.rejectUpload(reel.id, userId, files, posterInfo);
    }

    const isValidated = await this.repo.markUploadValidated({
      reelId: reel.id,
      actorUserId: userId,
      durationSeconds: videoInfo.durationSeconds,
      width: videoInfo.width,
      height: videoInfo.height,
      video: { id: video.id, width: videoInfo.width, height: videoInfo.height },
      poster: { id: poster.id, ...posterInfo },
    });

    let message = 'Reel submitted for review';
    if (isValidated && (await this.isAutoApproveEnabled())) {
      try {
        const isPublished = await this.lifecycle.publish({
          reelId: reel.id,
          media: [video, poster],
          actorUserId: null,
          action: ReelModerationAction.AUTO_APPROVED,
        });
        if (isPublished) {
          message = 'Reel published';
        }
      } catch (error) {
        // Stays PENDING_REVIEW; an admin can still approve it.
        const reason = error instanceof Error ? error.message : 'Unknown error';
        this.logger.error(`Auto-approve of reel ${reel.id} failed: ${reason}`);
      }
    }

    return {
      message,
      data: await this.loadOwnerView(
        await this.requireOwnerReel(author, reelId),
      ),
    };
  }

  // ── Edit / delete ──────────────────────────────────────────────────────────

  /** Edits go live immediately once a reel is approved (no re-review). */
  async updateReel(
    author: ReelAuthor,
    userId: string,
    reelId: string,
    input: UpdateReelInput,
  ) {
    const reel = await this.requireOwnerReel(author, reelId);
    if (!EDITABLE_STATUSES.includes(reel.status)) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.REEL_NOT_EDITABLE,
        'Only uploading, pending or published reels can be edited',
      );
    }
    await this.requireCanPost(author);

    const links = await this.resolveLinks(author, {
      productIds: input.productIds,
      projectId: input.projectId ?? undefined,
    });

    const changedFields: string[] = [];
    if (input.caption !== undefined && input.caption !== reel.caption) {
      changedFields.push('caption');
    }
    const currentProductIds = reel.productTags.map((tag) => tag.product.id);
    if (
      links.productIds !== undefined &&
      links.productIds.join(',') !== currentProductIds.join(',')
    ) {
      changedFields.push('productIds');
    }
    const nextProjectId =
      input.projectId === null ? null : (links.projectId ?? undefined);
    if (nextProjectId !== undefined && nextProjectId !== reel.projectId) {
      changedFields.push('projectId');
    }

    if (changedFields.length > 0) {
      await this.repo.updateDetails({
        reelId: reel.id,
        actorUserId: userId,
        ...(changedFields.includes('caption') && {
          caption: input.caption ?? null,
        }),
        ...(changedFields.includes('productIds') && {
          productIds: links.productIds,
        }),
        ...(changedFields.includes('projectId') && {
          projectId: nextProjectId,
        }),
        changedFields,
      });
    }

    return {
      message:
        changedFields.length > 0 ? 'Reel updated successfully' : 'No changes',
      data: await this.loadOwnerView(
        await this.requireOwnerReel(author, reelId),
      ),
    };
  }

  /**
   * Owner delete. Submitted reels are kept privately for the retention period
   * as evidence; reels that never finished uploading are removed right away.
   * Already-closed reels (rejected / removed / failed) are only hidden from the list.
   */
  async deleteReel(author: ReelAuthor, userId: string, reelId: string) {
    const reel = await this.requireOwnerReel(author, reelId);
    const files = await this.repo.findReelMedia([reel.id]);
    const media = files.map((link) => link.media);

    switch (reel.status) {
      case ReelStatus.UPLOADING: {
        await this.files.deleteEverywhere(
          media.map((item) => item.originalKey),
        );
        await this.markDeleted(reel, userId, media, null, true);
        break;
      }
      case ReelStatus.PENDING_REVIEW: {
        const purgeAfter = await this.lifecycle.retentionPurgeAfter();
        await this.markDeleted(reel, userId, media, purgeAfter, false);
        break;
      }
      case ReelStatus.PUBLISHED: {
        const purgeAfter = await this.lifecycle.retentionPurgeAfter();
        await this.markDeleted(reel, userId, media, purgeAfter, false);
        await this.lifecycle.takeDownFiles(reel.id, media);
        break;
      }
      default: {
        await this.repo.hideFromOwner(reel.id);
      }
    }

    return { message: 'Reel deleted successfully', data: { id: reel.id } };
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private async markDeleted(
    reel: ReelOwnerRecord,
    userId: string,
    media: ReelMediaRecord[],
    purgeAfter: Date | null,
    filesDeleted: boolean,
  ) {
    const isDeleted = await this.repo.markDeletedByOwner({
      reelId: reel.id,
      fromStatus: reel.status,
      actorUserId: userId,
      purgeAfter,
      filesDeleted,
      mediaIds: media.map((item) => item.id),
    });
    if (!isDeleted) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.REEL_NOT_EDITABLE,
        'Reel changed while deleting; refresh and try again',
      );
    }
  }

  private async rejectUpload(
    reelId: string,
    userId: string,
    files: ReelFilePair,
    rejection: ReelUploadRejection,
  ): Promise<never> {
    const media = [files.video, files.poster].filter(
      (item): item is ReelMediaRecord => item !== undefined,
    );
    await this.files.deleteEverywhere(media.map((item) => item.originalKey));
    await this.repo.markUploadFailed({
      reelId,
      actorUserId: userId,
      code: rejection.code,
      reason: rejection.message,
      mediaIds: media.map((item) => item.id),
    });
    throw rejection.toException();
  }

  private async requireCanPost(author: ReelAuthor) {
    if (author.type === ReelAuthorType.VENDOR) {
      const vendor = await this.repo.findVendorAuthor(author.profileId);
      if (!vendor?.isApproved) {
        throw domainForbidden(
          DOMAIN_ERROR_CODES.VENDOR_NOT_APPROVED,
          'Your store must be approved before posting reels',
        );
      }
      return;
    }

    const professional = await this.repo.findProfessionalAuthor(
      author.profileId,
    );
    if (
      professional?.onboardingStatus === ProfessionalOnboardingStatus.SUSPENDED
    ) {
      throw domainForbidden(
        DOMAIN_ERROR_CODES.PROFESSIONAL_SUSPENDED,
        'Your professional profile is suspended',
      );
    }
    if (
      professional?.onboardingStatus !== ProfessionalOnboardingStatus.APPROVED
    ) {
      throw domainForbidden(
        DOMAIN_ERROR_CODES.PROFESSIONAL_NOT_APPROVED,
        'Your professional profile must be approved before posting reels',
      );
    }
  }

  private async assertUploadAllowed(
    author: ReelAuthor,
    videoSizeBytes: number,
  ) {
    const [maxUploadMb, dailyLimit, maxPending] = await Promise.all([
      this.setting(REEL_SETTING_KEYS.MAX_UPLOAD_MB),
      this.setting(REEL_SETTING_KEYS.DAILY_UPLOAD_LIMIT),
      this.setting(REEL_SETTING_KEYS.MAX_PENDING_PER_AUTHOR),
    ]);

    if (videoSizeBytes > maxUploadMb * MB) {
      throw new ReelUploadRejection(
        'video',
        'FILE_TOO_LARGE',
        `Video file must be at most ${maxUploadMb} MB`,
      ).toException();
    }

    const [createdToday, awaitingReview] = await Promise.all([
      this.repo.countCreatedSince(author, new Date(Date.now() - DAY_MS)),
      this.repo.countAwaitingReview(author),
    ]);
    if (createdToday >= dailyLimit) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.REEL_DAILY_LIMIT_REACHED,
        `You can post at most ${dailyLimit} reels in 24 hours`,
      );
    }
    if (awaitingReview >= maxPending) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.REEL_PENDING_LIMIT_REACHED,
        `You already have ${awaitingReview} reels waiting for review`,
      );
    }
  }

  /** Validates link targets. Undefined means "not provided"; returns the ids to store. */
  private async resolveLinks(
    author: ReelAuthor,
    input: { productIds?: string[]; projectId?: string },
  ) {
    if (author.type === ReelAuthorType.VENDOR) {
      if (input.productIds === undefined || input.productIds.length === 0) {
        return { productIds: input.productIds };
      }
      const found = await this.repo.findTaggableProducts(
        author.profileId,
        input.productIds,
      );
      if (found.length !== input.productIds.length) {
        throw domainBadRequest(
          DOMAIN_ERROR_CODES.REEL_LINK_INVALID,
          'Tagged products must be your own active products',
        );
      }
      return { productIds: input.productIds };
    }

    if (input.projectId === undefined) {
      return { projectId: undefined };
    }
    const project = await this.repo.findLinkableProject(
      author.profileId,
      input.projectId,
    );
    if (!project) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.REEL_LINK_INVALID,
        'Linked project must be one of your approved, active projects',
      );
    }
    return { projectId: project.id };
  }

  private async requireOwnerReel(author: ReelAuthor, reelId: string) {
    const reel = await this.repo.findOwnerReel(author, reelId);
    if (!reel) {
      throw new NotFoundException('Reel not found');
    }
    return reel;
  }

  private async loadOwnerView(reel: ReelOwnerRecord) {
    const media = await this.groupMedia([reel.id]);
    return this.toOwnerView(reel, media.get(reel.id));
  }

  private async groupMedia(reelIds: string[]) {
    const links = await this.repo.findReelMedia(reelIds);
    const linksByReel = new Map<string, ReelMediaLinkRecord[]>();
    for (const link of links) {
      const reelLinks = linksByReel.get(link.entityId) ?? [];
      reelLinks.push(link);
      linksByReel.set(link.entityId, reelLinks);
    }
    const grouped = new Map<string, ReelFilePair>();
    for (const [reelId, reelLinks] of linksByReel) {
      grouped.set(reelId, this.pickFiles(reelLinks));
    }
    return grouped;
  }

  private pickFiles(links: ReelMediaLinkRecord[]): ReelFilePair {
    return {
      video: links.find((link) => link.context === MediaContext.REEL)?.media,
      poster: links.find((link) => link.context === MediaContext.THUMBNAIL)
        ?.media,
    };
  }

  private async toOwnerView(reel: ReelOwnerRecord, files: ReelFilePair = {}) {
    const fileUrl = async (media?: ReelMediaRecord) =>
      media?.processingStatus === MediaProcessingStatus.READY && !reel.purgedAt
        ? this.files.urlFor({ key: media.originalKey, bucket: media.bucket })
        : null;

    const [videoUrl, posterUrl] = await Promise.all([
      fileUrl(files.video),
      fileUrl(files.poster),
    ]);

    return {
      id: reel.id,
      shortCode: reel.shortCode,
      authorType: reel.authorType,
      status: reel.status,
      caption: reel.caption,
      failureReason: reel.failureReason,
      rejectionReason: reel.rejectionReason,
      removalReason: reel.removalReason,
      durationSeconds: reel.durationSeconds,
      width: reel.width,
      height: reel.height,
      viewCount: reel.viewCount,
      likeCount: reel.likeCount,
      saveCount: reel.saveCount,
      shareCount: reel.shareCount,
      video: files.video
        ? {
            url: videoUrl,
            mimeType: files.video.mimeType,
            sizeBytes: files.video.sizeBytes,
          }
        : null,
      posterUrl,
      ...(reel.authorType === ReelAuthorType.VENDOR
        ? { products: reel.productTags.map((tag) => tag.product) }
        : { project: reel.project }),
      createdByUserId: reel.createdByUserId,
      uploadExpiresAt: reel.uploadExpiresAt,
      publishedAt: reel.publishedAt,
      reviewedAt: reel.reviewedAt,
      removedAt: reel.removedAt,
      createdAt: reel.createdAt,
      updatedAt: reel.updatedAt,
    };
  }

  private generateShortCode() {
    let code = '';
    for (let i = 0; i < REEL_SHORT_CODE_LENGTH; i++) {
      code +=
        REEL_SHORT_CODE_ALPHABET[randomInt(REEL_SHORT_CODE_ALPHABET.length)];
    }
    return code;
  }

  private setting(key: string) {
    return this.platformSettings.getNumber(REEL_SETTINGS_NAMESPACE, key);
  }

  private isAutoApproveEnabled() {
    return this.platformSettings.getBoolean(
      REEL_SETTINGS_NAMESPACE,
      REEL_SETTING_KEYS.AUTO_APPROVE_ENABLED,
    );
  }
}
