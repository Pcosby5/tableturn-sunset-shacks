-- CreateEnum
CREATE TYPE "ImportResult" AS ENUM ('LOADED', 'CORRECTED', 'LEFT_OUT');

-- AlterTable: code and section are needed for menu import; fill old rows first
ALTER TABLE "MenuItem" ADD COLUMN "code" TEXT,
ADD COLUMN "section" TEXT,
ADD COLUMN "onSale" BOOLEAN NOT NULL DEFAULT true;

UPDATE "MenuItem" SET "code" = 'LEGACY-' || "id", "section" = 'BAR' WHERE "code" IS NULL;

ALTER TABLE "MenuItem" ALTER COLUMN "code" SET NOT NULL,
ALTER COLUMN "section" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "MenuItem_outletId_code_key" ON "MenuItem"("outletId", "code");

-- CreateTable
CREATE TABLE "ImportJob" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "totalRows" INTEGER NOT NULL,
    "loadedCount" INTEGER NOT NULL,
    "correctedCount" INTEGER NOT NULL,
    "leftOutCount" INTEGER NOT NULL,

    CONSTRAINT "ImportJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportRow" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "result" "ImportResult" NOT NULL,
    "reason" TEXT NOT NULL,

    CONSTRAINT "ImportRow_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "ImportJob" ADD CONSTRAINT "ImportJob_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRow" ADD CONSTRAINT "ImportRow_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ImportJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
