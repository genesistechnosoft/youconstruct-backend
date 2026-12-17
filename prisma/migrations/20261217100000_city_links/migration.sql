-- Addresses, vendors and professionals point at "cities" instead of storing
-- free-text city / state. The state comes from the city. Orders keep their
-- own text snapshot.
--
-- Existing rows are dummy data: they all get a placeholder city (the city of
-- pincode 143001, Amritsar) and, when they have no coordinates, its position.
-- Needs `pnpm run sync:locations` to have run first.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "pincodes" WHERE "pincode" = '143001')
     AND (
       EXISTS (SELECT 1 FROM "addresses")
       OR EXISTS (SELECT 1 FROM "vendor_profiles")
       OR EXISTS (SELECT 1 FROM "professional_profiles")
     ) THEN
    RAISE EXCEPTION 'Location data is missing. Run "pnpm run sync:locations" first, then apply this migration again.';
  END IF;
END;
$$;

-- AlterTable
ALTER TABLE "addresses" ADD COLUMN "cityId" TEXT;
ALTER TABLE "vendor_profiles" ADD COLUMN "cityId" TEXT;
ALTER TABLE "professional_profiles" ADD COLUMN "cityId" TEXT;

-- The search trigger and function read professional_profiles.city / state.
DROP TRIGGER "professional_profiles_search_refresh" ON "professional_profiles";

CREATE OR REPLACE FUNCTION professional_search_vector(p_id text)
RETURNS tsvector
LANGUAGE sql
STABLE
AS $$
  SELECT
    setweight(to_tsvector('english', search_normalize(p."displayName")), 'A') ||
    setweight(to_tsvector('english', search_normalize(coalesce((
      SELECT string_agg(pc."name", ' ')
      FROM "professional_profile_categories" ppc
      JOIN "professional_categories" pc ON pc."id" = ppc."categoryId"
      WHERE ppc."professionalId" = p."id"
        AND pc."isActive" = true
        AND pc."deletedAt" IS NULL
    ), ''))), 'B') ||
    setweight(to_tsvector('english', search_normalize(concat_ws(' ', c."name", s."name"))), 'B') ||
    setweight(to_tsvector('english', search_normalize(concat_ws(' ', p."tagline", p."bio"))), 'C')
  FROM "professional_profiles" p
  LEFT JOIN "cities" c ON c."id" = p."cityId"
  LEFT JOIN "states" s ON s."id" = c."stateId"
  WHERE p."id" = p_id
$$;

-- Placeholder location for existing rows.
UPDATE "addresses" t SET
  "cityId" = p."cityId",
  "latitude" = CASE WHEN t."latitude" IS NULL OR t."longitude" IS NULL THEN p."latitude" ELSE t."latitude" END,
  "longitude" = CASE WHEN t."latitude" IS NULL OR t."longitude" IS NULL THEN p."longitude" ELSE t."longitude" END
FROM "pincodes" p WHERE p."pincode" = '143001';

UPDATE "vendor_profiles" t SET
  "cityId" = p."cityId",
  "latitude" = CASE WHEN t."latitude" IS NULL OR t."longitude" IS NULL THEN p."latitude" ELSE t."latitude" END,
  "longitude" = CASE WHEN t."latitude" IS NULL OR t."longitude" IS NULL THEN p."longitude" ELSE t."longitude" END
FROM "pincodes" p WHERE p."pincode" = '143001';

UPDATE "professional_profiles" t SET
  "cityId" = p."cityId",
  "latitude" = CASE WHEN t."latitude" IS NULL OR t."longitude" IS NULL THEN p."latitude" ELSE t."latitude" END,
  "longitude" = CASE WHEN t."latitude" IS NULL OR t."longitude" IS NULL THEN p."longitude" ELSE t."longitude" END
FROM "pincodes" p WHERE p."pincode" = '143001';

-- AlterTable
ALTER TABLE "addresses"
  ALTER COLUMN "cityId" SET NOT NULL,
  ALTER COLUMN "latitude" SET NOT NULL,
  ALTER COLUMN "longitude" SET NOT NULL,
  DROP COLUMN "city",
  DROP COLUMN "state";
ALTER TABLE "vendor_profiles" DROP COLUMN "city", DROP COLUMN "state";
ALTER TABLE "professional_profiles" DROP COLUMN "city", DROP COLUMN "state";

-- CreateIndex
CREATE INDEX "vendor_profiles_cityId_idx" ON "vendor_profiles"("cityId");
CREATE INDEX "professional_profiles_cityId_idx" ON "professional_profiles"("cityId");

-- AddForeignKey
ALTER TABLE "addresses" ADD CONSTRAINT "addresses_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vendor_profiles" ADD CONSTRAINT "vendor_profiles_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "cities"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "professional_profiles" ADD CONSTRAINT "professional_profiles_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "cities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Keep the professional search vector fresh on city changes and renames.
CREATE TRIGGER professional_profiles_search_refresh
AFTER INSERT OR UPDATE OF "displayName", "cityId", "tagline", "bio"
ON "professional_profiles"
FOR EACH ROW EXECUTE FUNCTION trg_professional_profiles_search();

CREATE OR REPLACE FUNCTION trg_cities_search()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE "professional_profiles" SET "searchVector" = professional_search_vector("id")
  WHERE "cityId" = NEW."id";
  RETURN NULL;
END;
$$;

CREATE TRIGGER cities_search_refresh
AFTER UPDATE OF "name" ON "cities"
FOR EACH ROW
WHEN (OLD."name" IS DISTINCT FROM NEW."name")
EXECUTE FUNCTION trg_cities_search();

UPDATE "professional_profiles" SET "searchVector" = professional_search_vector("id");
