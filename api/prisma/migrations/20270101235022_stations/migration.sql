-- Add the station snapshot to order lines and backfill it from the menu item
ALTER TABLE "OrderLine" ADD COLUMN "station" "StationType";
UPDATE "OrderLine" AS ol
SET "station" = mi."station"
FROM "MenuItem" AS mi
WHERE mi."id" = ol."menuItemId";
ALTER TABLE "OrderLine" ALTER COLUMN "station" SET NOT NULL;

-- Attach station staff to one station
ALTER TABLE "Staff" ADD COLUMN "stationId" TEXT;
CREATE INDEX "Staff_stationId_idx" ON "Staff"("stationId");
ALTER TABLE "Staff" ADD CONSTRAINT "Staff_stationId_fkey"
  FOREIGN KEY ("stationId") REFERENCES "Station"("id") ON DELETE SET NULL ON UPDATE CASCADE;
