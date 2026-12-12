-- Customer enquiries to professionals: one-way lead with a contact snapshot.
-- AlterEnum
ALTER TYPE "NotificationEventType" ADD VALUE 'ENQUIRY_RECEIVED';

-- CreateEnum
CREATE TYPE "EnquiryStatus" AS ENUM ('NEW', 'CONTACTED', 'CLOSED');

-- CreateTable
CREATE TABLE "professional_enquiries" (
    "id" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" VARCHAR(20) NOT NULL,
    "city" VARCHAR(100),
    "budgetRange" "BudgetRange",
    "message" VARCHAR(1000) NOT NULL,
    "status" "EnquiryStatus" NOT NULL DEFAULT 'NEW',
    "contactedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "professional_enquiries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "professional_enquiries_professionalId_deletedAt_createdAt_idx" ON "professional_enquiries"("professionalId", "deletedAt", "createdAt");

-- CreateIndex
CREATE INDEX "professional_enquiries_professionalId_status_deletedAt_crea_idx" ON "professional_enquiries"("professionalId", "status", "deletedAt", "createdAt");

-- CreateIndex
CREATE INDEX "professional_enquiries_customerId_deletedAt_createdAt_idx" ON "professional_enquiries"("customerId", "deletedAt", "createdAt");

-- CreateIndex
CREATE INDEX "professional_enquiries_status_deletedAt_createdAt_idx" ON "professional_enquiries"("status", "deletedAt", "createdAt");

-- One NEW enquiry per customer per professional.
CREATE UNIQUE INDEX "professional_enquiries_one_new_per_professional"
ON "professional_enquiries"("customerId", "professionalId")
WHERE "status" = 'NEW' AND "deletedAt" IS NULL;

-- AddForeignKey
ALTER TABLE "professional_enquiries" ADD CONSTRAINT "professional_enquiries_professionalId_fkey" FOREIGN KEY ("professionalId") REFERENCES "professional_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "professional_enquiries" ADD CONSTRAINT "professional_enquiries_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
