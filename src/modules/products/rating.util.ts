import type { Prisma } from '../../../generated/prisma/client.js';

/** Average as a number with up to 2 decimals, null while there are no reviews. */
export function toRatingSummary(product: {
  ratingAverage: Prisma.Decimal | null;
  ratingCount: number;
}) {
  return {
    ratingAverage: product.ratingAverage?.toNumber() ?? null,
    ratingCount: product.ratingCount,
  };
}
