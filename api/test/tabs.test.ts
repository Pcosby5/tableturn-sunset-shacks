import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { app } from "../src/app";
import { db } from "../src/db";
import { hashPin } from "../src/modules/auth/password";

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

async function makeShack(label = "Table 4") {
  const code = randomUUID();
  const company = await db.company.create({ data: { code, name: "T" } });
  const outlet = await db.outlet.create({ data: { companyId: company.id, name: "Baga" } });
  const place = await db.place.create({ data: { outletId: outlet.id, label } });
  const staff = await db.staff.create({
    data: { companyId: company.id, outletId: outlet.id, code: "CAP", role: "CAPTAIN", pinHash: hashPin("1111") },
  });
  const login = await call("/auth/login", "", { company: code, code: "CAP", pin: "1111" });
  return { company, outlet, place, staff, captain: login.body.token as string };
}

const newItem = (
  outletId: string,
  data: { code: string; name: string; pricePaise: number; happyPricePaise?: number; taxPercent: number },
) =>
  db.menuItem.create({
    data: {
      outletId, code: data.code, name: data.name, section: "BAR", station: "BAR",
      pricePaise: data.pricePaise, happyPricePaise: data.happyPricePaise ?? null,
      taxPercent: data.taxPercent,
    },
  });

test("tab totals use the prices saved on each order line", async () => {
  const { outlet, place, captain } = await makeShack();
  const beer = await newItem(outlet.id, { code: "B1", name: "Beer", pricePaise: 10000, taxPercent: 18 });
  const curry = await newItem(outlet.id, { code: "F1", name: "Fish Curry", pricePaise: 5000, taxPercent: 5 });

  const placed = await call("/orders", captain, {
    placeId: place.id, requestId: "r1",
    items: [{ menuItemId: beer.id, quantity: 2 }, { menuItemId: curry.id, quantity: 1 }],
  });
  assert.equal(placed.status, 201);

  // Prices change after the order; the tab must not change
  await db.menuItem.update({ where: { id: beer.id }, data: { pricePaise: 99000 } });
  await db.menuItem.update({ where: { id: curry.id }, data: { pricePaise: 88000 } });

  const res = await call(`/tabs/open?placeId=${place.id}`, captain);
  assert.equal(res.status, 200);
  assert.equal(res.body.place.label, "Table 4");
  assert.equal(res.body.lines.length, 2);
  const beerLine = res.body.lines.find((l: any) => l.name === "Beer");
  const curryLine = res.body.lines.find((l: any) => l.name === "Fish Curry");
  assert.equal(beerLine.quantity, 2);
  assert.equal(beerLine.unitPricePaise, 10000);
  assert.equal(beerLine.happyHour, false);
  assert.ok(beerLine.orderTime);
  assert.equal(curryLine.quantity, 1);
  assert.equal(curryLine.unitPricePaise, 5000);

  // 2 x 10000 + 1 x 5000 = 25000; GST 3600 + 250 = 3850
  assert.equal(res.body.subtotalPaise, 25000);
  assert.equal(res.body.gstPaise, 3850);
  assert.equal(res.body.totalPaise, 28850);
});

test("happy-hour lines carry the mark and the saved happy price", async () => {
  const { outlet, place, staff, captain } = await makeShack();
  const beer = await newItem(outlet.id, {
    code: "B2", name: "Beer", pricePaise: 24000, happyPricePaise: 17000, taxPercent: 18,
  });
  const tab = await db.tab.create({ data: { placeId: place.id, openPlaceId: place.id } });
  const orderAt = new Date("2027-01-01T16:30:00+05:30");
  await db.order.create({
    data: {
      tabId: tab.id, staffId: staff.id, requestId: "hh-1", source: "CAPTAIN", createdAt: orderAt,
      lines: {
        create: [
          { menuItemId: beer.id, station: "BAR", quantity: 1, unitPricePaise: 17000, taxPercent: 18, happyHour: true },
          { menuItemId: beer.id, station: "BAR", quantity: 2, unitPricePaise: 24000, taxPercent: 18, happyHour: false },
        ],
      },
    },
  });

  const res = await call(`/tabs/open?placeId=${place.id}`, captain);
  assert.equal(res.status, 200);
  const hh = res.body.lines.find((l: any) => l.happyHour);
  const normal = res.body.lines.find((l: any) => !l.happyHour);
  assert.equal(hh.unitPricePaise, 17000);
  assert.equal(hh.orderTime, orderAt.toISOString());
  assert.equal(normal.unitPricePaise, 24000);

  // 17000 + 48000 = 65000; GST 3060 + 8640 = 11700
  assert.equal(res.body.subtotalPaise, 65000);
  assert.equal(res.body.gstPaise, 11700);
  assert.equal(res.body.totalPaise, 76700);
});

test("an empty place shows an empty tab with zero totals", async () => {
  const { place, captain } = await makeShack("Sunbed 12");
  const res = await call(`/tabs/open?placeId=${place.id}`, captain);
  assert.equal(res.status, 200);
  assert.equal(res.body.place.label, "Sunbed 12");
  assert.equal(res.body.tabId, null);
  assert.deepEqual(res.body.lines, []);
  assert.equal(res.body.subtotalPaise, 0);
  assert.equal(res.body.gstPaise, 0);
  assert.equal(res.body.totalPaise, 0);
});

test("a place in another company or outlet returns not found", async () => {
  const a = await makeShack();
  const b = await makeShack();
  const otherOutlet = await db.outlet.create({ data: { companyId: a.company.id, name: "Anjuna" } });
  const otherPlace = await db.place.create({ data: { outletId: otherOutlet.id, label: "Table 9" } });

  assert.equal((await call(`/tabs/open?placeId=${b.place.id}`, a.captain)).status, 404);
  assert.equal((await call(`/tabs/open?placeId=${otherPlace.id}`, a.captain)).status, 404);
  assert.equal((await call(`/tabs/open?placeId=${a.place.id}`, a.captain)).status, 200);
  assert.equal((await call("/tabs/open", a.captain)).status, 400);
});
