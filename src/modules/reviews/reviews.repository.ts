import { Injectable } from '@nestjs/common';
import {
  DeliveryStatus,
  Prisma,
  ReturnStatus,
} from '../../../generated/prisma/client.js';
import { DOMAIN_ERROR_CODES } from '../../common/errors/domain-error-code';
import { domainConflict } from '../../common/errors/domain-exception';
import { paginate } from '../../common/utils/pagination.util';
import { PrismaService } from '../../prisma/prisma.service';

const REVIEW_SELECT = {
  id: true,
  rating: true,
  text: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ProductReviewSelect;

const PUBLIC_REVIEW_SELECT = {
  ...REVIEW_SELECT,
  user: { select: { name: true } },
} satisfies Prisma.ProductReviewSelect;

const REVIEW_WITH_PRODUCT_SELECT = {
  ...REVIEW_SELECT,
  user: { select: { id: true, name: true } },
  product: {
    select: {
      id: true,
      name: true,
      slug: true,
      vendor: { select: { id: true, businessName: true, slug: true } },
    },
  },
} satisfies Prisma.ProductReviewSelect;

export type ReviewRecord = Prisma.ProductReviewGetPayload<{
  select: typeof REVIEW_SELECT;
}>;

export type ReviewWithProduct = Prisma.ProductReviewGetPayload<{
  select: typeof REVIEW_WITH_PRODUCT_SELECT;
}>;

export type ReviewFilters = {
  productId?: string;
  vendorId?: string;
  rating?: number;
  page?: number;
  limit?: number;
};

const NEWEST_FIRST = [
  { createdAt: Prisma.SortOrder.desc },
  { id: Prisma.SortOrder.desc },
];

@Injectable()
export class ReviewsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Which of these products exist and are not deleted. */
  async findExistingProductIds(productIds: string[]) {
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds }, deletedAt: null },
      select: { id: true },
    });
    return products.map((product) => product.id);
  }

  /** The customer's review rows, including deleted and removed ones. */
  findByUserAndProducts(userId: string, productIds: string[]) {
    return this.prisma.productReview.findMany({
      where: { userId, productId: { in: productIds } },
      select: {
        ...REVIEW_SELECT,
        productId: true,
        deletedAt: true,
        removedAt: true,
      },
    });
  }

  /** Delivered lines of these products, with the units returned from each. */
  findDeliveredItems(userId: string, productIds: string[]) {
    return this.prisma.deliveryItem.findMany({
      where: {
        delivery: {
          status: DeliveryStatus.DELIVERED,
          subOrder: { order: { userId } },
        },
        orderItem: { variant: { productId: { in: productIds } } },
      },
      select: {
        quantity: true,
        orderItem: { select: { variant: { select: { productId: true } } } },
        returnItems: {
          where: { returnRequest: { status: { not: ReturnStatus.REJECTED } } },
          select: { quantity: true },
        },
      },
    });
  }

  async listPublic(productId: string, page?: number, limit?: number) {
    const { skip, take } = paginate(page, limit);
    const where = { productId, deletedAt: null };
    const [items, total, counts] = await Promise.all([
      this.prisma.productReview.findMany({
        where,
        orderBy: NEWEST_FIRST,
        skip,
        take,
        select: PUBLIC_REVIEW_SELECT,
      }),
      this.prisma.productReview.count({ where }),
      this.prisma.productReview.groupBy({
        by: ['rating'],
        where,
        _count: { _all: true },
      }),
    ]);
    return {
      items,
      total,
      counts: counts.map((row) => ({
        rating: row.rating,
        count: row._count._all,
      })),
    };
  }

  async listWithProduct(filters: ReviewFilters) {
    const { skip, take } = paginate(filters.page, filters.limit);
    const where: Prisma.ProductReviewWhereInput = {
      deletedAt: null,
      ...(filters.productId && { productId: filters.productId }),
      ...(filters.rating && { rating: filters.rating }),
      ...(filters.vendorId && { product: { vendorId: filters.vendorId } }),
    };
    const [items, total] = await Promise.all([
      this.prisma.productReview.findMany({
        where,
        orderBy: NEWEST_FIRST,
        skip,
        take,
        select: REVIEW_WITH_PRODUCT_SELECT,
      }),
      this.prisma.productReview.count({ where }),
    ]);
    return { items, total };
  }

  /** Creates the review, or brings back one the customer had deleted. */
  async publish(
    userId: string,
    productId: string,
    data: { rating: number; text: string | null },
  ): Promise<ReviewRecord> {
    try {
      return await this.withRatingRefresh(productId, async (tx) => {
        const restored = await tx.productReview.updateMany({
          where: {
            userId,
            productId,
            deletedAt: { not: null },
            removedAt: null,
          },
          data: { ...data, deletedAt: null, createdAt: new Date() },
        });
        if (restored.count === 1) {
          return tx.productReview.findUniqueOrThrow({
            where: { userId_productId: { userId, productId } },
            select: REVIEW_SELECT,
          });
        }
        return tx.productReview.create({
          data: { userId, productId, ...data },
          select: REVIEW_SELECT,
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw domainConflict(
          DOMAIN_ERROR_CODES.REVIEW_ALREADY_EXISTS,
          'You have already reviewed this product',
        );
      }
      throw error;
    }
  }

  /** Null when there is no live review to edit. */
  update(
    userId: string,
    productId: string,
    data: { rating?: number; text?: string | null },
  ): Promise<ReviewRecord | null> {
    return this.withRatingRefresh(productId, async (tx) => {
      const updated = await tx.productReview.updateMany({
        where: { userId, productId, deletedAt: null },
        data,
      });
      if (updated.count === 0) {
        return null;
      }
      return tx.productReview.findUniqueOrThrow({
        where: { userId_productId: { userId, productId } },
        select: REVIEW_SELECT,
      });
    });
  }

  /** False when there is no live review to delete. */
  softDeleteOwn(userId: string, productId: string) {
    return this.withRatingRefresh(productId, async (tx) => {
      const deleted = await tx.productReview.updateMany({
        where: { userId, productId, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      return deleted.count === 1;
    });
  }

  findLiveById(id: string) {
    return this.prisma.productReview.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, productId: true, userId: true, rating: true },
    });
  }

  /** Admin removal. False when the review is no longer live. */
  remove(id: string, productId: string, adminUserId: string) {
    return this.withRatingRefresh(productId, async (tx) => {
      const now = new Date();
      const removed = await tx.productReview.updateMany({
        where: { id, deletedAt: null },
        data: { deletedAt: now, removedAt: now, removedByUserId: adminUserId },
      });
      return removed.count === 1;
    });
  }

  /**
   * Runs a review write and recalculates the product's rating with it.
   *
   * Raw SQL on purpose: the product row is locked first so two reviews written
   * at the same time cannot overwrite each other's total, and a Prisma update
   * would also bump products.updatedAt, which means "last edited by the vendor".
   */
  private withRatingRefresh<T>(
    productId: string,
    write: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "products" WHERE "id" = ${productId} FOR UPDATE
      `;
      const result = await write(tx);
      await tx.$executeRaw`
        UPDATE "products" p
        SET "ratingCount" = s."count", "ratingAverage" = s."average"
        FROM (
          SELECT COUNT(*)::int AS "count", ROUND(AVG("rating"), 2) AS "average"
          FROM "product_reviews"
          WHERE "productId" = ${productId} AND "deletedAt" IS NULL
        ) s
        WHERE p."id" = ${productId}
      `;
      return result;
    });
  }
}
