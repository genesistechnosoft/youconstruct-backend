import { BadRequestException, Injectable } from '@nestjs/common';
import {
  CouponScope,
  CouponStatus,
  HomepageSection,
  NotificationEventType,
  ProductStatus,
  ProfessionalOnboardingStatus,
  VendorOnboardingStatus,
} from '../../../generated/prisma/client.js';
import { paginate, paginationMeta } from '../../common/utils/pagination.util';
import { CouponsService } from '../coupons/coupons.service';
import { NotificationEmitterService } from '../notifications/notification-emitter.service';
import { FeaturedProductsDto } from '../products/dto/featured-products.dto';
import { ProductsService } from '../products/products.service';
import { ProfessionalDiscoveryService } from '../professional-discovery/professional-discovery.service';
import { VendorDashboardService } from '../vendor-dashboard/vendor-dashboard.service';
import { CouponCandidatesQueryDto } from './dto/coupon-candidates-query.dto';
import { SaveHomepageSectionDto } from './dto/save-homepage-section.dto';
import {
  AUTO_FILL_CANDIDATES,
  AUTO_FILL_MAX_PER_VENDOR,
  BEST_SELLER_WINDOW_DAYS,
  SECTION_MAX_ITEMS,
  SECTION_MIN_ITEMS,
} from './homepage-sections.constants';
import { HomepageSectionsRepository } from './homepage-sections.repository';

/** Why a saved pick is not on the homepage right now. */
type PickIssue =
  | 'REMOVED'
  | 'SCHEDULED'
  | 'ENDED'
  | 'NOT_ACTIVE'
  | 'NOT_APPROVED'
  | 'SUSPENDED'
  | 'VENDOR_NOT_APPROVED'
  | 'CATEGORY_HIDDEN'
  | 'BRAND_HIDDEN'
  | 'OUT_OF_STOCK'
  | 'NOT_STARTED'
  | 'EXPIRED'
  | 'USED_UP'
  | 'COUPONS_DISABLED'
  | 'UNAVAILABLE';

type EntityState = {
  name: string;
  slug: string | null;
  /** Reported only when the entity has no public card. */
  issue: PickIssue | null;
};

type SectionItem = Awaited<
  ReturnType<HomepageSectionsRepository['findItems']>
>[number];

type SectionPicks = {
  /** Every saved pick of the section. */
  savedIds: string[];
  /** Picks whose schedule window includes now, in display order. */
  currentIds: string[];
};

@Injectable()
export class HomepageSectionsService {
  constructor(
    private readonly homepageSectionsRepository: HomepageSectionsRepository,
    private readonly productsService: ProductsService,
    private readonly vendorDashboardService: VendorDashboardService,
    private readonly professionalDiscoveryService: ProfessionalDiscoveryService,
    private readonly couponsService: CouponsService,
    private readonly notifications: NotificationEmitterService,
  ) {}

  /**
   * Curated sections for GET /home: live picks in the admin's order, topped up
   * automatically to SECTION_MIN_ITEMS. Coupons are never topped up.
   */
  async getPublicSections() {
    const items = await this.homepageSectionsRepository.findItems();
    const picksOf = (section: HomepageSection) =>
      this.toPicks(items.filter((item) => item.section === section));
    const couponIds = picksOf(HomepageSection.EXCLUSIVE_COUPONS).currentIds;

    const [
      featuredProducts,
      featuredVendors,
      featuredProfessionals,
      exclusiveCoupons,
    ] = await Promise.all([
      this.getFeaturedProducts(picksOf(HomepageSection.FEATURED_PRODUCTS)),
      this.getFeaturedVendors(picksOf(HomepageSection.FEATURED_VENDORS)),
      this.getFeaturedProfessionals(
        picksOf(HomepageSection.FEATURED_PROFESSIONALS),
      ),
      this.couponsService.getPublicCardsByIds(couponIds),
    ]);

    return {
      featuredProducts,
      featuredVendors,
      featuredProfessionals,
      exclusiveCoupons: this.inOrder(exclusiveCoupons, couponIds),
    };
  }

  /**
   * Public listing behind the homepage section: the same cards in the same
   * order, filtered and paginated. If none match, falls back to the latest
   * live products (meta.isFallback = true) so the page is never empty.
   */
  async listFeaturedProducts(filters: FeaturedProductsDto) {
    const { categoryIds, brandId, page, limit } = filters;
    const items = await this.homepageSectionsRepository.findItems(
      HomepageSection.FEATURED_PRODUCTS,
    );
    const featured = (
      await this.getFeaturedProducts(this.toPicks(items))
    ).filter(
      (card) =>
        (!categoryIds || categoryIds.includes(card.categoryId)) &&
        (!brandId || card.brandId === brandId),
    );

    const isFallback = featured.length === 0;
    const { skip, take } = paginate(page, limit);
    const { cards, total } = isFallback
      ? await this.productsService.getLatestCards(filters)
      : {
          cards: featured.slice(skip, skip + take),
          total: featured.length,
        };

    return {
      message: 'Featured products fetched successfully',
      data: cards,
      meta: { ...paginationMeta(page, limit, total), isFallback },
    };
  }

