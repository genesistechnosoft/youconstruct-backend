import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service';
import { SearchTerm } from './search-term.util';
import { SEARCH_FUZZY_THRESHOLD } from './search.constants';

/** One page of ranked ids plus the total match count for a type. */
export interface SearchIdPage {
  ids: string[];
  total: number;
}

interface PageWindow {
  skip: number;
  take: number;
}

/**
 * Ranked id lookups for global search. Raw SQL is needed for full-text
 * (`@@`, ts_rank_cd) and trigram (`<%`, word_similarity) operators; every
 * user value goes through Prisma.sql parameters.
 *
 * Visibility rules mirror the public list endpoints (GET /products,
 * /professionals, /vendors, /brands, /categories). Card data is loaded
 * afterwards by the owning services, by id.
 */
@Injectable()
export class SearchRepository {
  constructor(private readonly prisma: PrismaService) {}

  searchProducts(
    term: SearchTerm,
    visibleCategoryIds: string[],
    window: PageWindow,
  ) {
    const where = Prisma.sql`
      p."status" = 'ACTIVE'::"ProductStatus"
      AND p."deletedAt" IS NULL
      AND p."categoryId" = ANY(${visibleCategoryIds}::text[])
      AND EXISTS (
        SELECT 1 FROM "vendor_profiles" v
        WHERE v."id" = p."vendorId" AND v."isApproved" = true AND v."deletedAt" IS NULL
      )
      AND (
        p."brandId" IS NULL
        OR EXISTS (
          SELECT 1 FROM "brands" b
          WHERE b."id" = p."brandId" AND b."isActive" = true AND b."deletedAt" IS NULL
        )
      )
      AND (${this.ftsMatch(term, Prisma.sql`p."searchVector"`)} OR ${term.text} <% p."name")`;
    const score = Prisma.sql`
      ${this.ftsRank(term, Prisma.sql`p."searchVector"`)}
      + word_similarity(${term.text}, p."name") * 0.5`;

    return this.page(
      Prisma.sql`
        SELECT p."id" FROM "products" p
        WHERE ${where}
        ORDER BY ${score} DESC, p."publishedAt" DESC NULLS LAST, p."id"
        LIMIT ${window.take} OFFSET ${window.skip}`,
      Prisma.sql`SELECT count(*)::int AS "total" FROM "products" p WHERE ${where}`,
    );
  }

  searchProfessionals(term: SearchTerm, window: PageWindow) {
    const where = Prisma.sql`
      p."onboardingStatus" = 'APPROVED'::"ProfessionalOnboardingStatus"
      AND p."deletedAt" IS NULL
      AND (${this.ftsMatch(term, Prisma.sql`p."searchVector"`)} OR ${term.text} <% p."displayName")`;
    const score = Prisma.sql`
      ${this.ftsRank(term, Prisma.sql`p."searchVector"`)}
      + word_similarity(${term.text}, p."displayName") * 0.5`;

    return this.page(
      Prisma.sql`
        SELECT p."id" FROM "professional_profiles" p
        WHERE ${where}
        ORDER BY ${score} DESC, p."approvedAt" DESC NULLS LAST, p."id"
        LIMIT ${window.take} OFFSET ${window.skip}`,
      Prisma.sql`SELECT count(*)::int AS "total" FROM "professional_profiles" p WHERE ${where}`,
    );
  }

  searchCategories(
    term: SearchTerm,
    visibleCategoryIds: string[],
    window: PageWindow,
  ) {
    const column = Prisma.sql`c."name"`;
    const where = Prisma.sql`
      c."id" = ANY(${visibleCategoryIds}::text[])
      AND ${this.nameMatch(term, column)}`;

    return this.page(
      Prisma.sql`
        SELECT c."id" FROM "categories" c
        WHERE ${where}
        ORDER BY ${this.nameScore(term, column)} DESC, c."sortOrder", c."id"
        LIMIT ${window.take} OFFSET ${window.skip}`,
      Prisma.sql`SELECT count(*)::int AS "total" FROM "categories" c WHERE ${where}`,
    );
  }

  searchBrands(term: SearchTerm, window: PageWindow) {
    const column = Prisma.sql`b."name"`;
    const where = Prisma.sql`
      b."isActive" = true
      AND b."deletedAt" IS NULL
      AND ${this.nameMatch(term, column)}`;

    return this.page(
      Prisma.sql`
        SELECT b."id" FROM "brands" b
        WHERE ${where}
        ORDER BY ${this.nameScore(term, column)} DESC, b."name", b."id"
        LIMIT ${window.take} OFFSET ${window.skip}`,
      Prisma.sql`SELECT count(*)::int AS "total" FROM "brands" b WHERE ${where}`,
    );
  }

