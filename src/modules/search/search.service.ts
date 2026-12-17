import { Injectable } from '@nestjs/common';
import {
  MediaContext,
  MediaEntityType,
} from '../../../generated/prisma/client.js';
import { RedisCacheService } from '../../common/redis/redis-cache.service';
import { formatMoney } from '../../common/utils/money.util';
import { paginate, paginationMeta } from '../../common/utils/pagination.util';
import { BrandsService } from '../brands/brands.service';
import { CategoriesService } from '../categories/categories.service';
import { MediaService } from '../media/media.service';
import { ProductsService } from '../products/products.service';
import { ProfessionalDiscoveryService } from '../professional-discovery/professional-discovery.service';
import { VendorDashboardService } from '../vendor-dashboard/vendor-dashboard.service';
import { SearchQueryDto } from './dto/search-query.dto';
import { buildSearchTerm, SearchTerm } from './search-term.util';
import {
  SEARCH_GROUPED_CACHE_PREFIX,
  SEARCH_GROUPED_CACHE_TTL_SECONDS,
  SEARCH_TYPES,
  SearchType,
} from './search.constants';
import { SearchIdPage, SearchRepository } from './search.repository';
import { SearchSuggestion } from './search.types';

interface PageWindow {
  skip: number;
  take: number;
}

type GroupedSearchPayload = {
  data: Record<SearchType, SearchSuggestion[]>;
  counts: Record<SearchType, number>;
};

type ImageMap = Map<string, { url: string } | null>;

@Injectable()
export class SearchService {
  constructor(
    private readonly searchRepository: SearchRepository,
    private readonly redisCacheService: RedisCacheService,
    private readonly mediaService: MediaService,
    private readonly productsService: ProductsService,
    private readonly categoriesService: CategoriesService,
    private readonly brandsService: BrandsService,
    private readonly professionalDiscoveryService: ProfessionalDiscoveryService,
    private readonly vendorDashboardService: VendorDashboardService,
  ) {}

  async search(query: SearchQueryDto) {
    const term = buildSearchTerm(query.q);

    if (query.type) {
      return this.searchOneType(query, query.type, term);
    }

    return this.searchGrouped(query, term);
  }

  /** Single-type mode: full cards (same shapes as the public list endpoints). */
  private async searchOneType(
    query: SearchQueryDto,
    type: SearchType,
    term: SearchTerm,
  ) {
    const { skip, take } = paginate(query.page, query.limit);
    const page = await this.rank(type, term, { skip, take });
    const cards = await this.loadFullCards(type, page.ids);

    return {
      message: 'Search results fetched successfully',
      data: this.inRankOrder(page.ids, cards),
      meta: {
        q: query.q,
        type,
        ...paginationMeta(query.page, take, page.total),
      },
    };
  }

  /** Grouped mode: compact suggestions per type, briefly cached. */
  private async searchGrouped(query: SearchQueryDto, term: SearchTerm) {
    const cacheKey = `${SEARCH_GROUPED_CACHE_PREFIX}:${query.perType}:${term.text}`;
    const cached =
      await this.redisCacheService.getJson<GroupedSearchPayload>(cacheKey);
    const payload = cached ?? (await this.buildGrouped(term, query.perType));

    if (!cached) {
      await this.redisCacheService.setJson(
        cacheKey,
        payload,
        SEARCH_GROUPED_CACHE_TTL_SECONDS,
      );
    }

    return {
      message: 'Search results fetched successfully',
      data: payload.data,
      meta: { q: query.q, counts: payload.counts },
    };
  }

  private async buildGrouped(
    term: SearchTerm,
    perType: number,
  ): Promise<GroupedSearchPayload> {
    const results = await Promise.all(
      SEARCH_TYPES.map(async (type) => {
        const page = await this.rank(type, term, { skip: 0, take: perType });
        const items = await this.loadSuggestions(type, page.ids);
        return { items: this.inRankOrder(page.ids, items), total: page.total };
      }),
    );
    const data = {} as Record<SearchType, SearchSuggestion[]>;
    const counts = {} as Record<SearchType, number>;

    SEARCH_TYPES.forEach((type, index) => {
      data[type] = results[index].items;
      counts[type] = results[index].total;
    });

    return { data, counts };
  }

  /** Ranked ids + total for one type (visibility rules applied in SQL). */
  private async rank(
    type: SearchType,
    term: SearchTerm,
    window: PageWindow,
  ): Promise<SearchIdPage> {
    switch (type) {
      case SearchType.PRODUCTS:
        return this.searchRepository.searchProducts(
          term,
          await this.categoriesService.getVisibleCategoryIds(),
          window,
        );
      case SearchType.CATEGORIES:
        return this.searchRepository.searchCategories(
          term,
          await this.categoriesService.getVisibleCategoryIds(),
          window,
        );
      case SearchType.BRANDS:
        return this.searchRepository.searchBrands(term, window);
      case SearchType.PROFESSIONALS:
        return this.searchRepository.searchProfessionals(term, window);
      case SearchType.VENDORS:
        return this.searchRepository.searchVendors(term, window);
    }
  }

