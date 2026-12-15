-- Admin-curated homepage sections (products, vendors, professionals, coupons).
-- AlterEnum
ALTER TYPE "NotificationEventType" ADD VALUE 'COUPON_FEATURED';

-- CreateEnum
CREATE TYPE "HomepageSection" AS ENUM ('FEATURED_PRODUCTS', 'FEATURED_VENDORS', 'FEATURED_PROFESSIONALS', 'EXCLUSIVE_COUPONS');

-- CreateTable
CREATE TABLE "homepage_section_items" (
    "id" TEXT NOT NULL,
    "section" "HomepageSection" NOT NULL,
    "entityId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "homepage_section_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "homepage_section_items_section_deletedAt_sortOrder_idx" ON "homepage_section_items"("section", "deletedAt", "sortOrder");

-- An entity appears once per live section.
CREATE UNIQUE INDEX "homepage_section_items_live_entity_key"
ON "homepage_section_items"("section", "entityId")
WHERE "deletedAt" IS NULL;

-- One item per position; also makes two concurrent saves conflict instead of merging.
CREATE UNIQUE INDEX "homepage_section_items_live_position_key"
ON "homepage_section_items"("section", "sortOrder")
WHERE "deletedAt" IS NULL;

-- AddForeignKey
ALTER TABLE "homepage_section_items" ADD CONSTRAINT "homepage_section_items_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
