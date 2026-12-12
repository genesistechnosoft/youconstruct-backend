import { Injectable } from '@nestjs/common';
import {
  MediaContext,
  MediaProcessingStatus,
  ReelAuthorType,
} from '../../../generated/prisma/client.js';
import { ReelFilesService } from './reel-files.service';
import {
  ReelAdminRecord,
  ReelMediaLinkRecord,
  ReelMediaRecord,
  ReelModerationEventRecord,
  ReelOwnerRecord,
  ReelsRepository,
} from './reels.repository';

export type ReelFilePair = {
  video?: ReelMediaRecord;
  poster?: ReelMediaRecord;
};

/** Builds API views of reels (owner + admin), including file URLs. */
@Injectable()
export class ReelViewsService {
  constructor(
    private readonly repo: ReelsRepository,
    private readonly files: ReelFilesService,
  ) {}

  /** Video + poster per reel id, in one query. */
  async loadFiles(reelIds: string[]) {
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

  pickFiles(links: ReelMediaLinkRecord[]): ReelFilePair {
    return {
      video: links.find((link) => link.context === MediaContext.REEL)?.media,
      poster: links.find((link) => link.context === MediaContext.THUMBNAIL)
        ?.media,
    };
  }

  async loadOwnerView(reel: ReelOwnerRecord) {
    const files = await this.loadFiles([reel.id]);
    return this.toOwnerView(reel, files.get(reel.id));
  }

  async toOwnerView(reel: ReelOwnerRecord, files: ReelFilePair = {}) {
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

  /** Owner view plus author, actors, retention and legal hold. Products / project are always present. */
  async toAdminView(reel: ReelAdminRecord, files: ReelFilePair = {}) {
    const base = await this.toOwnerView(reel, files);
    const author =
      reel.authorType === ReelAuthorType.VENDOR && reel.vendorProfile
        ? {
            type: reel.authorType,
            profileId: reel.vendorProfile.id,
            name: reel.vendorProfile.businessName,
            slug: reel.vendorProfile.slug,
            ownerUserId: reel.vendorProfile.userId,
          }
        : reel.professionalProfile
          ? {
              type: reel.authorType,
              profileId: reel.professionalProfile.id,
              name: reel.professionalProfile.displayName,
              slug: reel.professionalProfile.slug,
              ownerUserId: reel.professionalProfile.userId,
            }
          : null;

    return {
      ...base,
      products: reel.productTags.map((tag) => tag.product),
      project: reel.project,
      author,
      createdBy: reel.createdBy,
      reviewedBy: reel.reviewedBy,
      removedBy: reel.removedBy,
      legalHold: {
        isOnLegalHold: reel.isOnLegalHold,
        reason: reel.legalHoldReason,
        setBy: reel.legalHoldBy,
        setAt: reel.legalHoldAt,
      },
      deletedAt: reel.deletedAt,
      purgeAfter: reel.purgeAfter,
      purgedAt: reel.purgedAt,
    };
  }

  toHistoryView(events: ReelModerationEventRecord[]) {
    return events.map((event) => ({
      id: event.id,
      action: event.action,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      actor: event.actor,
      reason: event.reason,
      metadata: event.metadata,
      createdAt: event.createdAt,
    }));
  }
}
