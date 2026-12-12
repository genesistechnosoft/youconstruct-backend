import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  MediaBucket,
  MediaContext,
  MediaEntityType,
  MediaProcessingStatus,
  Prisma,
  ProductStatus,
  ProfessionalContentStatus,
  ProfessionalOnboardingStatus,
  ReelAuthorType,
  ReelEngagementType,
  ReelModerationAction,
  ReelStatus,
} from '../../../generated/prisma/client.js';
import { paginate } from '../../common/utils/pagination.util';
import { PrismaService } from '../../prisma/prisma.service';
import { AdminReelFiltersDto } from './dto/admin-reel-filters.dto';
import { ReelFiltersDto } from './dto/reel-filters.dto';

export type ReelAuthor = {
  type: ReelAuthorType;
  profileId: string;
};

const REEL_OWNER_SELECT = {
  id: true,
  authorType: true,
  vendorProfileId: true,
  professionalProfileId: true,
  createdByUserId: true,
  shortCode: true,
  caption: true,
  projectId: true,
  status: true,
  failureReason: true,
  rejectionReason: true,
  removalReason: true,
  reviewedAt: true,
  removedAt: true,
  publishedAt: true,
  durationSeconds: true,
  width: true,
  height: true,
  viewCount: true,
  likeCount: true,
  saveCount: true,
  shareCount: true,
  uploadExpiresAt: true,
  purgeAfter: true,
  purgedAt: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  project: {
    select: { id: true, title: true, status: true, isActive: true },
  },
  productTags: {
    orderBy: { sortOrder: 'asc' },
    select: {
      product: {
        select: { id: true, name: true, slug: true, status: true },
      },
    },
  },
} as const satisfies Prisma.ReelSelect;

export type ReelOwnerRecord = Prisma.ReelGetPayload<{
  select: typeof REEL_OWNER_SELECT;
}>;

const USER_REF_SELECT = { select: { id: true, name: true } } as const;

const REEL_ADMIN_SELECT = {
  ...REEL_OWNER_SELECT,
  isOnLegalHold: true,
  legalHoldReason: true,
  legalHoldAt: true,
  vendorProfile: {
    select: { id: true, businessName: true, slug: true, userId: true },
  },
  professionalProfile: {
    select: { id: true, displayName: true, slug: true, userId: true },
  },
  createdBy: USER_REF_SELECT,
  reviewedBy: USER_REF_SELECT,
  removedBy: USER_REF_SELECT,
  legalHoldBy: USER_REF_SELECT,
} as const satisfies Prisma.ReelSelect;

export type ReelAdminRecord = Prisma.ReelGetPayload<{
  select: typeof REEL_ADMIN_SELECT;
}>;

const REEL_EVENT_SELECT = {
  id: true,
  action: true,
  fromStatus: true,
  toStatus: true,
  reason: true,
  metadata: true,
  createdAt: true,
  actor: USER_REF_SELECT,
} as const satisfies Prisma.ReelModerationEventSelect;

export type ReelModerationEventRecord = Prisma.ReelModerationEventGetPayload<{
  select: typeof REEL_EVENT_SELECT;
}>;

/** Published reels whose author is still approved and not deleted. */
const PUBLIC_REEL_WHERE: Prisma.ReelWhereInput = {
  status: ReelStatus.PUBLISHED,
  deletedAt: null,
  OR: [
    {
      authorType: ReelAuthorType.VENDOR,
      vendorProfile: { is: { isApproved: true, deletedAt: null } },
    },
    {
      authorType: ReelAuthorType.PROFESSIONAL,
      professionalProfile: {
        is: {
          onboardingStatus: ProfessionalOnboardingStatus.APPROVED,
          deletedAt: null,
        },
      },
    },
  ],
};

