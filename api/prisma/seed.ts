import { PrismaClient } from "@prisma/client";
import { hashPin } from "../src/modules/auth/password";

const db = new PrismaClient();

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
  await db.station.upsert({
    where: { outletId_type: { outletId: outlet.id, type: "BAR" } },
    update: {},
    create: { outletId: outlet.id, type: "BAR" },
  });
  for (const role of ["ADMIN", "CAPTAIN", "STATION", "MANAGER"] as const) {
    await db.staff.upsert({
      where: { companyId_code: { companyId: company.id, code: `TEST-${role}` } },
      update: {},
      create: {
        companyId: company.id,
        outletId: outlet.id,
        code: `TEST-${role}`,
        role,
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
  // Made-up prices: never commit the client's menu
  for (const [name, pricePaise] of [["Test Beer", 20000], ["Test Mojito", 30000]] as const) {
    await db.menuItem.upsert({
      where: { outletId_name: { outletId: outlet.id, name } },
      update: {},
      create: {
        outletId: outlet.id, code: name.toUpperCase().replace(/\s+/g, "-"),
        name, section: "BAR", station: "BAR", pricePaise,
        happyPricePaise: pricePaise * 0.7, taxPercent: 18,
      },
    });
  }
  console.log(`Seeded. Baga outlet id: ${outlet.id}`);
}

main().finally(() => db.$disconnect());
