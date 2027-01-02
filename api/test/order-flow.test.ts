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

async function makeShack() {
  const code = randomUUID();
  const company = await db.company.create({ data: { code, name: "T" } });
  const outlet = await db.outlet.create({ data: { companyId: company.id, name: "Baga" } });
  const table = await db.place.create({ data: { outletId: outlet.id, label: "Table 4" } });
  const sunbed = await db.place.create({ data: { outletId: outlet.id, label: "Sunbed 12" } });
  const bar = await db.station.create({ data: { outletId: outlet.id, type: "BAR" } });
  const kitchen = await db.station.create({ data: { outletId: outlet.id, type: "KITCHEN" } });
  const beer = await db.menuItem.create({
    data: {
      outletId: outlet.id, code: "BEER", name: "Beer", section: "BAR", station: "BAR",
      pricePaise: 20000, taxPercent: 18,
    },
  });
  const curry = await db.menuItem.create({
    data: {
      outletId: outlet.id, code: "CURRY", name: "Fish Curry", section: "FOOD", station: "KITCHEN",
      pricePaise: 10000, taxPercent: 5,
    },
  });

  const makeStaff = async (
    staffCode: string,
    role: "CAPTAIN" | "CASHIER" | "MANAGER" | "STATION",
    stationId: string | null = null,
  ) => {
    const staff = await db.staff.create({
      data: { companyId: company.id, outletId: outlet.id, code: staffCode, role, stationId, pinHash: hashPin("1111") },
    });
    const login = await call("/auth/login", "", { company: code, code: staffCode, pin: "1111" });
    assert.equal(login.status, 200);
    return { staff, token: login.body.token as string };
  };
  const captain = await makeStaff("CAP", "CAPTAIN");
  const cashier = await makeStaff("CASH", "CASHIER");
  const manager = await makeStaff("MGR", "MANAGER");
  const barStaff = await makeStaff("BAR", "STATION", bar.id);
  const kitchenStaff = await makeStaff("KIT", "STATION", kitchen.id);
  return { company, outlet, table, sunbed, bar, kitchen, beer, curry, captain, cashier, manager, barStaff, kitchenStaff };
}

test("captains place captain orders; cashiers place counter and order desk orders on a table or sunbed", async () => {
  const s = await makeShack();
  const item = [{ menuItemId: s.beer.id, quantity: 1 }];

  const byCaptain = await call("/orders", s.captain.token, { placeId: s.table.id, requestId: "c1", items: item });
  assert.equal(byCaptain.status, 201);
  assert.equal(byCaptain.body.source, "CAPTAIN");
  assert.equal(byCaptain.body.status, "PLACED");

  const counter = await call("/orders", s.cashier.token, {
    placeId: s.sunbed.id, requestId: "k1", source: "COUNTER", items: item,
  });
  assert.equal(counter.status, 201);
  assert.equal(counter.body.source, "COUNTER");
  assert.equal(counter.body.status, "PLACED");
  const sunbedTab = await db.tab.findUniqueOrThrow({ where: { id: counter.body.tabId }, include: { place: true } });
  assert.equal(sunbedTab.place.id, s.sunbed.id);

  const desk = await call("/orders", s.cashier.token, {
    placeId: s.table.id, requestId: "k2", source: "ORDER_DESK", items: item,
  });
  assert.equal(desk.status, 201);
  assert.equal(desk.body.source, "ORDER_DESK");
  assert.equal(desk.body.status, "PLACED");
});

test("the server sets the source; table QR is stored and read in data but no role can place it from the API", async () => {
  const s = await makeShack();
  const item = [{ menuItemId: s.beer.id, quantity: 1 }];
  const order = (token: string, source?: string) =>
    call("/orders", token, { placeId: s.table.id, requestId: randomUUID(), ...(source ? { source } : {}), items: item });

  assert.equal((await order(s.captain.token, "COUNTER")).status, 403);
  assert.equal((await order(s.captain.token, "TABLE_QR")).status, 403);
  assert.equal((await order(s.cashier.token)).status, 400);
  assert.equal((await order(s.cashier.token, "CAPTAIN")).status, 403);
  assert.equal((await order(s.cashier.token, "TABLE_QR")).status, 403);
  assert.equal((await order(s.cashier.token, "PHONE")).status, 400);
  assert.equal((await order(s.manager.token, "COUNTER")).status, 403);
  assert.equal((await order("", "COUNTER")).status, 401);

  // A place in another outlet of the same company is refused for a cashier
  const otherOutlet = await db.outlet.create({ data: { companyId: s.company.id, name: "Anjuna" } });
  const otherPlace = await db.place.create({ data: { outletId: otherOutlet.id, label: "Table 9" } });
  const wrongPlace = await call("/orders", s.cashier.token, {
    placeId: otherPlace.id, requestId: "k9", source: "COUNTER", items: item,
  });
  assert.equal(wrongPlace.status, 404);

  // TABLE_QR is a valid saved source (for the deferred guest QR feature), read back as it is
  const tab = await db.tab.create({ data: { placeId: s.sunbed.id } });
  const qrOrder = await db.order.create({
    data: {
      tabId: tab.id, staffId: s.captain.staff.id, requestId: "qr1", source: "TABLE_QR",
      lines: {
        create: [{ menuItemId: s.beer.id, station: "BAR", quantity: 1, unitPricePaise: 20000, taxPercent: 18, happyHour: false }],
      },
    },
  });
  const read = await call(`/orders/${qrOrder.id}`, s.captain.token);
  assert.equal(read.status, 200);
  assert.equal(read.body.source, "TABLE_QR");
  assert.equal(read.body.status, "PLACED");
});

