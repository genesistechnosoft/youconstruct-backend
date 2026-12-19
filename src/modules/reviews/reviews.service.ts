import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MediaEntityType } from '../../../generated/prisma/client.js';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { DOMAIN_ERROR_CODES } from '../../common/errors/domain-error-code';
import {
  domainConflict,
  domainForbidden,
} from '../../common/errors/domain-exception';
import type { AuthenticatedUser } from '../../common/types/auth-user.type';
import { paginationMeta } from '../../common/utils/pagination.util';
import { MediaService } from '../media/media.service';
import { ProductsService } from '../products/products.service';
import { SecurityAuditService } from '../rbac/security-audit.service';
import { CreateReviewDto, UpdateReviewDto } from './dto/review.dto';
import {
  AdminReviewFiltersDto,
  VendorReviewFiltersDto,
} from './dto/review-filters.dto';
import {
  ReviewRecord,
  ReviewsRepository,
  ReviewWithProduct,
} from './reviews.repository';

type ReviewBlockedReason =
  | 'ALREADY_REVIEWED'
  | 'NOT_DELIVERED'
  | 'RETURNED'
  | 'REMOVED_BY_ADMIN';

type ReviewState = {
  review: ReviewRecord | null;
  blockedReason: ReviewBlockedReason | null;
};

/** Shown on each item of a customer's order. */
export type OrderItemReview = {
  canReview: boolean;
  blockedReason: ReviewBlockedReason | 'PRODUCT_UNAVAILABLE' | null;
  rating: number | null;
};

@Injectable()
export class ReviewsService {
  constructor(
    private readonly repo: ReviewsRepository,
    private readonly productsService: ProductsService,
    private readonly mediaService: MediaService,
    private readonly securityAudit: SecurityAuditService,
  ) {}

  // ── Public ─────────────────────────────────────────────────────────────────

  async listPublic(productId: string, query: PaginationQueryDto) {
    const summary = await this.productsService.getPublicRating(productId);
    const { page = 1, limit = 20 } = query;
    const { items, total, counts } = await this.repo.listPublic(
      productId,
      page,
      limit,
    );

    const ratingCounts: Record<string, number> = {
      '5': 0,
      '4': 0,
      '3': 0,
      '2': 0,
      '1': 0,
    };
    for (const row of counts) {
      ratingCounts[String(row.rating)] = row.count;
    }

    return {
      message: 'Reviews fetched successfully',
      data: items.map((item) => ({
        ...this.toReview(item),
        customerName: toPublicName(item.user.name),
      })),
      meta: { ...paginationMeta(page, limit, total), ...summary, ratingCounts },
    };
  }

  // ── Customer ───────────────────────────────────────────────────────────────

  async getOwn(userId: string, productId: string) {
    await this.assertProductExists(productId);
    const { review, blockedReason } = await this.getState(userId, productId);
    return {
      message: 'Review fetched successfully',
      data: {
        review: review ? this.toReview(review) : null,
        canReview: blockedReason === null,
        blockedReason,
      },
    };
  }

  /**
   * Review state per product for the customer's order pages. Same rules as
   * creating a review, so an item marked canReview is always accepted.
   */
  async getOrderItemReviews(
    userId: string,
    productIds: string[],
  ): Promise<Map<string, OrderItemReview>> {
    const ids = [...new Set(productIds)];
    if (ids.length === 0) {
      return new Map();
    }
    const [states, existingIds] = await Promise.all([
      this.getStates(userId, ids),
      this.repo.findExistingProductIds(ids),
    ]);
    const existing = new Set(existingIds);

    return new Map(
      [...states].map(([productId, { review, blockedReason }]) => {
        const isUnavailable =
          blockedReason === null && !existing.has(productId);
        return [
          productId,
          {
            canReview: blockedReason === null && !isUnavailable,
            blockedReason: isUnavailable
              ? 'PRODUCT_UNAVAILABLE'
              : blockedReason,
            rating: review?.rating ?? null,
          },
        ];
      }),
    );
  }

  async create(userId: string, productId: string, dto: CreateReviewDto) {
    await this.assertProductExists(productId);
    const { blockedReason } = await this.getState(userId, productId);
    this.assertCanReview(blockedReason);

    const review = await this.repo.publish(userId, productId, {
      rating: dto.rating,
      text: dto.text ?? null,
    });
    return {
      message: 'Review added successfully',
      data: this.toReview(review),
    };
  }

  async update(userId: string, productId: string, dto: UpdateReviewDto) {
    if (dto.rating === undefined && dto.text === undefined) {
      throw new BadRequestException('Send a rating or text to update');
    }
    const review = await this.repo.update(userId, productId, {
      rating: dto.rating,
      text: dto.text,
    });
    if (!review) {
      throw new NotFoundException('Review not found');
    }
    return {
      message: 'Review updated successfully',
      data: this.toReview(review),
    };
  }

  async deleteOwn(userId: string, productId: string) {
    if (!(await this.repo.softDeleteOwn(userId, productId))) {
      throw new NotFoundException('Review not found');
    }
    return { message: 'Review deleted successfully', data: null };
  }

  // ── Vendor (read only) ─────────────────────────────────────────────────────

  async listForVendor(vendorId: string, filters: VendorReviewFiltersDto) {
    const { page = 1, limit = 20, productId, rating } = filters;
    const { items, total } = await this.repo.listWithProduct({
      vendorId,
      productId,
      rating,
      page,
      limit,
    });
    const images = await this.getProductImages(items);
    return {
      message: 'Reviews fetched successfully',
      data: items.map((item) => ({
        ...this.toReview(item),
        customerName: toPublicName(item.user.name),
        product: this.toProduct(item, images),
      })),
      meta: paginationMeta(page, limit, total),
    };
  }

