-- Reel likes, saves and shares: engagement rows, counters and share short codes.
-- reels is a new table with no rows yet, so the NOT NULL shortCode needs no backfill.
-- CreateEnum
CREATE TYPE "ReelEngagementType" AS ENUM ('LIKE', 'SAVE');

-- AlterTable
ALTER TABLE "reels" ADD COLUMN     "likeCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "saveCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "shareCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "shortCode" VARCHAR(12) NOT NULL;

-- CreateTable
CREATE TABLE "reel_engagements" (
    "id" TEXT NOT NULL,
    "reelId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "ReelEngagementType" NOT NULL,
    "activatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "reel_engagements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "reel_engagements_userId_type_deletedAt_activatedAt_idx" ON "reel_engagements"("userId", "type", "deletedAt", "activatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "reel_engagements_reelId_userId_type_key" ON "reel_engagements"("reelId", "userId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "reels_shortCode_key" ON "reels"("shortCode");

-- AddForeignKey
ALTER TABLE "reel_engagements" ADD CONSTRAINT "reel_engagements_reelId_fkey" FOREIGN KEY ("reelId") REFERENCES "reels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reel_engagements" ADD CONSTRAINT "reel_engagements_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "reels" ADD CONSTRAINT "reels_engagement_counts_check"
  CHECK ("likeCount" >= 0 AND "saveCount" >= 0 AND "shareCount" >= 0);
