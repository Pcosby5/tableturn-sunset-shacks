import { PrismaClient } from "@prisma/client";
import { hashPin } from "../src/modules/auth/password";

const db = new PrismaClient();
const STATIONS = ["BAR", "KITCHEN", "TANDOOR", "PIZZA", "BEACH"] as const;

async function main() {
  const pin = process.env.SEED_PIN;
  if (!pin) throw new Error("Set SEED_PIN before seeding");

  const company = await db.company.upsert({
    where: { code: "sunset" },
    update: {},
    create: { code: "sunset", name: "Sunset Shacks LLP" },
  });
  const outlet = await db.outlet.upsert({
    where: { companyId_name: { companyId: company.id, name: "Baga" } },
    update: {},
    create: { companyId: company.id, name: "Baga" },
  });
  const stations = new Map<string, string>();
  for (const type of STATIONS) {
    const station = await db.station.upsert({
      where: { outletId_type: { outletId: outlet.id, type } },
      update: {},
      create: { outletId: outlet.id, type },
    });
    stations.set(type, station.id);
  }

  const accounts: { code: string; role: "ADMIN" | "MANAGER" | "CAPTAIN" | "CASHIER" | "STATION"; station?: string }[] = [
    { code: "TEST-ADMIN", role: "ADMIN" },
    { code: "TEST-CAPTAIN", role: "CAPTAIN" },
    { code: "TEST-CASHIER", role: "CASHIER" },
    { code: "TEST-MANAGER", role: "MANAGER" },
    ...STATIONS.map((type) => ({ code: `TEST-${type}`, role: "STATION" as const, station: type })),
    // Old station test account now works at the bar
    { code: "TEST-STATION", role: "STATION", station: "BAR" },
  ];
  for (const account of accounts) {
    const stationId = account.station ? stations.get(account.station)! : null;
    await db.staff.upsert({
      where: { companyId_code: { companyId: company.id, code: account.code } },
      update: { role: account.role, outletId: outlet.id, stationId },
      create: {
        companyId: company.id,
        outletId: outlet.id,
        stationId,
        code: account.code,
        role: account.role,
        pinHash: hashPin(pin),
      },
    });
  }
  for (const label of ["Table 4", "Sunbed 12"]) {
    await db.place.upsert({
      where: { outletId_label: { outletId: outlet.id, label } },
      update: {},
      create: { outletId: outlet.id, label },
    });
  }
  // Made-up prices: never commit the client's menu. Kept off sale so they are hidden.
  for (const [name, pricePaise] of [["Test Beer", 20000], ["Test Mojito", 30000]] as const) {
    await db.menuItem.upsert({
      where: { outletId_name: { outletId: outlet.id, name } },
      update: { onSale: false },
      create: {
        outletId: outlet.id, code: name.toUpperCase().replace(/\s+/g, "-"),
        name, section: "BAR", station: "BAR", pricePaise,
        happyPricePaise: pricePaise * 0.7, taxPercent: 18, onSale: false,
      },
    });
  }
  console.log(`Seeded. Baga outlet id: ${outlet.id}`);
}

main().finally(() => db.$disconnect());
