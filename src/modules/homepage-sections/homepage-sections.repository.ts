import { ConflictException, Injectable } from '@nestjs/common';
import {
  FulfillmentStage,
  HomepageSection,
  Prisma,
  ProductStatus,
  ProfessionalContentStatus,
  ProfessionalOnboardingStatus,
  VendorOnboardingStatus,
} from '../../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service';

const ITEM_SELECT = {
  id: true,
  section: true,
  entityId: true,
  sortOrder: true,
  startsAt: true,
  endsAt: true,
} satisfies Prisma.HomepageSectionItemSelect;

const APPROVED_VENDOR = {
  deletedAt: null,
  isApproved: true,
  onboardingStatus: VendorOnboardingStatus.APPROVED,
  slug: { not: null },
} satisfies Prisma.VendorProfileWhereInput;

const APPROVED_PROFESSIONAL = {
  deletedAt: null,
  onboardingStatus: ProfessionalOnboardingStatus.APPROVED,
} satisfies Prisma.ProfessionalProfileWhereInput;

const HAS_STOCK = {
  variants: {
    some: {
      isActive: true,
      deletedAt: null,
      inventory: {
        is: { OR: [{ quantity: { gt: 0 } }, { allowBackorder: true }] },
      },
    },
  },
} satisfies Prisma.ProductWhereInput;

@Injectable()
export class HomepageSectionsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findItems(section?: HomepageSection) {
    return this.prisma.homepageSectionItem.findMany({
      where: { deletedAt: null, ...(section && { section }) },
      orderBy: { sortOrder: 'asc' },
      select: ITEM_SELECT,
    });
  }

  /** Soft-deletes the live list of a section and inserts the new one. */
  async replaceItems(
    section: HomepageSection,
    items: { entityId: string; startsAt: Date | null; endsAt: Date | null }[],
    userId: string,
  ) {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.homepageSectionItem.updateMany({
          where: { section, deletedAt: null },
          data: { deletedAt: new Date() },
        });
        await tx.homepageSectionItem.createMany({
          data: items.map((item, index) => ({
            ...item,
            section,
            sortOrder: index,
            createdByUserId: userId,
          })),
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'This section was just changed by someone else. Reload and try again.',
        );
      }
      throw error;
    }
  }

  // ---- Entity state, for the admin view ----

  findProductStates(ids: string[]) {
    return this.prisma.product.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: {
        id: true,
        name: true,
        slug: true,
        status: true,
        vendor: { select: { isApproved: true, deletedAt: true } },
        category: { select: { isActive: true, deletedAt: true } },
        brand: { select: { isActive: true, deletedAt: true } },
      },
    });
  }

  findVendorStates(ids: string[]) {
    return this.prisma.vendorProfile.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: { id: true, businessName: true, slug: true },
    });
  }

  findProfessionalStates(ids: string[]) {
    return this.prisma.professionalProfile.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: {
        id: true,
        displayName: true,
        slug: true,
        onboardingStatus: true,
      },
    });
  }

  findCouponStates(ids: string[]) {
    return this.prisma.coupon.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: {
        id: true,
        code: true,
        scope: true,
        status: true,
        startsAt: true,
        expiresAt: true,
        usageLimit: true,
        vendor: {
          select: {
            userId: true,
            isApproved: true,
            onboardingStatus: true,
            deletedAt: true,
          },
        },
        _count: { select: { usages: true } },
      },
    });
  }

  // ---- Availability and auto-fill rankings ----

  async findInStockProductIds(ids: string[]) {
    const rows = await this.prisma.product.findMany({
      where: { id: { in: ids }, ...HAS_STOCK },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /**
   * Products by number of delivered order lines. Lines, not quantity: units
   * differ (bricks vs. boxes of tiles), so quantities are not comparable.
   */
  async findBestSellingProductIds(since: Date, take: number) {
    const lines = await this.prisma.orderItem.groupBy({
      by: ['variantId'],
      where: {
        subOrder: {
          fulfillmentStage: FulfillmentStage.DELIVERED,
          createdAt: { gte: since },
        },
      },
      _count: { variantId: true },
      orderBy: [{ _count: { variantId: 'desc' } }, { variantId: 'asc' }],
      // Several variants can belong to one product.
      take: take * 5,
    });
    const variants = await this.prisma.productVariant.findMany({
      where: { id: { in: lines.map((line) => line.variantId) } },
      select: { id: true, productId: true },
    });
    const productByVariant = new Map(
      variants.map((variant) => [variant.id, variant.productId]),
    );

    const totals = new Map<string, number>();
    for (const line of lines) {
      const productId = productByVariant.get(line.variantId);
      if (productId) {
        totals.set(
          productId,
          (totals.get(productId) ?? 0) + line._count.variantId,
        );
      }
    }
    return [...totals.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, take)
      .map(([productId]) => productId);
  }

  async findNewestProductIds(take: number) {
    const rows = await this.prisma.product.findMany({
      where: {
        status: ProductStatus.ACTIVE,
        deletedAt: null,
        vendor: { isApproved: true, deletedAt: null },
        category: { isActive: true, deletedAt: null },
        ...HAS_STOCK,
      },
      orderBy: [
        { publishedAt: { sort: 'desc', nulls: 'last' } },
        { createdAt: 'desc' },
      ],
      take,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /** Vendors by value of delivered sub-orders. */
  async findBestSellingVendorIds(since: Date, take: number) {
    const rows = await this.prisma.subOrder.groupBy({
      by: ['vendorId'],
      where: {
        fulfillmentStage: FulfillmentStage.DELIVERED,
        createdAt: { gte: since },
        vendor: APPROVED_VENDOR,
      },
      _sum: { subtotal: true },
      orderBy: [{ _sum: { subtotal: 'desc' } }, { vendorId: 'asc' }],
      take,
    });
    return rows.map((row) => row.vendorId);
  }

  /** Newest approved vendors that have something to sell. */
  async findNewestVendorIds(take: number) {
    const rows = await this.prisma.vendorProfile.findMany({
      where: {
        ...APPROVED_VENDOR,
        products: { some: { status: ProductStatus.ACTIVE, deletedAt: null } },
      },
      orderBy: [{ approvedAt: 'desc' }, { createdAt: 'desc' }],
      take,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async findProfessionalIdsByProjects(take: number) {
    const rows = await this.prisma.professionalProject.groupBy({
      by: ['professionalId'],
      where: {
        status: ProfessionalContentStatus.APPROVED,
        isActive: true,
        deletedAt: null,
        professional: APPROVED_PROFESSIONAL,
      },
      _count: { professionalId: true },
      orderBy: [
        { _count: { professionalId: 'desc' } },
        { professionalId: 'asc' },
      ],
      take,
    });
    return rows.map((row) => row.professionalId);
  }

  async findNewestProfessionalIds(take: number) {
    const rows = await this.prisma.professionalProfile.findMany({
      where: APPROVED_PROFESSIONAL,
      orderBy: [
        { approvedAt: { sort: 'desc', nulls: 'last' } },
        { createdAt: 'desc' },
      ],
      take,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }
}
