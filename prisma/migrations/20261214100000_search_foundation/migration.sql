-- Global search (/api/v1/search) foundation.
--
-- * products and professional_profiles get a weighted "searchVector"
--   (full-text, english config) kept fresh by triggers, so every write path
--   (vendor edits, admin approval, bulk upload, brand/category renames) is
--   covered without app-side hooks.
-- * Trigram GIN indexes on the name columns give typo tolerance / partial
--   matches for search, and also speed up the existing `contains` filters.

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

-- unaccent() is only STABLE; this wrapper pins the dictionary so it can be
-- declared IMMUTABLE and used consistently at index and query time.
CREATE OR REPLACE FUNCTION search_normalize(input text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE STRICT
AS $$
  SELECT lower(public.unaccent('public.unaccent'::regdictionary, input))
$$;

-- AlterTable
ALTER TABLE "products" ADD COLUMN "searchVector" tsvector;
ALTER TABLE "professional_profiles" ADD COLUMN "searchVector" tsvector;

-- ─────────────────────────────────────────────
-- Products
-- A: name, brand · B: category, tags, SKUs / variant names
-- C: short description, spec values · D: description
-- ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION product_search_vector(p_id text)
RETURNS tsvector
LANGUAGE sql
STABLE
AS $$
  SELECT
    setweight(to_tsvector('english', search_normalize(p."name")), 'A') ||
    setweight(to_tsvector('english', search_normalize(coalesce(b."name", ''))), 'A') ||
    setweight(to_tsvector('english', search_normalize(coalesce(c."name", ''))), 'B') ||
    setweight(to_tsvector('english', search_normalize(array_to_string(coalesce(p."tags", '{}'::text[]), ' '))), 'B') ||
    setweight(to_tsvector('english', search_normalize(coalesce((
      SELECT string_agg(v."sku" || ' ' || coalesce(v."name", ''), ' ')
      FROM "product_variants" v
      WHERE v."productId" = p."id" AND v."deletedAt" IS NULL
    ), ''))), 'B') ||
    setweight(to_tsvector('english', search_normalize(p."shortDescription")), 'C') ||
    setweight(to_tsvector('english', search_normalize(coalesce((
      SELECT string_agg(s."value", ' ')
      FROM "product_specs" s
      WHERE s."productId" = p."id"
    ), ''))), 'C') ||
    setweight(to_tsvector('english', search_normalize(left(p."description", 20000))), 'D')
  FROM "products" p
  LEFT JOIN "brands" b ON b."id" = p."brandId"
  LEFT JOIN "categories" c ON c."id" = p."categoryId"
  WHERE p."id" = p_id
$$;

CREATE OR REPLACE FUNCTION refresh_product_search(p_id text)
RETURNS void
LANGUAGE sql
AS $$
  UPDATE "products" SET "searchVector" = product_search_vector(p_id) WHERE "id" = p_id
$$;

-- products: own searchable columns. The refresh only writes "searchVector",
-- which is not in the column list, so it does not re-fire this trigger.
CREATE OR REPLACE FUNCTION trg_products_search()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM refresh_product_search(NEW."id");
  RETURN NULL;
END;
$$;

CREATE TRIGGER products_search_refresh
AFTER INSERT OR UPDATE OF "name", "brandId", "categoryId", "tags", "shortDescription", "description"
ON "products"
FOR EACH ROW EXECUTE FUNCTION trg_products_search();

-- product_variants / product_specs: refresh the parent product.
CREATE OR REPLACE FUNCTION trg_product_child_search()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM refresh_product_search(OLD."productId");
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE')
     AND (TG_OP = 'INSERT' OR NEW."productId" IS DISTINCT FROM OLD."productId") THEN
    PERFORM refresh_product_search(NEW."productId");
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER product_variants_search_refresh
AFTER INSERT OR DELETE OR UPDATE OF "sku", "name", "deletedAt", "productId"
ON "product_variants"
FOR EACH ROW EXECUTE FUNCTION trg_product_child_search();

CREATE TRIGGER product_specs_search_refresh
AFTER INSERT OR DELETE OR UPDATE OF "value", "productId"
ON "product_specs"
FOR EACH ROW EXECUTE FUNCTION trg_product_child_search();

-- brands / categories: a rename refreshes the products that use it.
CREATE OR REPLACE FUNCTION trg_brand_search()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE "products" SET "searchVector" = product_search_vector("id")
  WHERE "brandId" = NEW."id";
  RETURN NULL;
END;
$$;

CREATE TRIGGER brands_search_refresh
AFTER UPDATE OF "name" ON "brands"
FOR EACH ROW
WHEN (OLD."name" IS DISTINCT FROM NEW."name")
EXECUTE FUNCTION trg_brand_search();

CREATE OR REPLACE FUNCTION trg_category_search()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE "products" SET "searchVector" = product_search_vector("id")
  WHERE "categoryId" = NEW."id";
  RETURN NULL;
END;
$$;

CREATE TRIGGER categories_search_refresh
AFTER UPDATE OF "name" ON "categories"
FOR EACH ROW
WHEN (OLD."name" IS DISTINCT FROM NEW."name")
EXECUTE FUNCTION trg_category_search();

-- ─────────────────────────────────────────────
-- Professional profiles
-- A: display name · B: active category names, city, state
-- C: tagline, bio
-- ─────────────────────────────────────────────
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
    setweight(to_tsvector('english', search_normalize(concat_ws(' ', p."city", p."state"))), 'B') ||
    setweight(to_tsvector('english', search_normalize(concat_ws(' ', p."tagline", p."bio"))), 'C')
  FROM "professional_profiles" p
  WHERE p."id" = p_id
$$;

CREATE OR REPLACE FUNCTION refresh_professional_search(p_id text)
RETURNS void
LANGUAGE sql
AS $$
  UPDATE "professional_profiles" SET "searchVector" = professional_search_vector(p_id) WHERE "id" = p_id
$$;

CREATE OR REPLACE FUNCTION trg_professional_profiles_search()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM refresh_professional_search(NEW."id");
  RETURN NULL;
END;
$$;

CREATE TRIGGER professional_profiles_search_refresh
AFTER INSERT OR UPDATE OF "displayName", "city", "state", "tagline", "bio"
ON "professional_profiles"
FOR EACH ROW EXECUTE FUNCTION trg_professional_profiles_search();

CREATE OR REPLACE FUNCTION trg_professional_profile_categories_search()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM refresh_professional_search(OLD."professionalId");
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    PERFORM refresh_professional_search(NEW."professionalId");
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER professional_profile_categories_search_refresh
AFTER INSERT OR UPDATE OR DELETE ON "professional_profile_categories"
FOR EACH ROW EXECUTE FUNCTION trg_professional_profile_categories_search();

CREATE OR REPLACE FUNCTION trg_professional_categories_search()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE "professional_profiles" p
  SET "searchVector" = professional_search_vector(p."id")
  WHERE p."id" IN (
    SELECT ppc."professionalId"
    FROM "professional_profile_categories" ppc
    WHERE ppc."categoryId" = NEW."id"
  );
  RETURN NULL;
END;
$$;

CREATE TRIGGER professional_categories_search_refresh
AFTER UPDATE OF "name", "isActive", "deletedAt" ON "professional_categories"
FOR EACH ROW
WHEN (
  OLD."name" IS DISTINCT FROM NEW."name"
  OR OLD."isActive" IS DISTINCT FROM NEW."isActive"
  OR OLD."deletedAt" IS DISTINCT FROM NEW."deletedAt"
)
EXECUTE FUNCTION trg_professional_categories_search();

-- ─────────────────────────────────────────────
-- Backfill
-- ─────────────────────────────────────────────
UPDATE "products" SET "searchVector" = product_search_vector("id");
UPDATE "professional_profiles" SET "searchVector" = professional_search_vector("id");

-- ─────────────────────────────────────────────
-- Indexes
-- ─────────────────────────────────────────────
CREATE INDEX "products_searchVector_idx" ON "products" USING GIN ("searchVector");
CREATE INDEX "professional_profiles_searchVector_idx" ON "professional_profiles" USING GIN ("searchVector");

CREATE INDEX "products_name_idx" ON "products" USING GIN ("name" gin_trgm_ops);
CREATE INDEX "brands_name_idx" ON "brands" USING GIN ("name" gin_trgm_ops);
CREATE INDEX "categories_name_idx" ON "categories" USING GIN ("name" gin_trgm_ops);
CREATE INDEX "professional_profiles_displayName_idx" ON "professional_profiles" USING GIN ("displayName" gin_trgm_ops);
CREATE INDEX "vendor_profiles_businessName_idx" ON "vendor_profiles" USING GIN ("businessName" gin_trgm_ops);
