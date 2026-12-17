-- States, cities and pincodes. Data is loaded separately with `pnpm run sync:locations`.
-- CreateTable
CREATE TABLE "states" (
    "id" TEXT NOT NULL,
    "code" VARCHAR(2) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cities" (
    "id" TEXT NOT NULL,
    "stateId" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "sourceKey" VARCHAR(120),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pincodes" (
    "pincode" VARCHAR(6) NOT NULL,
    "cityId" TEXT NOT NULL,
    "district" VARCHAR(100),
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "isApproximate" BOOLEAN NOT NULL DEFAULT false,
    "isManual" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pincodes_pkey" PRIMARY KEY ("pincode")
);

-- CreateIndex
CREATE UNIQUE INDEX "states_code_key" ON "states"("code");
CREATE UNIQUE INDEX "states_name_key" ON "states"("name");
CREATE UNIQUE INDEX "cities_stateId_slug_key" ON "cities"("stateId", "slug");
CREATE UNIQUE INDEX "cities_stateId_sourceKey_key" ON "cities"("stateId", "sourceKey");
CREATE INDEX "cities_stateId_isActive_name_idx" ON "cities"("stateId", "isActive", "name");
CREATE INDEX "pincodes_cityId_idx" ON "pincodes"("cityId");

-- AddForeignKey
ALTER TABLE "cities" ADD CONSTRAINT "cities_stateId_fkey" FOREIGN KEY ("stateId") REFERENCES "states"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pincodes" ADD CONSTRAINT "pincodes_cityId_fkey" FOREIGN KEY ("cityId") REFERENCES "cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
