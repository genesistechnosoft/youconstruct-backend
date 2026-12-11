-- AlterTable
ALTER TABLE "products" ADD COLUMN "publishedAt" TIMESTAMP(3);

-- Backfill: products that are or were live (INACTIVE is only reachable by
-- unpublishing an ACTIVE product). createdAt is the closest value we have.
UPDATE "products"
SET "publishedAt" = "createdAt"
WHERE "publishedAt" IS NULL
  AND "status" IN ('ACTIVE', 'INACTIVE');

-- CreateIndex
CREATE INDEX "products_status_deletedAt_publishedAt_idx" ON "products"("status", "deletedAt", "publishedAt");

-- Seed the new-arrivals window setting (deploy does not run the seed).
INSERT INTO platform_settings
  (id, namespace, key, value, "valueType", label, description, "isEditable", "isPublic", "createdAt", "updatedAt")
VALUES
  (
    gen_random_uuid(), 'catalog', 'newArrivalDays', '30'::jsonb,
    'NUMBER', 'New arrival window (days)',
    'A product counts as a new arrival for this many days after it first goes live.',
    true, false, NOW(), NOW()
  )
ON CONFLICT ("namespace", "key") DO NOTHING;
