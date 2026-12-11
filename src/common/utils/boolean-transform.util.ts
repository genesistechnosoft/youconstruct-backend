import { Transform } from 'class-transformer';

/**
 * DTO transform for boolean query/multipart fields sent as strings.
 *
 * Reads the raw input from `obj[key]` instead of `value`: the global
 * ValidationPipe uses `enableImplicitConversion`, which coerces the string
 * first via Boolean("false") === true. "true"/"false" (and real booleans) map
 * to booleans; anything else is passed through so `@IsBoolean` rejects it.
 */
export function ToBoolean() {
  return Transform(
    ({ obj, key }: { obj: Record<string, unknown>; key: string }) => {
      const raw = obj[key];
      if (raw === 'true' || raw === true) return true;
      if (raw === 'false' || raw === false) return false;
      return raw;
    },
  );
}