  searchVendors(term: SearchTerm, window: PageWindow) {
    const column = Prisma.sql`v."businessName"`;
    const cityMatch = Prisma.sql`EXISTS (
      SELECT 1 FROM "cities" c
      WHERE c."id" = v."cityId" AND lower(c."name") = ${term.text}
    )`;
    const where = Prisma.sql`
      v."deletedAt" IS NULL
      AND v."isApproved" = true
      AND v."onboardingStatus" = 'APPROVED'::"VendorOnboardingStatus"
      AND v."slug" IS NOT NULL
      AND (${this.nameMatch(term, column)} OR ${cityMatch})`;

    return this.page(
      Prisma.sql`
        SELECT v."id" FROM "vendor_profiles" v
        WHERE ${where}
        ORDER BY ${this.nameScore(term, column)} DESC, v."approvedAt" DESC NULLS LAST, v."id"
        LIMIT ${window.take} OFFSET ${window.skip}`,
      Prisma.sql`SELECT count(*)::int AS "total" FROM "vendor_profiles" v WHERE ${where}`,
    );
  }

  // ── Compact summaries for grouped mode (visibility already applied by the
  // ranking queries above; order is not preserved). ──

  findProductSummaries(ids: string[]) {
    return this.prisma.product.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        name: true,
        slug: true,
        brand: { select: { name: true } },
        category: { select: { name: true } },
        variants: {
          where: { isActive: true, deletedAt: null },
          orderBy: { sellingPrice: 'asc' },
          take: 1,
          select: { sellingPrice: true },
        },
      },
    });
  }

  findCategorySummaries(ids: string[]) {
    return this.prisma.category.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        name: true,
        slug: true,
        parent: { select: { name: true } },
      },
    });
  }

  findBrandSummaries(ids: string[]) {
    return this.prisma.brand.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, slug: true },
    });
  }

  findProfessionalSummaries(ids: string[]) {
    return this.prisma.professionalProfile.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        displayName: true,
        slug: true,
        city: { select: { name: true } },
        categories: {
          where: { category: { isActive: true, deletedAt: null } },
          orderBy: { createdAt: 'asc' },
          take: 1,
          select: { category: { select: { name: true } } },
        },
      },
    });
  }

  findVendorSummaries(ids: string[]) {
    return this.prisma.vendorProfile.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        businessName: true,
        slug: true,
        city: { select: { name: true } },
      },
    });
  }

  private async page(
    idsQuery: Prisma.Sql,
    countQuery: Prisma.Sql,
  ): Promise<SearchIdPage> {
    // set_config(..., true) is transaction-local: the lower fuzzy threshold
    // never leaks to other queries on the pooled connection.
    const [, rows, counts] = await this.prisma.$transaction([
      this.prisma.$queryRaw`
        SELECT set_config('pg_trgm.word_similarity_threshold', ${String(SEARCH_FUZZY_THRESHOLD)}, true)`,
      this.prisma.$queryRaw<{ id: string }[]>(idsQuery),
      this.prisma.$queryRaw<{ total: number }[]>(countQuery),
    ]);

    return { ids: rows.map((row) => row.id), total: counts[0]?.total ?? 0 };
  }

  private ftsMatch(term: SearchTerm, vector: Prisma.Sql) {
    return term.tsQuery
      ? Prisma.sql`${vector} @@ to_tsquery('english', ${term.tsQuery})`
      : Prisma.sql`false`;
  }

  /** ts_rank_cd normalised to 0..1 (flag 32), or 0 without a tsquery. */
  private ftsRank(term: SearchTerm, vector: Prisma.Sql) {
    return term.tsQuery
      ? Prisma.sql`coalesce(ts_rank_cd(${vector}, to_tsquery('english', ${term.tsQuery}), 32), 0)`
      : Prisma.sql`0`;
  }

  /** Substring (index-backed by the trigram GIN) or fuzzy word match. */
  private nameMatch(term: SearchTerm, column: Prisma.Sql) {
    return Prisma.sql`(${column} ILIKE ${term.containsPattern} OR ${term.text} <% ${column})`;
  }

  /** Exact name > prefix > fuzzy similarity. */
  private nameScore(term: SearchTerm, column: Prisma.Sql) {
    return Prisma.sql`(
      CASE
        WHEN lower(${column}) = ${term.text} THEN 2
        WHEN ${column} ILIKE ${term.prefixPattern} THEN 1
        ELSE 0
      END + word_similarity(${term.text}, ${column}))`;
  }
}