const REEL_PUBLIC_SELECT = {
  id: true,
  shortCode: true,
  authorType: true,
  caption: true,
  durationSeconds: true,
  width: true,
  height: true,
  viewCount: true,
  likeCount: true,
  shareCount: true,
  publishedAt: true,
  vendorProfile: { select: { id: true, businessName: true, slug: true } },
  professionalProfile: {
    select: { id: true, displayName: true, slug: true },
  },
  project: {
    select: {
      id: true,
      title: true,
      status: true,
      isActive: true,
      deletedAt: true,
    },
  },
  productTags: {
    orderBy: { sortOrder: 'asc' },
    select: {
      product: {
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          deletedAt: true,
          variants: {
            where: { isActive: true, deletedAt: null },
            orderBy: [{ sellingPrice: 'asc' }, { isDefault: 'desc' }],
            take: 1,
            select: { sellingPrice: true },
          },
        },
      },
    },
  },
} as const satisfies Prisma.ReelSelect;

export type ReelPublicRecord = Prisma.ReelGetPayload<{
  select: typeof REEL_PUBLIC_SELECT;
}>;

export type ReelFeedCursor = { publishedAt: Date; id: string };

export type ReelFeedQuery = {
  authorType?: ReelAuthorType;
  vendorProfileId?: string;
  professionalProfileId?: string;
  cursor?: ReelFeedCursor;
  limit: number;
};

export type EngagementCursor = { activatedAt: Date; id: string };

const ENGAGEMENT_COUNTER: Record<
  ReelEngagementType,
  'likeCount' | 'saveCount'
> = {
  [ReelEngagementType.LIKE]: 'likeCount',
  [ReelEngagementType.SAVE]: 'saveCount',
};

const REEL_MEDIA_LINK_SELECT = {
  entityId: true,
  context: true,
  media: {
    select: {
      id: true,
      fileType: true,
      mimeType: true,
      sizeBytes: true,
      width: true,
      height: true,
      durationSeconds: true,
      originalKey: true,
      bucket: true,
      processingStatus: true,
    },
  },
} as const satisfies Prisma.MediaLinkSelect;

export type ReelMediaLinkRecord = Prisma.MediaLinkGetPayload<{
  select: typeof REEL_MEDIA_LINK_SELECT;
}>;

export type ReelMediaRecord = ReelMediaLinkRecord['media'];

export type CreateReelInput = {
  reelId: string;
  author: ReelAuthor;
  createdByUserId: string;
  caption: string | null;
  projectId: string | null;
  productIds: string[];
  uploadExpiresAt: Date;
  video: Prisma.MediaUncheckedCreateInput;
  poster: Prisma.MediaUncheckedCreateInput;
  generateShortCode: () => string;
};

const SHORT_CODE_ATTEMPTS = 3;

/** Closed states whose files are kept for the retention period. */
const RETAINED_STATUSES: ReelStatus[] = [
  ReelStatus.REJECTED,
  ReelStatus.REMOVED_BY_ADMIN,
  ReelStatus.DELETED_BY_OWNER,
];

@Injectable()
export class ReelsRepository {
  constructor(private readonly prisma: PrismaService) {}

  // ── Authors ────────────────────────────────────────────────────────────────

  findVendorAuthor(vendorProfileId: string) {
    return this.prisma.vendorProfile.findFirst({
      where: { id: vendorProfileId, deletedAt: null },
      select: { id: true, userId: true, isApproved: true },
    });
  }

  findProfessionalAuthor(professionalProfileId: string) {
    return this.prisma.professionalProfile.findFirst({
      where: { id: professionalProfileId, deletedAt: null },
      select: { id: true, userId: true, onboardingStatus: true },
    });
  }

  countCreatedSince(author: ReelAuthor, since: Date) {
    return this.prisma.reel.count({
      where: { ...this.authorWhere(author), createdAt: { gte: since } },
    });
  }

  countAwaitingReview(author: ReelAuthor) {
    return this.prisma.reel.count({
      where: {
        ...this.authorWhere(author),
        deletedAt: null,
        status: { in: [ReelStatus.UPLOADING, ReelStatus.PENDING_REVIEW] },
      },
    });
  }

  // ── Link targets ───────────────────────────────────────────────────────────

  findTaggableProducts(vendorProfileId: string, productIds: string[]) {
    return this.prisma.product.findMany({
      where: {
        id: { in: productIds },
        vendorId: vendorProfileId,
        status: ProductStatus.ACTIVE,
        deletedAt: null,
      },
      select: { id: true },
    });
  }