  async findAll() {
    const items = await this.homepageSectionsRepository.findItems();
    return {
      message: 'Homepage sections fetched successfully',
      data: await Promise.all(
        Object.values(HomepageSection).map((section) =>
          this.toAdminSection(
            section,
            items.filter((item) => item.section === section),
          ),
        ),
      ),
    };
  }

  async findOne(section: HomepageSection) {
    const items = await this.homepageSectionsRepository.findItems(section);
    return {
      message: 'Homepage section fetched successfully',
      data: await this.toAdminSection(section, items),
    };
  }

  async listCouponCandidates(query: CouponCandidatesQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const { items, total } = await this.couponsService.listFeaturable({
      search: query.search?.trim() || undefined,
      scope: query.scope,
      page,
      limit,
    });
    return {
      message: 'Coupon candidates fetched successfully',
      data: items,
      meta: paginationMeta(page, limit, total),
    };
  }

  async save(
    section: HomepageSection,
    dto: SaveHomepageSectionDto,
    userId: string,
  ) {
    const items = dto.items.map((item) => ({
      entityId: item.entityId,
      startsAt: item.startsAt ? new Date(item.startsAt) : null,
      endsAt: item.endsAt ? new Date(item.endsAt) : null,
    }));
    for (const item of items) {
      if (item.startsAt && item.endsAt && item.endsAt <= item.startsAt) {
        throw new BadRequestException(
          `endsAt must be after startsAt (${item.entityId})`,
        );
      }
    }

    const current = await this.homepageSectionsRepository.findItems(section);
    const currentIds = new Set(current.map((item) => item.entityId));
    const addedIds = items
      .map((item) => item.entityId)
      .filter((id) => !currentIds.has(id));
    // Only new picks must exist, so a list holding a since-deleted entity can
    // still be reordered.
    const addedStates = await this.getStates(section, addedIds);
    const missing = addedIds.filter((id) => !addedStates.has(id));
    if (missing.length > 0) {
      throw new BadRequestException(
        `These ids do not exist for ${section}: ${missing.join(', ')}`,
      );
    }

    await this.homepageSectionsRepository.replaceItems(section, items, userId);
    if (section === HomepageSection.EXCLUSIVE_COUPONS) {
      // Drafts, expired or used-up coupons cannot appear, so stay quiet.
      await this.notifyFeaturedCouponVendors(
        addedIds.filter((id) => {
          const issue = addedStates.get(id)?.issue;
          return issue === null || issue === 'NOT_STARTED';
        }),
      );
    }

    const { data } = await this.findOne(section);
    return { message: 'Homepage section saved successfully', data };
  }

  // ---- Public sections ----

  private toPicks(saved: SectionItem[]): SectionPicks {
    const now = new Date();
    return {
      savedIds: saved.map((item) => item.entityId),
      currentIds: saved
        .filter((item) => this.windowIssue(item, now) === null)
        .map((item) => item.entityId),
    };
  }

  private getFeaturedProducts(picks: SectionPicks) {
    return this.withAutoFill(
      picks,
      (ids) => this.loadProducts(ids),
      async () => {
        const [bestSelling, newest] = await Promise.all([
          this.homepageSectionsRepository.findBestSellingProductIds(
            this.salesSince(),
            AUTO_FILL_CANDIDATES,
          ),
          this.homepageSectionsRepository.findNewestProductIds(
            AUTO_FILL_CANDIDATES,
          ),
        ]);
        return [...bestSelling, ...newest];
      },
      (cards) => this.spreadAcrossVendors(cards),
    );
  }

  private getFeaturedVendors(picks: SectionPicks) {
    return this.withAutoFill(
      picks,
      (ids) => this.vendorDashboardService.getPublicCardsByIds(ids),
      async () => {
        const [bestSelling, newest] = await Promise.all([
          this.homepageSectionsRepository.findBestSellingVendorIds(
            this.salesSince(),
            AUTO_FILL_CANDIDATES,
          ),
          this.homepageSectionsRepository.findNewestVendorIds(
            AUTO_FILL_CANDIDATES,
          ),
        ]);
        return [...bestSelling, ...newest];
      },
    );
  }

  private getFeaturedProfessionals(picks: SectionPicks) {
    return this.withAutoFill(
      picks,
      (ids) => this.professionalDiscoveryService.getPublicCardsByIds(ids),
      async () => {
        const [byProjects, newest] = await Promise.all([
          this.homepageSectionsRepository.findProfessionalIdsByProjects(
            AUTO_FILL_CANDIDATES,
          ),
          this.homepageSectionsRepository.findNewestProfessionalIds(
            AUTO_FILL_CANDIDATES,
          ),
        ]);
        return [...byProjects, ...newest];
      },
    );
  }

