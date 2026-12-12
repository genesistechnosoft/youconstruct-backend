import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  MediaContext,
  MediaEntityType,
  ProductStatus,
  ProfessionalContentStatus,
  ReelAuthorType,
  ReelEngagementType,
} from '../../../generated/prisma/client.js';
import { formatMoney } from '../../common/utils/money.util';
import { MediaService } from '../media/media.service';
import {
  ReelCursorQueryDto,
  ReelFeedQueryDto,
} from './dto/reel-feed-query.dto';
import { ReelFilesService } from './reel-files.service';
import { ReelFilePair, ReelViewsService } from './reel-views.service';
import { ReelPublicRecord, ReelsRepository } from './reels.repository';

type Cursor = { at: Date; id: string };

/** Public feed, share links and viewer actions (views, likes, saves, shares). */
@Injectable()
export class ReelsFeedService {
  constructor(
    private readonly repo: ReelsRepository,
    private readonly views: ReelViewsService,
    private readonly files: ReelFilesService,
    private readonly mediaService: MediaService,
  ) {}

  // ── Reads ──────────────────────────────────────────────────────────────────

  async listFeed(query: ReelFeedQueryDto, viewerUserId?: string) {
    const cursor = this.decodeCursor(query.cursor);
    const rows = await this.repo.findPublicFeed({
      authorType: query.authorType,
      vendorProfileId: query.vendorId,
      professionalProfileId: query.professionalId,
      cursor: cursor && { publishedAt: cursor.at, id: cursor.id },
      limit: query.limit,
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const hasMore = rows.length > query.limit;

    return {
      message: 'Reels fetched successfully',
      data: await this.toPublicViews(page, viewerUserId),
      meta: {
        limit: query.limit,
        hasMore,
        nextCursor:
          hasMore && last?.publishedAt
            ? this.encodeCursor({ at: last.publishedAt, id: last.id })
            : null,
      },
    };
  }

  async getReel(reelId: string, viewerUserId?: string) {
    return this.respondOne(
      await this.repo.findPublicReel({ id: reelId }),
      viewerUserId,
    );
  }

  async getReelByCode(shortCode: string, viewerUserId?: string) {
    return this.respondOne(
      await this.repo.findPublicReel({ shortCode }),
      viewerUserId,
    );
  }

  /** Newest reels for the home page strip (anonymous view). */
  async getHomeStrip(limit: number) {
    const rows = await this.repo.findPublicFeed({ limit });
    return this.toPublicViews(rows.slice(0, limit));
  }

  listLiked(userId: string, query: ReelCursorQueryDto) {
    return this.listEngaged(userId, ReelEngagementType.LIKE, query);
  }

  listSaved(userId: string, query: ReelCursorQueryDto) {
    return this.listEngaged(userId, ReelEngagementType.SAVE, query);
  }

  // ── Viewer actions ─────────────────────────────────────────────────────────

  async recordView(reelId: string) {
    const viewCount = await this.repo.incrementCounter(reelId, 'viewCount');
    if (viewCount === null) {
      throw new NotFoundException('Reel not found');
    }
    return { message: 'View recorded', data: { id: reelId, viewCount } };
  }

  async recordShare(reelId: string) {
    const shareCount = await this.repo.incrementCounter(reelId, 'shareCount');
    if (shareCount === null) {
      throw new NotFoundException('Reel not found');
    }
    return { message: 'Share recorded', data: { id: reelId, shareCount } };
  }

  async setLike(reelId: string, userId: string, isLiked: boolean) {
    await this.requirePublicReel(reelId);
    const likeCount = await this.repo.setEngagement({
      reelId,
      userId,
      type: ReelEngagementType.LIKE,
      isActive: isLiked,
    });
    return {
      message: isLiked ? 'Reel liked' : 'Reel unliked',
      data: { id: reelId, isLikedByMe: isLiked, likeCount },
    };
  }

  async setSave(reelId: string, userId: string, isSaved: boolean) {
    await this.requirePublicReel(reelId);
    await this.repo.setEngagement({
      reelId,
      userId,
      type: ReelEngagementType.SAVE,
      isActive: isSaved,
    });
    // saveCount is author-only, so it is not returned here.
    return {
      message: isSaved ? 'Reel saved' : 'Reel removed from saved',
      data: { id: reelId, isSavedByMe: isSaved },
    };
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private async listEngaged(
    userId: string,
    type: ReelEngagementType,
    query: ReelCursorQueryDto,
  ) {
    const cursor = this.decodeCursor(query.cursor);
    const rows = await this.repo.findEngagedReels({
      userId,
      type,
      cursor: cursor && { activatedAt: cursor.at, id: cursor.id },
      limit: query.limit,
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const hasMore = rows.length > query.limit;

    return {
      message: 'Reels fetched successfully',
      data: await this.toPublicViews(
        page.map((row) => row.reel),
        userId,
      ),
      meta: {
        limit: query.limit,
        hasMore,
        nextCursor:
          hasMore && last
            ? this.encodeCursor({ at: last.activatedAt, id: last.id })
            : null,
      },
    };
  }

  private async respondOne(
    reel: ReelPublicRecord | null,
    viewerUserId?: string,
  ) {
    if (!reel) {
      throw new NotFoundException('Reel not found');
    }
    const [view] = await this.toPublicViews([reel], viewerUserId);
    return { message: 'Reel fetched successfully', data: view };
  }

  private async requirePublicReel(reelId: string) {
    const reel = await this.repo.findPublicReel({ id: reelId });
    if (!reel) {
      throw new NotFoundException('Reel not found');
    }
    return reel;
  }

  private async toPublicViews(
    reels: ReelPublicRecord[],
    viewerUserId?: string,
  ) {
    if (reels.length === 0) {
      return [];
    }
    const reelIds = reels.map((reel) => reel.id);
    const vendorIds = unique(reels.map((reel) => reel.vendorProfile?.id));
    const professionalIds = unique(
      reels.map((reel) => reel.professionalProfile?.id),
    );
    const productIds = unique(
      reels.flatMap((reel) => reel.productTags.map((tag) => tag.product.id)),
    );

    const [files, logos, photos, productImages, engagements] =
      await Promise.all([
        this.views.loadFiles(reelIds),
        this.mediaService.getContextFilesForEntities(
          MediaEntityType.VENDOR_PROFILE,
          vendorIds,
          MediaContext.LOGO,
        ),
        this.mediaService.getContextFilesForEntities(
          MediaEntityType.PROFESSIONAL_PROFILE,
          professionalIds,
          MediaContext.PROFILE_PHOTO,
        ),
        this.mediaService.getPrimaryImagesForEntities(
          MediaEntityType.PRODUCT,
          productIds,
        ),
        viewerUserId
          ? this.repo.findActiveEngagements(viewerUserId, reelIds)
          : Promise.resolve([]),
      ]);

    const liked = new Set(
      engagements
        .filter((item) => item.type === ReelEngagementType.LIKE)
        .map((item) => item.reelId),
    );
    const saved = new Set(
      engagements
        .filter((item) => item.type === ReelEngagementType.SAVE)
        .map((item) => item.reelId),
    );

    return Promise.all(
      reels.map(async (reel) => {
        const pair: ReelFilePair = files.get(reel.id) ?? {};
        const [videoUrl, posterUrl] = await Promise.all([
          pair.video
            ? this.files.urlFor({
                key: pair.video.originalKey,
                bucket: pair.video.bucket,
              })
            : null,
          pair.poster
            ? this.files.urlFor({
                key: pair.poster.originalKey,
                bucket: pair.poster.bucket,
              })
            : null,
        ]);

        const author =
          reel.authorType === ReelAuthorType.VENDOR && reel.vendorProfile
            ? {
                type: reel.authorType,
                id: reel.vendorProfile.id,
                name: reel.vendorProfile.businessName,
                slug: reel.vendorProfile.slug,
                avatarUrl: logos.get(reel.vendorProfile.id)?.url ?? null,
              }
            : {
                type: reel.authorType,
                id: reel.professionalProfile?.id ?? null,
                name: reel.professionalProfile?.displayName ?? null,
                slug: reel.professionalProfile?.slug ?? null,
                avatarUrl: reel.professionalProfile
                  ? (photos.get(reel.professionalProfile.id)?.url ?? null)
                  : null,
              };

        const project =
          reel.project &&
          reel.project.status === ProfessionalContentStatus.APPROVED &&
          reel.project.isActive &&
          !reel.project.deletedAt
            ? { id: reel.project.id, title: reel.project.title }
            : null;

        return {
          id: reel.id,
          shortCode: reel.shortCode,
          caption: reel.caption,
          videoUrl,
          posterUrl,
          mimeType: pair.video?.mimeType ?? null,
          durationSeconds: reel.durationSeconds,
          width: reel.width,
          height: reel.height,
          viewCount: reel.viewCount,
          likeCount: reel.likeCount,
          shareCount: reel.shareCount,
          isLikedByMe: liked.has(reel.id),
          isSavedByMe: saved.has(reel.id),
          publishedAt: reel.publishedAt,
          author,
          products: reel.productTags
            .map((tag) => tag.product)
            .filter(
              (product) =>
                product.status === ProductStatus.ACTIVE && !product.deletedAt,
            )
            .map((product) => ({
              id: product.id,
              name: product.name,
              slug: product.slug,
              displayPrice: product.variants[0]
                ? formatMoney(product.variants[0].sellingPrice)
                : null,
              imageUrl: productImages.get(product.id)?.url ?? null,
            })),
          project,
        };
      }),
    );
  }

  private encodeCursor(cursor: Cursor) {
    return Buffer.from(
      JSON.stringify({ at: cursor.at.toISOString(), id: cursor.id }),
    ).toString('base64url');
  }

  private decodeCursor(value?: string): Cursor | undefined {
    if (!value) {
      return undefined;
    }
    try {
      const parsed = JSON.parse(
        Buffer.from(value, 'base64url').toString('utf8'),
      ) as { at?: unknown; id?: unknown };
      const at = typeof parsed.at === 'string' ? new Date(parsed.at) : null;
      if (!at || Number.isNaN(at.getTime()) || typeof parsed.id !== 'string') {
        throw new Error('bad cursor');
      }
      return { at, id: parsed.id };
    } catch {
      throw new BadRequestException('Invalid cursor');
    }
  }
}

function unique(values: (string | undefined)[]) {
  return [...new Set(values.filter((value): value is string => !!value))];
}
