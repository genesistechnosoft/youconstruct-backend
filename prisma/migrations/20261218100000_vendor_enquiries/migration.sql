-- Customer enquiries to vendors they pick, with one quotation per vendor.
-- CreateEnum
CREATE TYPE "VendorEnquiryStatus" AS ENUM ('OPEN', 'VENDOR_SELECTED', 'CLOSED', 'REMOVED');

-- AlterEnum
ALTER TYPE "MediaEntityType" ADD VALUE 'VENDOR_ENQUIRY';
ALTER TYPE "MediaEntityType" ADD VALUE 'VENDOR_QUOTATION';

-- AlterEnum
ALTER TYPE "NotificationEventType" ADD VALUE 'VENDOR_ENQUIRY_RECEIVED';
ALTER TYPE "NotificationEventType" ADD VALUE 'VENDOR_QUOTATION_RECEIVED';
ALTER TYPE "NotificationEventType" ADD VALUE 'VENDOR_QUOTATION_SELECTED';
ALTER TYPE "NotificationEventType" ADD VALUE 'VENDOR_QUOTATION_NOT_SELECTED';
ALTER TYPE "NotificationEventType" ADD VALUE 'VENDOR_ENQUIRY_REMOVED';

-- CreateTable
CREATE TABLE "vendor_enquiries" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "contactName" TEXT NOT NULL,
    "contactPhone" VARCHAR(20) NOT NULL,
    "details" VARCHAR(2000),
    "addressLine" VARCHAR(300),
    "cityId" TEXT NOT NULL,
    "pincode" VARCHAR(6) NOT NULL,
    "status" "VendorEnquiryStatus" NOT NULL DEFAULT 'OPEN',
    "closedAt" TIMESTAMP(3),
    "removedAt" TIMESTAMP(3),
    "removedByUserId" TEXT,
    "removalReason" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vendor_enquiries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vendor_enquiry_recipients" (
    "id" TEXT NOT NULL,
    "enquiryId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "quotedAmount" DECIMAL(12,2),
    "quotationNote" VARCHAR(1000),
    "quotedAt" TIMESTAMP(3),
    "selectedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vendor_enquiry_recipients_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "vendor_enquiries_customerId_createdAt_idx" ON "vendor_enquiries"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "vendor_enquiries_status_createdAt_idx" ON "vendor_enquiries"("status", "createdAt");

-- CreateIndex
CREATE INDEX "vendor_enquiry_recipients_vendorId_createdAt_idx" ON "vendor_enquiry_recipients"("vendorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "vendor_enquiry_recipients_enquiryId_vendorId_key" ON "vendor_enquiry_recipients"("enquiryId", "vendorId");

-- At most one selected vendor per enquiry.
CREATE UNIQUE INDEX "vendor_enquiry_recipients_one_selected"
ON "vendor_enquiry_recipients"("enquiryId")
WHERE "selectedAt" IS NOT NULL;

-- AddForeignKey
ALTER TABLE "vendor_enquiries" ADD CONSTRAINT "vendor_enquiries_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_enquiries" ADD CONSTRAINT "vendor_enquiries_removedByUserId_fkey" FOREIGN KEY ("removedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_enquiries" ADD CONSTRAINT "vendor_enquiries_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_enquiry_recipients" ADD CONSTRAINT "vendor_enquiry_recipients_enquiryId_fkey" FOREIGN KEY ("enquiryId") REFERENCES "vendor_enquiries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_enquiry_recipients" ADD CONSTRAINT "vendor_enquiry_recipients_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "vendor_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
