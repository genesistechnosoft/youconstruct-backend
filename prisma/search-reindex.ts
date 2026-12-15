/**
 * Rebuilds the full-text search vectors used by GET /api/v1/search.
 *
 *   pnpm run search:reindex
 *
 * Normally not needed: DB triggers (migration 20261214100000_search_foundation)
 * keep products."searchVector" and professional_profiles."searchVector" fresh
 * on every write. Run it after changing the vector functions in a migration,
 * or to repair data written with triggers disabled (e.g. a restore).
 * Idempotent. Exits with code 1 on error.
 */
import 'dotenv/config';
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  const products = await prisma.$executeRaw`
    UPDATE "products" SET "searchVector" = product_search_vector("id")`;
  console.log(`Reindexed ${products} products`);

  const professionals = await prisma.$executeRaw`
    UPDATE "professional_profiles" SET "searchVector" = professional_search_vector("id")`;
  console.log(`Reindexed ${professionals} professional profiles`);
}

main()
  .catch((error: unknown) => {
    console.error('Search reindex failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
