-- CreateEnum
CREATE TYPE "OtpChannel" AS ENUM ('PHONE', 'EMAIL');

-- AlterTable
ALTER TABLE "otp_verifications" ADD COLUMN "channel" "OtpChannel" NOT NULL DEFAULT 'PHONE';