  private async withAutoFill<T extends { id: string }>(
    { savedIds, currentIds }: SectionPicks,
    load: (ids: string[]) => Promise<T[]>,
    findCandidateIds: () => Promise<string[]>,
    arrange: (cards: T[]) => T[] = (cards) => cards,
  ): Promise<T[]> {
    const picked = this.inOrder(await load(currentIds), currentIds);
    if (picked.length >= SECTION_MIN_ITEMS) {
      return picked;
    }

    // Skip every saved pick: auto-fill must not bring back one that the admin
    // scheduled for later or that has ended.
    const saved = new Set(savedIds);
    const candidateIds = [...new Set(await findCandidateIds())].filter(
      (id) => !saved.has(id),
    );
    const fill = arrange(this.inOrder(await load(candidateIds), candidateIds));
    return [...picked, ...fill.slice(0, SECTION_MIN_ITEMS - picked.length)];
  }

  /** Public product cards, without products that cannot be bought now. */
  private async loadProducts(ids: string[]) {
    if (ids.length === 0) {
      return [];
    }
    const [cards, inStockIds] = await Promise.all([
      this.productsService.getPublicCardsByIds(ids),
      this.homepageSectionsRepository.findInStockProductIds(ids),
    ]);
    const inStock = new Set(inStockIds);
    return cards.filter((card) => inStock.has(card.id));
  }

  /** Moves products beyond the per-vendor cap to the end of the list. */
  private spreadAcrossVendors<T extends { vendor: { id: string } }>(
    cards: T[],
  ): T[] {
    const perVendor = new Map<string, number>();
    const first: T[] = [];
    const rest: T[] = [];
    for (const card of cards) {
      const count = perVendor.get(card.vendor.id) ?? 0;
      perVendor.set(card.vendor.id, count + 1);
      (count < AUTO_FILL_MAX_PER_VENDOR ? first : rest).push(card);
    }
    return [...first, ...rest];
  }

