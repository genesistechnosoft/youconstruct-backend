/**
 * Loads states, cities and pincodes from prisma/data/india-pincodes.csv.
 *
 *   pnpm run sync:locations
 *
 * Safe to run again at any time: everything happens in one transaction,
 * nothing is deleted, existing cities keep their admin-set name and status,
 * and pincodes an admin edited (isManual) are left alone.
 * Exits with code 1 on error.
 */
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { parseCsv } from '../src/modules/bulk-upload/csv-parser.util.js';
import { STATES } from './data/location-names.js';

const rows = parseCsv(
  readFileSync(join(process.cwd(), 'prisma/data/india-pincodes.csv'), 'utf8'),
);
const column = (name: string) => rows.map((row) => row[name]);

async function main(client: pg.PoolClient) {
  const states = Object.values(STATES);
  await client.query(
    `INSERT INTO "states" ("id", "code", "name", "updatedAt")
     SELECT gen_random_uuid()::text, s.code, s.name, now()
     FROM unnest($1::text[], $2::text[]) AS s(code, name)
     ON CONFLICT ("code") DO UPDATE
       SET "name" = EXCLUDED."name", "updatedAt" = now()
       WHERE "states"."name" <> EXCLUDED."name"`,
    [states.map((s) => s.code), states.map((s) => s.name)],
  );

  // DO NOTHING covers both a known sourceKey and an admin-added city that
  // already uses the same slug.
  const cities = await client.query(
    `INSERT INTO "cities" ("id", "stateId", "name", "slug", "sourceKey", "updatedAt")
     SELECT gen_random_uuid()::text, s."id", c.name, c.key, c.key, now()
     FROM (
       SELECT DISTINCT * FROM unnest($1::text[], $2::text[], $3::text[])
     ) AS c(state_code, key, name)
     JOIN "states" s ON s."code" = c.state_code
     ON CONFLICT DO NOTHING`,
    [column('stateCode'), column('cityKey'), column('city')],
  );

  const pincodes = await client.query(
    `INSERT INTO "pincodes" ("pincode", "cityId", "district", "latitude", "longitude", "isApproximate", "updatedAt")
     SELECT p.pincode, c."id", p.district, p.latitude, p.longitude, p.is_approximate, now()
     FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::float8[], $6::float8[], $7::bool[])
       AS p(pincode, state_code, city_key, district, latitude, longitude, is_approximate)
     JOIN "states" s ON s."code" = p.state_code
     -- Prefer the imported city; fall back to an admin-added one with that slug.
     JOIN LATERAL (
       SELECT x."id" FROM "cities" x
       WHERE x."stateId" = s."id" AND (x."sourceKey" = p.city_key OR x."slug" = p.city_key)
       ORDER BY (x."sourceKey" = p.city_key) DESC NULLS LAST
       LIMIT 1
     ) c ON true
     ON CONFLICT ("pincode") DO UPDATE SET
       "cityId" = EXCLUDED."cityId",
       "district" = EXCLUDED."district",
       "latitude" = EXCLUDED."latitude",
       "longitude" = EXCLUDED."longitude",
       "isApproximate" = EXCLUDED."isApproximate",
       "updatedAt" = now()
     WHERE NOT "pincodes"."isManual"
       AND ("pincodes"."cityId", "pincodes"."district", "pincodes"."latitude", "pincodes"."longitude", "pincodes"."isApproximate")
         IS DISTINCT FROM
         (EXCLUDED."cityId", EXCLUDED."district", EXCLUDED."latitude", EXCLUDED."longitude", EXCLUDED."isApproximate")`,
    [
      column('pincode'),
      column('stateCode'),
      column('cityKey'),
      column('district'),
      column('latitude'),
      column('longitude'),
      column('isApproximate'),
    ],
  );

  console.log(
    `${states.length} states checked, ${cities.rowCount} cities added, ${pincodes.rowCount} of ${rows.length} pincodes added or updated`,
  );
}

async function run() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await main(client);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

run().catch((error: unknown) => {
  console.error('sync-locations failed:', error);
  process.exitCode = 1;
});
