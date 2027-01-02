import type { MenuItem } from "@prisma/client";
import { priceAt } from "../orders/price";

export type MenuItemNow = {
  id: string;
  code: string;
  name: string;
  section: string;
  station: MenuItem["station"];
  taxPercent: number;
  happyHour: boolean;
  unitPricePaise: number;
  happyPricePaise: number | null;
};

// Current price and happy-hour mark for each item at a given time.
// Happy hour runs 4.00 to 6.59 pm India time (see orders/price.ts).
export function menuItemsNow(items: MenuItem[], at: Date): MenuItemNow[] {
  return items.map((item) => ({
    id: item.id,
    code: item.code,
    name: item.name,
    section: item.section,
    station: item.station,
    taxPercent: item.taxPercent,
    happyPricePaise: item.happyPricePaise,
    ...priceAt(item, at),
  }));
}