  private async loadFullCards(
    type: SearchType,
    ids: string[],
  ): Promise<{ id: string }[]> {
    switch (type) {
      case SearchType.PRODUCTS:
        return this.productsService.getPublicCardsByIds(ids);
      case SearchType.CATEGORIES:
        return this.categoriesService.getPublicByIds(ids);
      case SearchType.BRANDS:
        return this.brandsService.getPublicByIds(ids);
      case SearchType.PROFESSIONALS:
        return this.professionalDiscoveryService.getPublicCardsByIds(ids);
      case SearchType.VENDORS:
        return this.vendorDashboardService.getPublicCardsByIds(ids);
    }
  }

  private async loadSuggestions(
    type: SearchType,
    ids: string[],
  ): Promise<SearchSuggestion[]> {
    if (ids.length === 0) {
      return [];
    }

    switch (type) {
      case SearchType.PRODUCTS: {
        const [rows, images] = await Promise.all([
          this.searchRepository.findProductSummaries(ids),
          this.mediaService.getPrimaryImagesForEntities(
            MediaEntityType.PRODUCT,
            ids,
          ),
        ]);
        return rows.map((row) => {
          const price = row.variants[0]?.sellingPrice;
          return {
            ...this.suggestion(type, row.id, row.name, row.slug, images),
            subtitle: row.brand?.name ?? row.category.name,
            displayPrice: price ? formatMoney(price) : null,
          };
        });
      }
      case SearchType.CATEGORIES: {
        const [rows, images] = await Promise.all([
          this.searchRepository.findCategorySummaries(ids),
          this.contextImages(
            MediaEntityType.CATEGORY,
            ids,
            MediaContext.CATEGORY_IMAGE,
          ),
        ]);
        return rows.map((row) => ({
          ...this.suggestion(type, row.id, row.name, row.slug, images),
          subtitle: row.parent?.name ?? null,
        }));
      }
      case SearchType.BRANDS: {
        const [rows, images] = await Promise.all([
          this.searchRepository.findBrandSummaries(ids),
          this.contextImages(
            MediaEntityType.BRAND,
            ids,
            MediaContext.BRAND_LOGO,
          ),
        ]);
        return rows.map((row) =>
          this.suggestion(type, row.id, row.name, row.slug, images),
        );
      }
      case SearchType.PROFESSIONALS: {
        const [rows, images] = await Promise.all([
          this.searchRepository.findProfessionalSummaries(ids),
          this.contextImages(
            MediaEntityType.PROFESSIONAL_PROFILE,
            ids,
            MediaContext.PROFILE_PHOTO,
          ),
        ]);
        return rows.map((row) => ({
          ...this.suggestion(type, row.id, row.displayName, row.slug, images),
          subtitle: this.joinParts([
            row.categories[0]?.category.name,
            row.city?.name,
          ]),
        }));
      }
      case SearchType.VENDORS: {
        const [rows, images] = await Promise.all([
          this.searchRepository.findVendorSummaries(ids),
          this.contextImages(
            MediaEntityType.VENDOR_PROFILE,
            ids,
            MediaContext.LOGO,
          ),
        ]);
        return rows.map((row) => ({
          ...this.suggestion(type, row.id, row.businessName, row.slug, images),
          subtitle: row.city?.name ?? null,
        }));
      }
    }
  }

  private suggestion(
    type: SearchType,
    id: string,
    title: string,
    slug: string | null,
    images: ImageMap,
  ): SearchSuggestion {
    return {
      id,
      type,
      title,
      slug,
      subtitle: null,
      imageUrl: images.get(id)?.url ?? null,
    };
  }

  private contextImages(
    entityType: MediaEntityType,
    ids: string[],
    context: MediaContext,
  ): Promise<ImageMap> {
    return this.mediaService.getContextFilesForEntities(
      entityType,
      ids,
      context,
    );
  }

  private joinParts(parts: (string | null | undefined)[]) {
    const present = parts.filter((part): part is string => Boolean(part));
    return present.length > 0 ? present.join(' · ') : null;
  }

  /** Puts loaded items back in ranked order, dropping any that vanished. */
  private inRankOrder<T extends { id: string }>(ids: string[], items: T[]) {
    const byId = new Map(items.map((item) => [item.id, item]));
    return ids
      .map((id) => byId.get(id))
      .filter((item): item is T => item !== undefined);
  }
}
