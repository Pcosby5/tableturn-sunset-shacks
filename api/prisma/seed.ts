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
  for (const role of ["CAPTAIN", "STATION", "MANAGER"] as const) {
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
  console.log(`Seeded. Baga outlet id: ${outlet.id}`);
}

main().finally(() => db.$disconnect());
