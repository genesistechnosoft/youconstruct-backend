import { Transform } from 'class-transformer';

/**
 * DTO transform for repeatable query/multipart fields. One value arrives as a
 * string and several as an array; both become a trimmed string[]. Nothing
 * usable becomes undefined.
 */
export function ToStringArray() {
  return Transform(({ value }: { value: unknown }) => {
    if (value === undefined || value === null) return undefined;
    const items = (Array.isArray(value) ? value : [value])
      .map((item: unknown) => (typeof item === 'string' ? item.trim() : ''))
      .filter((item) => item.length > 0);
    return items.length > 0 ? items : undefined;
  });
}