test("a price or total sent by the client is ignored", async () => {
  const s = await makeShack();
  const placed = await call("/orders", s.cashier.token, {
    placeId: s.table.id, requestId: "k1", source: "COUNTER",
    totalPaise: 1, subtotalPaise: 1, gstPaise: 0,
    items: [{ menuItemId: s.beer.id, quantity: 2, unitPricePaise: 1, pricePaise: 1, taxPercent: 0, happyHour: true }],
  });
  assert.equal(placed.status, 201);
  assert.equal(placed.body.lines.length, 1);
  assert.equal(placed.body.lines[0].unitPricePaise, 20000);
  assert.equal(placed.body.lines[0].taxPercent, 18);
  assert.equal(placed.body.lines[0].happyHour, false);

  const read = await call(`/orders/${placed.body.id}`, s.cashier.token);
  assert.equal(read.status, 200);
  assert.equal(read.body.lines[0].unitPricePaise, 20000);
  // 2 x 20000 + 18% = 47200, never the 1 sent by the client
  assert.equal(read.body.totalPaise, 47200);
});

test("order status moves only PLACED → PREPARING → READY → SERVED and refusals change nothing", async () => {
  const s = await makeShack();
  const item = [{ menuItemId: s.beer.id, quantity: 1 }];
  const status = (id: string, token: string, next: string) =>
    call(`/orders/${id}/status`, token, { status: next });
  const newOrder = async (requestId: string) => {
    const res = await call("/orders", s.captain.token, { placeId: s.table.id, requestId, items: item });
    assert.equal(res.status, 201);
    return res.body.id as string;
  };

  // The full chain, using the bar station for kitchen steps and captain for serving
  const id = await newOrder("s1");
  const otherStation = await status(id, s.kitchenStaff.token, "PREPARING");
  assert.equal(otherStation.status, 403);
  assert.equal((await call(`/orders/${id}`, s.captain.token)).body.status, "PLACED");

  const preparing = await status(id, s.barStaff.token, "PREPARING");
  assert.equal(preparing.status, 200);
  assert.equal(preparing.body.status, "PREPARING");
  const ready = await status(id, s.barStaff.token, "READY");
  assert.equal(ready.status, 200);
  assert.equal(ready.body.status, "READY");
  const served = await status(id, s.captain.token, "SERVED");
  assert.equal(served.status, 200);
  assert.equal(served.body.status, "SERVED");
  assert.equal(served.body.totalPaise, 23600);

  // After SERVED nothing changes
  assert.equal((await status(id, s.captain.token, "PREPARING")).status, 409);
  assert.equal((await status(id, s.cashier.token, "SERVED")).status, 409);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id } })).status, "SERVED");

  // Skips, repeats and backwards moves are refused and leave the order as it was
  const second = await newOrder("s2");
  assert.equal((await status(second, s.cashier.token, "READY")).status, 409);
  assert.equal((await status(second, s.cashier.token, "SERVED")).status, 409);
  assert.equal((await status(second, s.cashier.token, "PLACED")).status, 409);
  assert.equal((await call(`/orders/${second}`, s.cashier.token)).body.status, "PLACED");
  assert.equal((await status(second, s.cashier.token, "DONE")).status, 400);
  assert.equal((await status(second, "", "PREPARING")).status, 401);
  assert.equal((await status(second, s.manager.token, "PREPARING")).status, 403);

  const moved = await status(second, s.cashier.token, "PREPARING");
  assert.equal(moved.status, 200);
  assert.equal((await status(second, s.cashier.token, "PLACED")).status, 409);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: second } })).status, "PREPARING");

  // Another company's captain sees not found
  const other = await makeShack();
  assert.equal((await status(second, other.captain.token, "READY")).status, 404);
});
