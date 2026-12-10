import { Transform } from 'class-transformer';
import { parsePhoneNumberFromString } from 'libphonenumber-js';

const DEFAULT_PHONE_COUNTRY = 'IN';

/**
 * Normalizes an Indian phone number to E.164 (+91XXXXXXXXXX).
 * `9876543210`, `09876543210` and `+91 98765 43210` all map to the same value.
 * Returns undefined for empty or unparseable input.
 */
export function normalizePhone(value?: string | null): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  const parsed = parsePhoneNumberFromString(trimmed, DEFAULT_PHONE_COUNTRY);
  if (!parsed || !parsed.isValid()) return undefined;
  return parsed.number;
}

/** Trims and lowercases an email. Returns undefined for empty input. */
export function normalizeEmail(value?: string | null): string | undefined {
  const trimmed = value?.trim().toLowerCase();
  return trimmed ? trimmed : undefined;
}

/**
 * DTO transform: normalize a phone to E.164 when it parses, otherwise keep the
 * raw value so `@IsPhoneNumber` reports the validation error.
 */
export function NormalizePhone() {
  return Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? (normalizePhone(value) ?? value) : value,
  );
}

/** DTO transform: trim + lowercase an email string. */
export function NormalizeEmail() {
  return Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  );
}
