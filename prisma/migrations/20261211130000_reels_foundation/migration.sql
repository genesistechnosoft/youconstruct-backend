-- Reels foundation: reels, product tags, moderation history, Media.bucket,
-- REEL media entity type and reel notification events.

-- CreateEnum
CREATE TYPE "MediaBucket" AS ENUM ('PUBLIC', 'PRIVATE');

-- CreateEnum
CREATE TYPE "ReelAuthorType" AS ENUM ('VENDOR', 'PROFESSIONAL');

-- CreateEnum
CREATE TYPE "ReelStatus" AS ENUM ('UPLOADING', 'PENDING_REVIEW', 'PUBLISHED', 'REJECTED', 'REMOVED_BY_ADMIN', 'DELETED_BY_OWNER', 'FAILED');

-- CreateEnum
CREATE TYPE "ReelModerationAction" AS ENUM ('SUBMITTED', 'AUTO_APPROVED', 'APPROVED', 'REJECTED', 'REMOVED', 'DELETED_BY_OWNER', 'CAPTION_EDITED', 'LEGAL_HOLD_ON', 'LEGAL_HOLD_OFF', 'PURGED', 'FAILED');

-- AlterEnum
ALTER TYPE "MediaEntityType" ADD VALUE 'REEL';

-- AlterEnum
ALTER TYPE "NotificationEventType" ADD VALUE 'REEL_APPROVED';
ALTER TYPE "NotificationEventType" ADD VALUE 'REEL_REJECTED';
ALTER TYPE "NotificationEventType" ADD VALUE 'REEL_REMOVED';

-- AlterTable
ALTER TABLE "media" ADD COLUMN     "bucket" "MediaBucket" NOT NULL DEFAULT 'PUBLIC';

-- CreateTable
CREATE TABLE "reels" (
    "id" TEXT NOT NULL,
    "authorType" "ReelAuthorType" NOT NULL,
    "vendorProfileId" TEXT,
    "professionalProfileId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "caption" VARCHAR(500),
    "projectId" TEXT,
    "status" "ReelStatus" NOT NULL DEFAULT 'UPLOADING',
    "failureReason" VARCHAR(500),
    "rejectionReason" VARCHAR(500),
    "removalReason" VARCHAR(500),
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "removedByUserId" TEXT,
    "removedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "durationSeconds" DOUBLE PRECISION,
    "width" INTEGER,
    "height" INTEGER,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "isOnLegalHold" BOOLEAN NOT NULL DEFAULT false,
    "legalHoldReason" VARCHAR(500),
    "legalHoldByUserId" TEXT,
    "legalHoldAt" TIMESTAMP(3),
    "purgeAfter" TIMESTAMP(3),
    "purgedAt" TIMESTAMP(3),
    "uploadExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "reels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reel_product_tags" (
    "id" TEXT NOT NULL,
    "reelId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reel_product_tags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reel_moderation_events" (
    "id" TEXT NOT NULL,
    "reelId" TEXT NOT NULL,
    "action" "ReelModerationAction" NOT NULL,
    "fromStatus" "ReelStatus",
    "toStatus" "ReelStatus",
    "actorUserId" TEXT,
    "reason" VARCHAR(500),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reel_moderation_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "reels_status_publishedAt_idx" ON "reels"("status", "publishedAt");

-- CreateIndex
CREATE INDEX "reels_vendorProfileId_status_createdAt_idx" ON "reels"("vendorProfileId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "reels_professionalProfileId_status_createdAt_idx" ON "reels"("professionalProfileId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "reels_projectId_idx" ON "reels"("projectId");

-- CreateIndex
CREATE INDEX "reels_purgeAfter_purgedAt_isOnLegalHold_idx" ON "reels"("purgeAfter", "purgedAt", "isOnLegalHold");

-- CreateIndex
CREATE INDEX "reels_status_uploadExpiresAt_idx" ON "reels"("status", "uploadExpiresAt");

-- CreateIndex
CREATE INDEX "reel_product_tags_productId_idx" ON "reel_product_tags"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "reel_product_tags_reelId_productId_key" ON "reel_product_tags"("reelId", "productId");

-- CreateIndex
CREATE INDEX "reel_moderation_events_reelId_createdAt_idx" ON "reel_moderation_events"("reelId", "createdAt");

-- CreateIndex
CREATE INDEX "reel_moderation_events_actorUserId_idx" ON "reel_moderation_events"("actorUserId");

-- AddForeignKey
ALTER TABLE "reels" ADD CONSTRAINT "reels_vendorProfileId_fkey" FOREIGN KEY ("vendorProfileId") REFERENCES "vendor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reels" ADD CONSTRAINT "reels_professionalProfileId_fkey" FOREIGN KEY ("professionalProfileId") REFERENCES "professional_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reels" ADD CONSTRAINT "reels_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "professional_projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reels" ADD CONSTRAINT "reels_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reels" ADD CONSTRAINT "reels_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reels" ADD CONSTRAINT "reels_removedByUserId_fkey" FOREIGN KEY ("removedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reels" ADD CONSTRAINT "reels_legalHoldByUserId_fkey" FOREIGN KEY ("legalHoldByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reel_product_tags" ADD CONSTRAINT "reel_product_tags_reelId_fkey" FOREIGN KEY ("reelId") REFERENCES "reels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reel_product_tags" ADD CONSTRAINT "reel_product_tags_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reel_moderation_events" ADD CONSTRAINT "reel_moderation_events_reelId_fkey" FOREIGN KEY ("reelId") REFERENCES "reels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reel_moderation_events" ADD CONSTRAINT "reel_moderation_events_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Exactly one author FK, matching authorType. Project links are professional-only.
ALTER TABLE "reels" ADD CONSTRAINT "reels_author_check" CHECK (
  ("authorType" = 'VENDOR' AND "vendorProfileId" IS NOT NULL AND "professionalProfileId" IS NULL AND "projectId" IS NULL)
  OR
  ("authorType" = 'PROFESSIONAL' AND "professionalProfileId" IS NOT NULL AND "vendorProfileId" IS NULL)
);

ALTER TABLE "reels" ADD CONSTRAINT "reels_view_count_check" CHECK ("viewCount" >= 0);
