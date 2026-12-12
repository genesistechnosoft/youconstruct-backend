-- User profile photos move to media_links (entityType USER, context PROFILE_PHOTO).
-- The API still returns avatarUrl, resolved from media.

-- AlterEnum
ALTER TYPE "MediaEntityType" ADD VALUE 'USER';

-- AlterTable
ALTER TABLE "users" DROP COLUMN "avatarUrl";
