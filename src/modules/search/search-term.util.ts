import { SEARCH_MAX_TOKENS } from './search.constants';

/** A user query prepared for the different matchers in SearchRepository. */
export interface SearchTerm {
  /** Lowercased, accent-stripped query; used for trigram similarity. */
  text: string;
  /**
   * Prefix full-text query, e.g. `marbl:* & white:*`, or null when the
   * query has no word characters. Tokens hold only letters and digits, so
   * they cannot inject tsquery operators.
   */
  tsQuery: string | null;
  /** `%text%` with LIKE wildcards escaped. */
  containsPattern: string;
  /** `text%` with LIKE wildcards escaped. */
  prefixPattern: string;
}

function stripAccents(value: string) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '');
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export function buildSearchTerm(q: string): SearchTerm {
  const text = stripAccents(q).toLowerCase().trim().replace(/\s+/g, ' ');
  const tokens = text
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 0)
    .slice(0, SEARCH_MAX_TOKENS);
  const escaped = escapeLike(text);

  return {
    text,
    tsQuery:
      tokens.length > 0
        ? tokens.map((token) => `${token}:*`).join(' & ')
        : null,
    containsPattern: `%${escaped}%`,
    prefixPattern: `${escaped}%`,
  };
}
