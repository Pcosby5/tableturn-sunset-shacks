import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { app } from "../src/app";
import { db } from "../src/db";
import { hashPin } from "../src/modules/auth/password";
import { priceAt } from "../src/modules/orders/price";
import { menuItemsNow } from "../src/modules/outlets/menu";

process.env.JWT_SECRET ??= "test-only-secret";
const server = app.listen(0);
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
after(async () => {
  server.close();
  await db.$disconnect();
});

const call = async (path: string, token = "", body?: object) => {
  const res = await fetch(url + path, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
};

async function makeCompany() {
  const code = randomUUID();
  const company = await db.company.create({ data: { code, name: "T" } });
  await db.staff.create({
    data: { companyId: company.id, code: "ADM", role: "ADMIN", pinHash: hashPin("1111") },
  });
  const login = await call("/auth/login", "", { company: code, code: "ADM", pin: "1111" });
  assert.equal(login.status, 200);
  return { company, token: login.body.token as string };
}

const newItem = (
  outletId: string,
  name: string,
  pricePaise: number,
  happyPricePaise: number | null,
  extra?: { code?: string; section?: string; station?: "BAR" | "KITCHEN"; taxPercent?: number; onSale?: boolean },
) =>
  db.menuItem.create({
    data: {
      outletId,
      code: extra?.code ?? name.toUpperCase().replace(/\s+/g, "-"),
      name,
      section: extra?.section ?? "BAR",
      station: extra?.station ?? "BAR",
      pricePaise,
      happyPricePaise,
      taxPercent: extra?.taxPercent ?? 18,
      onSale: extra?.onSale ?? true,
    },
  });

test("Virgin Mojito is Rs 220 at Anjuna and Rs 260 at Baga, and lower in happy hour", async () => {
  const { company } = await makeCompany();
  const anjuna = await db.outlet.create({ data: { companyId: company.id, name: "Anjuna" } });
  const baga = await db.outlet.create({ data: { companyId: company.id, name: "Baga" } });
  const anjunaMojito = await newItem(anjuna.id, "Virgin Mojito", 22000, 15400, { code: "VM" });
  const bagaMojito = await newItem(baga.id, "Virgin Mojito", 26000, 18000, { code: "VM" });

  const happyHour = new Date("2027-01-02T16:30:00+05:30");
  const afterHappyHour = new Date("2027-01-02T15:00:00+05:30");

  assert.deepEqual(
    menuItemsNow([anjunaMojito, bagaMojito], happyHour).map((i) => [i.name, i.station, i.unitPricePaise, i.happyHour]),
    [
      ["Virgin Mojito", "BAR", 15400, true],
      ["Virgin Mojito", "BAR", 18000, true],
    ],
  );
  assert.deepEqual(
    menuItemsNow([anjunaMojito, bagaMojito], afterHappyHour).map((i) => [i.name, i.station, i.unitPricePaise, i.happyHour]),
    [
      ["Virgin Mojito", "BAR", 22000, false],
      ["Virgin Mojito", "BAR", 26000, false],
    ],
  );
});

test("outlet menu shows only what is on sale now, with price, happy-hour mark and station", async () => {
  const { company, token } = await makeCompany();
  const anjuna = await db.outlet.create({ data: { companyId: company.id, name: "Anjuna" } });
  const baga = await db.outlet.create({ data: { companyId: company.id, name: "Baga" } });
  const mojito = await newItem(anjuna.id, "Virgin Mojito", 22000, 15400, { code: "VM" });
  const curry = await newItem(anjuna.id, "Fish Curry", 5000, null, {
    code: "FC", section: "FOOD", station: "KITCHEN", taxPercent: 5,
  });
  await newItem(anjuna.id, "Old Special", 10000, null, { code: "OS", onSale: false });
  await newItem(baga.id, "Virgin Mojito", 26000, 18000, { code: "VM" });

  const res = await call(`/outlets/${anjuna.id}/menu`, token);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.outlet, { id: anjuna.id, name: "Anjuna" });
  assert.equal(res.body.items.length, 2);
  assert.equal(res.body.items.some((i: any) => i.name === "Old Special"), false);

  const now = new Date();
  for (const expected of [mojito, curry]) {
    const row = res.body.items.find((i: any) => i.id === expected.id);
    const price = priceAt(expected, now);
    assert.equal(row.name, expected.name);
    assert.equal(row.station, expected.station);
    assert.equal(row.unitPricePaise, price.unitPricePaise);
    assert.equal(row.happyHour, price.happyHour);
  }
});

test("another company's outlet menu returns not found, and the outlet list stays in the company", async () => {
  const a = await makeCompany();
  const b = await makeCompany();
  const outlet = await db.outlet.create({ data: { companyId: a.company.id, name: "Anjuna" } });
  await newItem(outlet.id, "Virgin Mojito", 22000, 15400, { code: "VM" });

  assert.equal((await call(`/outlets/${outlet.id}/menu`, b.token)).status, 404);
  assert.equal((await call(`/outlets/${randomUUID()}/menu`, a.token)).status, 404);
  assert.equal((await call(`/outlets/${outlet.id}/menu`)).status, 401);

  const bList = await call("/outlets", b.token);
  assert.equal(bList.status, 200);
  assert.deepEqual(bList.body, []);
  const aList = await call("/outlets", a.token);
  assert.equal(aList.status, 200);
  assert.deepEqual(aList.body, [{ id: outlet.id, name: "Anjuna" }]);
});
