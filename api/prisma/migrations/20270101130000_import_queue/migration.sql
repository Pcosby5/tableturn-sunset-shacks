-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED');

-- AlterTable
ALTER TABLE "ImportJob"
ADD COLUMN "status" "ImportStatus" NOT NULL DEFAULT 'QUEUED',
ADD COLUMN "finishedAt" TIMESTAMP(3),
ADD COLUMN "error" TEXT;

-- Jobs that ran before the queue existed are already done
UPDATE "ImportJob" SET "status" = 'COMPLETED', "finishedAt" = "createdAt";
