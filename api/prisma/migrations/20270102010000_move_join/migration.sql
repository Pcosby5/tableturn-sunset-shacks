-- Who moved or joined a tab, between which places, and when
CREATE TYPE "TabAction" AS ENUM ('MOVE', 'JOIN');

CREATE TABLE "TabLog" (
    "id" TEXT NOT NULL,
    "tabId" TEXT NOT NULL,
    "action" "TabAction" NOT NULL,
    "staffId" TEXT NOT NULL,
    "fromPlaceId" TEXT NOT NULL,
    "toPlaceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TabLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TabLog_tabId_idx" ON "TabLog"("tabId");

ALTER TABLE "TabLog" ADD CONSTRAINT "TabLog_tabId_fkey" FOREIGN KEY ("tabId") REFERENCES "Tab"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TabLog" ADD CONSTRAINT "TabLog_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TabLog" ADD CONSTRAINT "TabLog_fromPlaceId_fkey" FOREIGN KEY ("fromPlaceId") REFERENCES "Place"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TabLog" ADD CONSTRAINT "TabLog_toPlaceId_fkey" FOREIGN KEY ("toPlaceId") REFERENCES "Place"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
