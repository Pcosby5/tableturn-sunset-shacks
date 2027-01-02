-- Order source and order status
CREATE TYPE "OrderSource" AS ENUM ('COUNTER', 'CAPTAIN', 'TABLE_QR', 'ORDER_DESK');
CREATE TYPE "OrderStatus" AS ENUM ('PLACED', 'PREPARING', 'READY', 'SERVED');

-- Existing orders were placed by captains, at PLACED
ALTER TABLE "Order"
  ADD COLUMN "source" "OrderSource" NOT NULL DEFAULT 'CAPTAIN',
  ADD COLUMN "status" "OrderStatus" NOT NULL DEFAULT 'PLACED';

-- Every new order must state its source
ALTER TABLE "Order" ALTER COLUMN "source" DROP DEFAULT;
