import { SearchType } from './search.constants';

/** Compact grouped-mode item (header dropdown / "all results" preview). */
export interface SearchSuggestion {
  id: string;
  type: SearchType;
  /** Product name, category/brand name, professional displayName, vendor businessName. */
  title: string;
  slug: string | null;
  /**
   * One line of context: products → brand (else category); categories →
   * parent name; professionals → "category · city"; vendors → city.
   * Brands have none.
   */
  subtitle: string | null;
  /** Primary image / logo / profile photo URL, or null. */
  imageUrl: string | null;
  /** Products only: lowest active selling price, e.g. "1299.00". */
  displayPrice?: string | null;
}