  private inOrder<T extends { id: string }>(cards: T[], ids: string[]): T[] {
    const byId = new Map(cards.map((card) => [card.id, card]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }

  private salesSince() {
    return new Date(Date.now() - BEST_SELLER_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  }

  // ---- Admin view ----

  private async toAdminSection(section: HomepageSection, items: SectionItem[]) {
    const ids = items.map((item) => item.entityId);
    // Cards come from the same loaders as GET /home, so isLive always matches
    // what customers see; states only explain why a pick is missing.
    const [cards, states] = await Promise.all([
      this.loadCards(section, ids),
      this.getStates(section, ids),
    ]);
    const cardById = new Map(cards.map((card) => [card.id, card]));
    const now = new Date();

    const data = items.map((item) => {
      const card = cardById.get(item.entityId) ?? null;
      const state = states.get(item.entityId);
      const unavailable = state ? (state.issue ?? 'UNAVAILABLE') : 'REMOVED';
      const issue = this.windowIssue(item, now) ?? (card ? null : unavailable);
      return {
        id: item.id,
        entityId: item.entityId,
        sortOrder: item.sortOrder,
        startsAt: item.startsAt,
        endsAt: item.endsAt,
        name: state?.name ?? null,
        slug: state?.slug ?? null,
        isLive: issue === null,
        issue,
        card,
      };
    });

    const isAutoFilled = section !== HomepageSection.EXCLUSIVE_COUPONS;
    return {
      section,
      isAutoFilled,
      minItems: isAutoFilled ? SECTION_MIN_ITEMS : 0,
      maxItems: SECTION_MAX_ITEMS,
      liveCount: data.filter((item) => item.isLive).length,
      items: data,
    };
  }

  private windowIssue(item: SectionItem, now: Date): PickIssue | null {
    if (item.startsAt && item.startsAt > now) return 'SCHEDULED';
    if (item.endsAt && item.endsAt < now) return 'ENDED';
    return null;
  }

  private loadCards(
    section: HomepageSection,
    ids: string[],
  ): Promise<{ id: string }[]> {
    switch (section) {
      case HomepageSection.FEATURED_PRODUCTS:
        return this.loadProducts(ids);
      case HomepageSection.FEATURED_VENDORS:
        return this.vendorDashboardService.getPublicCardsByIds(ids);
      case HomepageSection.FEATURED_PROFESSIONALS:
        return this.professionalDiscoveryService.getPublicCardsByIds(ids);
      case HomepageSection.EXCLUSIVE_COUPONS:
        return this.couponsService.getPublicCardsByIds(ids);
    }
  }

  /** Name and blocking issue per existing entity; missing ids are absent. */
  private async getStates(
    section: HomepageSection,
    ids: string[],
  ): Promise<Map<string, EntityState>> {
    if (ids.length === 0) {
      return new Map();
    }
    switch (section) {
      case HomepageSection.FEATURED_PRODUCTS:
        return this.getProductStates(ids);
      case HomepageSection.FEATURED_VENDORS:
        return this.getVendorStates(ids);
      case HomepageSection.FEATURED_PROFESSIONALS:
        return this.getProfessionalStates(ids);
      case HomepageSection.EXCLUSIVE_COUPONS:
        return this.getCouponStates(ids);
    }
  }

  private async getProductStates(ids: string[]) {
    const [rows, inStockIds] = await Promise.all([
      this.homepageSectionsRepository.findProductStates(ids),
      this.homepageSectionsRepository.findInStockProductIds(ids),
    ]);
    const inStock = new Set(inStockIds);
    const issueOf = (row: (typeof rows)[number]): PickIssue | null => {
      if (row.status !== ProductStatus.ACTIVE) return 'NOT_ACTIVE';
      if (!row.vendor.isApproved || row.vendor.deletedAt) {
        return 'VENDOR_NOT_APPROVED';
      }
      if (!row.category.isActive || row.category.deletedAt) {
        return 'CATEGORY_HIDDEN';
      }
      if (row.brand && (!row.brand.isActive || row.brand.deletedAt)) {
        return 'BRAND_HIDDEN';
      }
      return inStock.has(row.id) ? null : 'OUT_OF_STOCK';
    };
    return new Map<string, EntityState>(
      rows.map((row) => [
        row.id,
        { name: row.name, slug: row.slug, issue: issueOf(row) },
      ]),
    );
  }

  private async getVendorStates(ids: string[]) {
    const rows = await this.homepageSectionsRepository.findVendorStates(ids);
    return new Map<string, EntityState>(
      rows.map((row) => [
        row.id,
        { name: row.businessName, slug: row.slug, issue: 'NOT_APPROVED' },
      ]),
    );
  }

  private async getProfessionalStates(ids: string[]) {
    const rows =
      await this.homepageSectionsRepository.findProfessionalStates(ids);
    return new Map<string, EntityState>(
      rows.map((row) => [
        row.id,
        {
          name: row.displayName,
          slug: row.slug,
          issue:
            row.onboardingStatus === ProfessionalOnboardingStatus.SUSPENDED
              ? 'SUSPENDED'
              : 'NOT_APPROVED',
        },
      ]),
    );
  }

  private async getCouponStates(ids: string[]) {
    const [rows, enabledScopes] = await Promise.all([
      this.homepageSectionsRepository.findCouponStates(ids),
      this.couponsService.getEnabledScopes(),
    ]);
    const now = new Date();
    const issueOf = (row: (typeof rows)[number]): PickIssue | null => {
      if (!enabledScopes.includes(row.scope)) return 'COUPONS_DISABLED';
      if (row.status === CouponStatus.EXPIRED) return 'EXPIRED';
      if (row.status !== CouponStatus.ACTIVE) return 'NOT_ACTIVE';
      if (row.expiresAt && row.expiresAt <= now) return 'EXPIRED';
      if (row.startsAt && row.startsAt > now) return 'NOT_STARTED';
      if (row.usageLimit !== null && row._count.usages >= row.usageLimit) {
        return 'USED_UP';
      }
      if (
        row.scope === CouponScope.VENDOR &&
        (!row.vendor?.isApproved ||
          row.vendor.deletedAt ||
          row.vendor.onboardingStatus !== VendorOnboardingStatus.APPROVED)
      ) {
        return 'VENDOR_NOT_APPROVED';
      }
      return null;
    };
    return new Map<string, EntityState>(
      rows.map((row) => [
        row.id,
        { name: row.code, slug: null, issue: issueOf(row) },
      ]),
    );
  }

  /** Homepage traffic can use a coupon up quickly, so its vendor is told. */
  private async notifyFeaturedCouponVendors(couponIds: string[]) {
    if (couponIds.length === 0) {
      return;
    }
    const coupons =
      await this.homepageSectionsRepository.findCouponStates(couponIds);
    for (const coupon of coupons) {
      if (!coupon.vendor) continue;
      this.notifications.emit({
        userId: coupon.vendor.userId,
        eventType: NotificationEventType.COUPON_FEATURED,
        title: 'Your coupon was picked for the homepage',
        body:
          coupon.usageLimit === null
            ? `Coupon ${coupon.code} was picked for the homepage. It has no usage limit, so consider setting one.`
            : `Coupon ${coupon.code} was picked for the homepage. Check that its usage limit still suits you.`,
        data: { couponId: coupon.id, code: coupon.code },
      });
    }
  }
}