  // ── Admin ──────────────────────────────────────────────────────────────────

  async listForAdmin(filters: AdminReviewFiltersDto) {
    const { page = 1, limit = 20, vendorId, productId, rating } = filters;
    const { items, total } = await this.repo.listWithProduct({
      vendorId,
      productId,
      rating,
      page,
      limit,
    });
    const images = await this.getProductImages(items);
    return {
      message: 'Reviews fetched successfully',
      data: items.map((item) => ({
        ...this.toReview(item),
        customer: item.user,
        product: this.toProduct(item, images),
        vendor: item.product.vendor,
      })),
      meta: paginationMeta(page, limit, total),
    };
  }

  async remove(admin: AuthenticatedUser, id: string) {
    const review = await this.repo.findLiveById(id);
    if (
      !review ||
      !(await this.repo.remove(id, review.productId, admin.userId))
    ) {
      throw new NotFoundException('Review not found');
    }

    this.securityAudit.log({
      actorUserId: admin.userId,
      actorRole: admin.platformRole,
      targetUserId: review.userId,
      action: 'PRODUCT_REVIEW_REMOVE',
      result: 'SUCCESS',
      targetType: 'productReview',
      targetId: id,
      metadata: { productId: review.productId, rating: review.rating },
    });
    return { message: 'Review removed successfully', data: null };
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private async assertProductExists(productId: string) {
    const existing = await this.repo.findExistingProductIds([productId]);
    if (existing.length === 0) {
      throw new NotFoundException('Product not found');
    }
  }

  private async getState(
    userId: string,
    productId: string,
  ): Promise<ReviewState> {
    const states = await this.getStates(userId, [productId]);
    return (
      states.get(productId) ?? { review: null, blockedReason: 'NOT_DELIVERED' }
    );
  }

  /** The one place that decides whether a customer can review a product. */
  private async getStates(
    userId: string,
    productIds: string[],
  ): Promise<Map<string, ReviewState>> {
    const [reviews, delivered] = await Promise.all([
      this.repo.findByUserAndProducts(userId, productIds),
      this.repo.findDeliveredItems(userId, productIds),
    ]);
    const reviewByProduct = new Map(
      reviews.map((review) => [review.productId, review]),
    );
    // Reviewable while the customer keeps at least one delivered unit.
    const keepsSomeByProduct = new Map<string, boolean>();
    for (const item of delivered) {
      const { productId } = item.orderItem.variant;
      const returned = item.returnItems.reduce(
        (sum, line) => sum + line.quantity,
        0,
      );
      keepsSomeByProduct.set(
        productId,
        keepsSomeByProduct.get(productId) === true || item.quantity > returned,
      );
    }

    return new Map(
      productIds.map((productId): [string, ReviewState] => {
        const existing = reviewByProduct.get(productId);
        if (existing && !existing.deletedAt) {
          return [
            productId,
            { review: existing, blockedReason: 'ALREADY_REVIEWED' },
          ];
        }
        if (existing?.removedAt) {
          return [
            productId,
            { review: null, blockedReason: 'REMOVED_BY_ADMIN' },
          ];
        }
        const keepsSome = keepsSomeByProduct.get(productId);
        if (keepsSome === undefined) {
          return [productId, { review: null, blockedReason: 'NOT_DELIVERED' }];
        }
        return [
          productId,
          { review: null, blockedReason: keepsSome ? null : 'RETURNED' },
        ];
      }),
    );
  }

  private assertCanReview(reason: ReviewBlockedReason | null) {
    switch (reason) {
      case null:
        return;
      case 'ALREADY_REVIEWED':
        throw domainConflict(
          DOMAIN_ERROR_CODES.REVIEW_ALREADY_EXISTS,
          'You have already reviewed this product',
        );
      case 'REMOVED_BY_ADMIN':
        throw domainForbidden(
          DOMAIN_ERROR_CODES.REVIEW_REMOVED,
          'Your review was removed, so you cannot review this product again',
        );
      case 'NOT_DELIVERED':
        throw domainForbidden(
          DOMAIN_ERROR_CODES.REVIEW_NOT_ELIGIBLE,
          'You can review a product only after it is delivered to you',
        );
      case 'RETURNED':
        throw domainForbidden(
          DOMAIN_ERROR_CODES.REVIEW_NOT_ELIGIBLE,
          'Returned products cannot be reviewed',
        );
    }
  }

  private toReview(review: ReviewRecord) {
    return {
      id: review.id,
      rating: review.rating,
      text: review.text,
      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
    };
  }

  private getProductImages(items: ReviewWithProduct[]) {
    return this.mediaService.getPrimaryImagesForEntities(
      MediaEntityType.PRODUCT,
      [...new Set(items.map((item) => item.product.id))],
    );
  }

  private toProduct(
    item: ReviewWithProduct,
    images: Awaited<ReturnType<MediaService['getPrimaryImagesForEntities']>>,
  ) {
    const { id, name, slug } = item.product;
    return { id, name, slug, primaryImage: images.get(id) ?? null };
  }
}

/**
 * "Lakshay Bomotra" -> "Lakshay B.". Names that are really an email or a phone
 * number are never shown.
 */
function toPublicName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0 || /@|\d{5,}/.test(parts.join(''))) {
    return 'Customer';
  }
  if (parts.length === 1) {
    return parts[0];
  }
  const [initial] = [...parts[parts.length - 1]];
  return `${parts[0]} ${initial.toUpperCase()}.`;
}
