export enum SearchType {
  PRODUCTS = 'products',
  CATEGORIES = 'categories',
  BRANDS = 'brands',
  PROFESSIONALS = 'professionals',
  VENDORS = 'vendors',
}

/** Order of the groups in grouped mode. */
export const SEARCH_TYPES: readonly SearchType[] = [
  SearchType.PRODUCTS,
  SearchType.CATEGORIES,
  SearchType.BRANDS,
  SearchType.PROFESSIONALS,
  SearchType.VENDORS,
];

export const SEARCH_QUERY_MIN_LENGTH = 2;
export const SEARCH_QUERY_MAX_LENGTH = 100;
/** Words beyond this are ignored when building the full-text query. */
export const SEARCH_MAX_TOKENS = 8;

/**
 * pg_trgm word-similarity threshold for the fuzzy `<%` match (default 0.6 is
 * too strict for one-letter typos, e.g. "kajria" vs "Kajaria" = 0.5).
 * Applied per transaction, so it only affects search queries.
 */
export const SEARCH_FUZZY_THRESHOLD = 0.4;

export const SEARCH_PER_TYPE_DEFAULT = 5;
export const SEARCH_PER_TYPE_MAX = 10;
export const SEARCH_LIMIT_DEFAULT = 20;
export const SEARCH_LIMIT_MAX = 50;

/** Grouped results are cached briefly (header dropdown is hit per keystroke). */
export const SEARCH_GROUPED_CACHE_TTL_SECONDS = 60;
/** Bump the version when the grouped payload shape changes. */
export const SEARCH_GROUPED_CACHE_PREFIX = 'search:v2:grouped';