  findLinkableProject(professionalProfileId: string, projectId: string) {
    return this.prisma.professionalProject.findFirst({
      where: {
        id: projectId,
        professionalId: professionalProfileId,
        status: ProfessionalContentStatus.APPROVED,
        isActive: true,
        deletedAt: null,
      },
      select: { id: true },
    });
  }

  // ── Reads ──────────────────────────────────────────────────────────────────

  findOwnerReel(author: ReelAuthor, reelId: string) {
    return this.prisma.reel.findFirst({
      where: { id: reelId, ...this.authorWhere(author), deletedAt: null },
      select: REEL_OWNER_SELECT,
    });
  }

  async findOwnerReels(author: ReelAuthor, filters: ReelFiltersDto) {
    const { skip, take } = paginate(filters.page, filters.limit);
    const where: Prisma.ReelWhereInput = {
      ...this.authorWhere(author),
      deletedAt: null,
      ...(filters.status && { status: filters.status }),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.reel.findMany({
        where,
        select: REEL_OWNER_SELECT,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.reel.count({ where }),
    ]);
    return { items, total };
  }

  findReelMedia(reelIds: string[]) {
    if (reelIds.length === 0) {
      return Promise.resolve([] as ReelMediaLinkRecord[]);
    }
    return this.prisma.mediaLink.findMany({
      where: {
        entityType: MediaEntityType.REEL,
        entityId: { in: reelIds },
        deletedAt: null,
        media: { deletedAt: null },
      },
      select: REEL_MEDIA_LINK_SELECT,
    });
  }

  // ── Public reads ───────────────────────────────────────────────────────────

  /** Newest first, keyset-paginated. Fetches limit + 1 so the caller can tell if there is more. */
  findPublicFeed(query: ReelFeedQuery) {
    const where: Prisma.ReelWhereInput = {
      AND: [
        PUBLIC_REEL_WHERE,
        {
          ...(query.authorType && { authorType: query.authorType }),
          ...(query.vendorProfileId && {
            vendorProfileId: query.vendorProfileId,
          }),
          ...(query.professionalProfileId && {
            professionalProfileId: query.professionalProfileId,
          }),
        },
        ...(query.cursor
          ? [
              {
                OR: [
                  { publishedAt: { lt: query.cursor.publishedAt } },
                  {
                    publishedAt: query.cursor.publishedAt,
                    id: { lt: query.cursor.id },
                  },
                ],
              },
            ]
          : []),
      ],
    };
    return this.prisma.reel.findMany({
      where,
      select: REEL_PUBLIC_SELECT,
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
    });
  }

  findPublicReel(where: { id: string } | { shortCode: string }) {
    return this.prisma.reel.findFirst({
      where: { AND: [PUBLIC_REEL_WHERE, where] },
      select: REEL_PUBLIC_SELECT,
    });
  }

  /** Ids (of the given ones) this user currently likes / saves. */
  async findActiveEngagements(userId: string, reelIds: string[]) {
    if (reelIds.length === 0) {
      return [];
    }
    return this.prisma.reelEngagement.findMany({
      where: { userId, reelId: { in: reelIds }, deletedAt: null },
      select: { reelId: true, type: true },
    });
  }

  /** The user's liked / saved reels that are still public, most recently liked / saved first. */
  async findEngagedReels(input: {
    userId: string;
    type: ReelEngagementType;
    cursor?: EngagementCursor;
    limit: number;
  }) {
    const rows = await this.prisma.reelEngagement.findMany({
      where: {
        userId: input.userId,
        type: input.type,
        deletedAt: null,
        reel: PUBLIC_REEL_WHERE,
        ...(input.cursor && {
          OR: [
            { activatedAt: { lt: input.cursor.activatedAt } },
            {
              activatedAt: input.cursor.activatedAt,
              id: { lt: input.cursor.id },
            },
          ],
        }),
      },
      orderBy: [{ activatedAt: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: {
        id: true,
        activatedAt: true,
        reel: { select: REEL_PUBLIC_SELECT },
      },
    });
    return rows;
  }

  // ── Public writes ──────────────────────────────────────────────────────────

  /** +1 view / share on a published reel. Returns the new count, or null if not public. */
  async incrementCounter(reelId: string, field: 'viewCount' | 'shareCount') {
    const { count } = await this.prisma.reel.updateMany({
      where: { AND: [PUBLIC_REEL_WHERE, { id: reelId }] },
      data: { [field]: { increment: 1 } },
    });
    if (count === 0) {
      return null;
    }
    const reel = await this.prisma.reel.findUniqueOrThrow({
      where: { id: reelId },
      select: { viewCount: true, shareCount: true },
    });
    return reel[field];
  }

  /**
   * Turns a like / save on or off. The counter on reels changes only when the
   * state flips, inside the same transaction, so retries and double taps are safe.
   * Returns the current counter value.
   */
  async setEngagement(input: {
    reelId: string;
    userId: string;
    type: ReelEngagementType;
    isActive: boolean;
  }) {
    const counter = ENGAGEMENT_COUNTER[input.type];
    const key = {
      reelId_userId_type: {
        reelId: input.reelId,
        userId: input.userId,
        type: input.type,
      },
    };

    const run = () =>
      this.prisma.$transaction(async (tx) => {
        let isFlipped = false;
        if (input.isActive) {
          const existing = await tx.reelEngagement.findUnique({
            where: key,
            select: { deletedAt: true },
          });
          if (!existing) {
            await tx.reelEngagement.create({
              data: {
                reelId: input.reelId,
                userId: input.userId,
                type: input.type,
              },
            });
            isFlipped = true;
          } else if (existing.deletedAt) {
            const { count } = await tx.reelEngagement.updateMany({
              where: { ...key.reelId_userId_type, deletedAt: { not: null } },
              data: { deletedAt: null, activatedAt: new Date() },
            });
            isFlipped = count === 1;
          }
        } else {
          const { count } = await tx.reelEngagement.updateMany({
            where: { ...key.reelId_userId_type, deletedAt: null },
            data: { deletedAt: new Date() },
          });
          isFlipped = count === 1;
        }

        const reel = isFlipped
          ? await tx.reel.update({
              where: { id: input.reelId },
              data: {
                [counter]: input.isActive ? { increment: 1 } : { decrement: 1 },
              },
              select: { likeCount: true, saveCount: true },
            })
          : await tx.reel.findUniqueOrThrow({
              where: { id: input.reelId },
              select: { likeCount: true, saveCount: true },
            });
        return reel[counter];
      });

    try {
      return await run();
    } catch (error) {
      // Two first-time likes raced on create: the other one won, so re-read.
      if (this.isUniqueViolation(error)) {
        return run();
      }
      throw error;
    }
  }

  // ── Admin reads ────────────────────────────────────────────────────────────

  /** Includes owner-deleted reels; admins see every reel. */
  findByIdForAdmin(reelId: string) {
    return this.prisma.reel.findUnique({
      where: { id: reelId },
      select: REEL_ADMIN_SELECT,
    });
  }

  async findForAdmin(filters: AdminReelFiltersDto) {
    const { skip, take } = paginate(filters.page, filters.limit);
    const search = filters.search?.trim();
    const where: Prisma.ReelWhereInput = {
      // Unfinished uploads are noise in the queue unless asked for.
      status: filters.status ?? { not: ReelStatus.UPLOADING },
      ...(filters.authorType && { authorType: filters.authorType }),
      ...(filters.vendorProfileId && {
        vendorProfileId: filters.vendorProfileId,
      }),
      ...(filters.professionalProfileId && {
        professionalProfileId: filters.professionalProfileId,
      }),
      ...(filters.isOnLegalHold !== undefined && {
        isOnLegalHold: filters.isOnLegalHold,
      }),
      ...(search && {
        OR: [
          { shortCode: search },
          { caption: { contains: search, mode: 'insensitive' } },
          {
            vendorProfile: {
              businessName: { contains: search, mode: 'insensitive' },
            },
          },
          {
            professionalProfile: {
              displayName: { contains: search, mode: 'insensitive' },
            },
          },
        ],
      }),
    };
    // The review queue is first-in, first-out; everything else newest first.
    const orderBy: Prisma.ReelOrderByWithRelationInput =
      filters.status === ReelStatus.PENDING_REVIEW
        ? { updatedAt: 'asc' }
        : { createdAt: 'desc' };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.reel.findMany({
        where,
        select: REEL_ADMIN_SELECT,
        orderBy,
        skip,
        take,
      }),
      this.prisma.reel.count({ where }),
    ]);
    return { items, total };
  }

  findModerationEvents(reelId: string) {
    return this.prisma.reelModerationEvent.findMany({
      where: { reelId },
      select: REEL_EVENT_SELECT,
      orderBy: { createdAt: 'asc' },
    });
  }

  // ── Writes ─────────────────────────────────────────────────────────────────

  /** Creates the reel, its two media rows, their links and product tags in one transaction. */
  async createWithUploads(input: CreateReelInput) {
    for (let attempt = 1; ; attempt++) {
      try {
        await this.prisma.$transaction(async (tx) => {
          await tx.reel.create({
            data: {
              id: input.reelId,
              authorType: input.author.type,
              ...this.authorData(input.author),
              createdByUserId: input.createdByUserId,
              shortCode: input.generateShortCode(),
              caption: input.caption,
              projectId: input.projectId,
              status: ReelStatus.UPLOADING,
              uploadExpiresAt: input.uploadExpiresAt,
            },
            select: { id: true },
          });

          await tx.media.createMany({ data: [input.video, input.poster] });
          await tx.mediaLink.createMany({
            data: [
              this.linkData(input.reelId, input.video.id!, MediaContext.REEL),
              this.linkData(
                input.reelId,
                input.poster.id!,
                MediaContext.THUMBNAIL,
              ),
            ],
          });

          if (input.productIds.length > 0) {
            await tx.reelProductTag.createMany({
              data: input.productIds.map((productId, index) => ({
                reelId: input.reelId,
                productId,
                sortOrder: index,
              })),
            });
          }
        });
        return;
      } catch (error) {
        // The only unique value generated here that can collide is shortCode.
        if (this.isUniqueViolation(error) && attempt < SHORT_CODE_ATTEMPTS) {
          continue;
        }
        this.handlePrismaError(error);
      }
    }
  }

  /** UPLOADING -> PENDING_REVIEW. Returns false if another request moved it first. */
  markUploadValidated(input: {
    reelId: string;
    actorUserId: string;
    durationSeconds: number;
    width: number;
    height: number;
    video: { id: string; width: number; height: number };
    poster: { id: string; width: number; height: number };
  }) {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.reel.updateMany({
        where: {
          id: input.reelId,
          status: ReelStatus.UPLOADING,
          deletedAt: null,
        },
        data: {
          status: ReelStatus.PENDING_REVIEW,
          durationSeconds: input.durationSeconds,
          width: input.width,
          height: input.height,
          uploadExpiresAt: null,
        },
      });
      if (count === 0) {
        return false;
      }

      await tx.media.update({
        where: { id: input.video.id },
        data: {
          processingStatus: MediaProcessingStatus.READY,
          width: input.video.width,
          height: input.video.height,
          durationSeconds: input.durationSeconds,
        },
      });
      await tx.media.update({
        where: { id: input.poster.id },
        data: {
          processingStatus: MediaProcessingStatus.READY,
          width: input.poster.width,
          height: input.poster.height,
        },
      });
      await tx.reelModerationEvent.create({
        data: {
          reelId: input.reelId,
          action: ReelModerationAction.SUBMITTED,
          fromStatus: ReelStatus.UPLOADING,
          toStatus: ReelStatus.PENDING_REVIEW,
          actorUserId: input.actorUserId,
        },
      });
      return true;
    });
  }

  /** UPLOADING -> FAILED. Files are deleted by the caller, so the media rows are retired too. */
  markUploadFailed(input: {
    reelId: string;
    actorUserId: string | null;
    code: string;
    reason: string;
    mediaIds: string[];
  }) {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const { count } = await tx.reel.updateMany({
        where: {
          id: input.reelId,
          status: ReelStatus.UPLOADING,
          deletedAt: null,
        },
        data: {
          status: ReelStatus.FAILED,
          failureReason: input.reason.slice(0, 500),
          uploadExpiresAt: null,
          purgedAt: now,
        },
      });
      if (count === 0) {
        return false;
      }

      await this.retireMedia(tx, input.reelId, input.mediaIds, now);
      await tx.reelModerationEvent.create({
        data: {
          reelId: input.reelId,
          action: ReelModerationAction.FAILED,
          fromStatus: ReelStatus.UPLOADING,
          toStatus: ReelStatus.FAILED,
          actorUserId: input.actorUserId,
          reason: input.reason.slice(0, 500),
          metadata: { code: input.code },
        },
      });
      return true;
    });
  }

  /** PENDING_REVIEW -> PUBLISHED. Call after the files are in the public bucket. */
  publish(input: {
    reelId: string;
    actorUserId: string | null;
    action: ReelModerationAction;
    mediaIds: string[];
  }) {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const { count } = await tx.reel.updateMany({
        where: {
          id: input.reelId,
          status: ReelStatus.PENDING_REVIEW,
          deletedAt: null,
        },
        data: {
          status: ReelStatus.PUBLISHED,
          publishedAt: now,
          reviewedAt: now,
          reviewedByUserId: input.actorUserId,
        },
      });
      if (count === 0) {
        return false;
      }

      await tx.media.updateMany({
        where: { id: { in: input.mediaIds } },
        data: { bucket: MediaBucket.PUBLIC },
      });
      await tx.reelModerationEvent.create({
        data: {
          reelId: input.reelId,
          action: input.action,
          fromStatus: ReelStatus.PENDING_REVIEW,
          toStatus: ReelStatus.PUBLISHED,
          actorUserId: input.actorUserId,
        },
      });
      return true;
    });
  }

  /** PENDING_REVIEW -> REJECTED. Files stay private until purgeAfter. */
  reject(input: {
    reelId: string;
    actorUserId: string;
    reason: string;
    purgeAfter: Date;
  }) {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const { count } = await tx.reel.updateMany({
        where: { id: input.reelId, status: ReelStatus.PENDING_REVIEW },
        data: {
          status: ReelStatus.REJECTED,
          rejectionReason: input.reason,
          reviewedAt: now,
          reviewedByUserId: input.actorUserId,
          purgeAfter: input.purgeAfter,
        },
      });
      if (count === 0) {
        return false;
      }
      await tx.reelModerationEvent.create({
        data: {
          reelId: input.reelId,
          action: ReelModerationAction.REJECTED,
          fromStatus: ReelStatus.PENDING_REVIEW,
          toStatus: ReelStatus.REJECTED,
          actorUserId: input.actorUserId,
          reason: input.reason,
        },
      });
      return true;
    });
  }

  /** PUBLISHED -> REMOVED_BY_ADMIN. Hides the reel at once; the caller moves the files. */
  removeByAdmin(input: {
    reelId: string;
    actorUserId: string;
    reason: string;
    purgeAfter: Date;
  }) {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const { count } = await tx.reel.updateMany({
        where: { id: input.reelId, status: ReelStatus.PUBLISHED },
        data: {
          status: ReelStatus.REMOVED_BY_ADMIN,
          removalReason: input.reason,
          removedAt: now,
          removedByUserId: input.actorUserId,
          purgeAfter: input.purgeAfter,
        },
      });
      if (count === 0) {
        return false;
      }
      await tx.reelModerationEvent.create({
        data: {
          reelId: input.reelId,
          action: ReelModerationAction.REMOVED,
          fromStatus: ReelStatus.PUBLISHED,
          toStatus: ReelStatus.REMOVED_BY_ADMIN,
          actorUserId: input.actorUserId,
          reason: input.reason,
        },
      });
      return true;
    });
  }

  /** Turns legal hold on or off. Returns false when it is already in that state. */
  setLegalHold(input: {
    reelId: string;
    actorUserId: string;
    isOnLegalHold: boolean;
    reason: string | null;
  }) {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.reel.updateMany({
        where: {
          id: input.reelId,
          isOnLegalHold: !input.isOnLegalHold,
          // Nothing left to hold once the files are purged.
          ...(input.isOnLegalHold && { purgedAt: null }),
        },
        data: input.isOnLegalHold
          ? {
              isOnLegalHold: true,
              legalHoldReason: input.reason,
              legalHoldByUserId: input.actorUserId,
              legalHoldAt: new Date(),
            }
          : {
              isOnLegalHold: false,
              legalHoldReason: null,
              legalHoldByUserId: null,
              legalHoldAt: null,
            },
      });
      if (count === 0) {
        return false;
      }
      const reel = await tx.reel.findUniqueOrThrow({
        where: { id: input.reelId },
        select: { status: true },
      });
      await tx.reelModerationEvent.create({
        data: {
          reelId: input.reelId,
          action: input.isOnLegalHold
            ? ReelModerationAction.LEGAL_HOLD_ON
            : ReelModerationAction.LEGAL_HOLD_OFF,
          fromStatus: reel.status,
          toStatus: reel.status,
          actorUserId: input.actorUserId,
          reason: input.reason,
        },
      });
      return true;
    });
  }

  setMediaBucket(mediaIds: string[], bucket: MediaBucket) {
    return this.prisma.media.updateMany({
      where: { id: { in: mediaIds } },
      data: { bucket },
    });
  }

  updateDetails(input: {
    reelId: string;
    actorUserId: string;
    caption?: string | null;
    projectId?: string | null;
    productIds?: string[];
    changedFields: string[];
  }) {
    return this.prisma.$transaction(async (tx) => {
      const reel = await tx.reel.update({
        where: { id: input.reelId },
        data: {
          ...(input.caption !== undefined && { caption: input.caption }),
          ...(input.projectId !== undefined && { projectId: input.projectId }),
        },
        select: { status: true },
      });

      if (input.productIds !== undefined) {
        await tx.reelProductTag.deleteMany({ where: { reelId: input.reelId } });
        if (input.productIds.length > 0) {
          await tx.reelProductTag.createMany({
            data: input.productIds.map((productId, index) => ({
              reelId: input.reelId,
              productId,
              sortOrder: index,
            })),
          });
        }
      }

      await tx.reelModerationEvent.create({
        data: {
          reelId: input.reelId,
          action: ReelModerationAction.CAPTION_EDITED,
          fromStatus: reel.status,
          toStatus: reel.status,
          actorUserId: input.actorUserId,
          metadata: { fields: input.changedFields },
        },
      });
    });
  }

  /**
   * Owner delete. Retained reels keep their files until purgeAfter; reels that
   * never passed validation are purged immediately (filesDeleted = true).
   */
  markDeletedByOwner(input: {
    reelId: string;
    fromStatus: ReelStatus;
    actorUserId: string;
    purgeAfter: Date | null;
    filesDeleted: boolean;
    mediaIds: string[];
  }) {
    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const { count } = await tx.reel.updateMany({
        where: { id: input.reelId, status: input.fromStatus, deletedAt: null },
        data: {
          status: ReelStatus.DELETED_BY_OWNER,
          deletedAt: now,
          purgeAfter: input.purgeAfter,
          uploadExpiresAt: null,
          ...(input.filesDeleted && { purgedAt: now }),
        },
      });
      if (count === 0) {
        return false;
      }

      if (input.filesDeleted) {
        await this.retireMedia(tx, input.reelId, input.mediaIds, now);
      }
      await tx.reelModerationEvent.create({
        data: {
          reelId: input.reelId,
          action: ReelModerationAction.DELETED_BY_OWNER,
          fromStatus: input.fromStatus,
          toStatus: ReelStatus.DELETED_BY_OWNER,
          actorUserId: input.actorUserId,
        },
      });
      return true;
    });
  }

  /** Hides an already-closed reel (rejected / removed / failed) from the owner's list. */
  hideFromOwner(reelId: string) {
    return this.prisma.reel.updateMany({
      where: { id: reelId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
  }

  // ── Maintenance (background jobs) ─────────────────────────────────────────

  /** Closed reels whose retention ended, oldest first. Legal holds are skipped. */
  findPurgeCandidates(now: Date, limit: number) {
    return this.prisma.reel.findMany({
      where: {
        status: { in: RETAINED_STATUSES },
        purgeAfter: { lte: now },
        purgedAt: null,
        isOnLegalHold: false,
      },
      orderBy: { purgeAfter: 'asc' },
      take: limit,
      select: { id: true, status: true },
    });
  }

  /**
   * Marks a reel as purged before its files are deleted, so a legal hold set
   * in the meantime wins. Returns false if it is no longer eligible.
   */
  async claimPurge(reelId: string, now: Date) {
    const { count } = await this.prisma.reel.updateMany({
      where: {
        id: reelId,
        status: { in: RETAINED_STATUSES },
        purgeAfter: { lte: now },
        purgedAt: null,
        isOnLegalHold: false,
      },
      data: { purgedAt: now },
    });
    return count === 1;
  }

  /** Undo a claim when deleting the files failed, so the next run retries. */
  releasePurgeClaim(reelId: string) {
    return this.prisma.reel.updateMany({
      where: { id: reelId },
      data: { purgedAt: null },
    });
  }

  completePurge(input: {
    reelId: string;
    status: ReelStatus;
    mediaIds: string[];
  }) {
    return this.prisma.$transaction(async (tx) => {
      await this.retireMedia(
        tx,
        input.reelId,
        input.mediaIds,
        new Date(),
        false,
      );
      await tx.reelModerationEvent.create({
        data: {
          reelId: input.reelId,
          action: ReelModerationAction.PURGED,
          fromStatus: input.status,
          toStatus: input.status,
          actorUserId: null,
        },
      });
    });
  }

  /** Uploads that were started but never completed. */
  findAbandonedUploads(expiredBefore: Date, limit: number) {
    return this.prisma.reel.findMany({
      where: {
        status: ReelStatus.UPLOADING,
        deletedAt: null,
        uploadExpiresAt: { lt: expiredBefore },
      },
      orderBy: { uploadExpiresAt: 'asc' },
      take: limit,
      select: { id: true },
    });
  }

  /**
   * Non-published reels that still have files in the public bucket (a take-down
   * that failed half way). Looks at recently changed, not-yet-purged reels only.
   */
  async findReelsWithLeakedPublicFiles(changedSince: Date, limit: number) {
    const candidates = await this.prisma.reel.findMany({
      where: {
        status: { in: [ReelStatus.PENDING_REVIEW, ...RETAINED_STATUSES] },
        purgedAt: null,
        updatedAt: { gte: changedSince },
      },
      orderBy: { updatedAt: 'desc' },
      take: 500,
      select: { id: true },
    });
    if (candidates.length === 0) {
      return [];
    }
    const links = await this.prisma.mediaLink.findMany({
      where: {
        entityType: MediaEntityType.REEL,
        entityId: { in: candidates.map((reel) => reel.id) },
        deletedAt: null,
        media: { bucket: MediaBucket.PUBLIC, deletedAt: null },
      },
      distinct: ['entityId'],
      take: limit,
      select: { entityId: true },
    });
    return links.map((link) => link.entityId);
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private async retireMedia(
    tx: Prisma.TransactionClient,
    reelId: string,
    mediaIds: string[],
    now: Date,
    isFailure = true,
  ) {
    await tx.media.updateMany({
      where: { id: { in: mediaIds } },
      data: {
        deletedAt: now,
        ...(isFailure && { processingStatus: MediaProcessingStatus.FAILED }),
      },
    });
    await tx.mediaLink.updateMany({
      where: {
        entityType: MediaEntityType.REEL,
        entityId: reelId,
        deletedAt: null,
      },
      data: { deletedAt: now },
    });
  }

  private authorWhere(author: ReelAuthor): Prisma.ReelWhereInput {
    return author.type === ReelAuthorType.VENDOR
      ? { vendorProfileId: author.profileId }
      : { professionalProfileId: author.profileId };
  }

  private authorData(author: ReelAuthor) {
    return author.type === ReelAuthorType.VENDOR
      ? { vendorProfileId: author.profileId }
      : { professionalProfileId: author.profileId };
  }

  private linkData(reelId: string, mediaId: string, context: MediaContext) {
    return {
      mediaId,
      entityType: MediaEntityType.REEL,
      entityId: reelId,
      context,
      isPrimary: context === MediaContext.REEL,
    };
  }

  private isUniqueViolation(error: unknown) {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    );
  }

  private handlePrismaError(error: unknown): never {
    if (this.isUniqueViolation(error)) {
      throw new ConflictException('Reel could not be created, please retry');
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2025'
    ) {
      throw new NotFoundException('Reel not found');
    }
    throw error;
  }
}
