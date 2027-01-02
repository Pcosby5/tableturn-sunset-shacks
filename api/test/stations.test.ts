import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { StationType } from "@prisma/client";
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

const TYPES: StationType[] = ["BAR", "KITCHEN", "TANDOOR", "PIZZA", "BEACH"];

async function makeShack(label = "Table 4") {
  const code = randomUUID();
  const company = await db.company.create({ data: { code, name: "T" } });
  const outlet = await db.outlet.create({ data: { companyId: company.id, name: "Baga" } });
  const place = await db.place.create({ data: { outletId: outlet.id, label } });
  const stations = {} as Record<StationType, { id: string }>;
  for (const type of TYPES) {
    stations[type] = await db.station.create({ data: { outletId: outlet.id, type } });
  }

  const login = async (staffCode: string, role: "CAPTAIN" | "STATION", stationId: string | null) => {
    await db.staff.create({
      data: { companyId: company.id, outletId: outlet.id, code: staffCode, role, stationId, pinHash: hashPin("1111") },
    });
    const res = await call("/auth/login", "", { company: code, code: staffCode, pin: "1111" });
    return { token: res.body.token as string, station: res.body.station as string | null };
  };

  const captainLogin = await login("CAP", "CAPTAIN", null);
  const tokens = {} as Record<StationType, string>;
  const stationOf = {} as Record<StationType, string | null>;
  for (const type of TYPES) {
    const result = await login(type, "STATION", stations[type].id);
    tokens[type] = result.token;
    stationOf[type] = result.station;
  }

  const item = (code: string, name: string, section: string, station: StationType, pricePaise: number, taxPercent: number) =>
    db.menuItem.create({
      data: { outletId: outlet.id, code, name, section, station, pricePaise, taxPercent },
    });
  const items = {
    beer: await item("B1", "Beer", "BAR", "BAR", 20000, 18),
    xacuti: await item("K1", "Veg Xacuti", "FOOD", "KITCHEN", 36000, 5),
    naan: await item("T1", "Butter Naan", "FOOD", "TANDOOR", 8000, 5),
    pizza: await item("P1", "Pizza Margherita", "FOOD", "PIZZA", 42000, 5),
    sunbed: await item("S1", "Sunbed (Half Day)", "BEACH", "BEACH", 30000, 18),
  };

  return {
    company, outlet, place, items, tokens, stationOf,
    captain: captainLogin.token, captainStation: captainLogin.station, code,
  };
}

test("one order with several items sends each line to its own station", async () => {
  const shack = await makeShack();
  const { place, captain, tokens, items } = shack;
  const placed = await call("/orders", captain, {
    placeId: place.id,
    requestId: "many-1",
    items: [
      { menuItemId: items.beer.id, quantity: 2 },
      { menuItemId: items.xacuti.id, quantity: 3 },
      { menuItemId: items.naan.id, quantity: 1 },
      { menuItemId: items.pizza.id, quantity: 2 },
      { menuItemId: items.sunbed.id, quantity: 1 },
    ],
  });
  assert.equal(placed.status, 201);
  assert.equal(placed.body.lines.length, 5);
  const lineFor = (menuItemId: string) =>
    placed.body.lines.find((l: any) => l.menuItemId === menuItemId);
  assert.equal(lineFor(items.beer.id).station, "BAR");
  assert.equal(lineFor(items.xacuti.id).station, "KITCHEN");
  assert.equal(lineFor(items.naan.id).station, "TANDOOR");
  assert.equal(lineFor(items.pizza.id).station, "PIZZA");
  assert.equal(lineFor(items.sunbed.id).station, "BEACH");
  assert.equal(lineFor(items.xacuti.id).quantity, 3);

  const expected: [StationType, string, number][] = [
    ["BAR", "Beer", 2],
    ["KITCHEN", "Veg Xacuti", 3],
    ["TANDOOR", "Butter Naan", 1],
    ["PIZZA", "Pizza Margherita", 2],
    ["BEACH", "Sunbed (Half Day)", 1],
  ];
  for (const [type, name, quantity] of expected) {
    const tickets = await call("/kitchen/tickets", tokens[type]);
    assert.equal(tickets.status, 200);
    assert.equal(tickets.body.length, 1, `${type} has one ticket`);
    assert.equal(tickets.body[0].item, name);
    assert.equal(tickets.body[0].quantity, quantity);
    assert.equal(tickets.body[0].station, type);
    assert.equal(tickets.body[0].place, "Table 4");
    assert.ok(!Number.isNaN(Date.parse(tickets.body[0].at)));
  }

  // Sending the same request again does not double the tickets
  assert.equal((await call("/orders", captain, {
    placeId: place.id,
    requestId: "many-1",
    items: [{ menuItemId: items.xacuti.id, quantity: 3 }],
  })).status, 200);
  assert.equal((await call("/kitchen/tickets", tokens.KITCHEN)).body.length, 1);

  // A later menu station change does not move the old line
  await db.menuItem.update({ where: { id: items.xacuti.id }, data: { station: "BAR" } });
  const kitchen = await call("/kitchen/tickets", tokens.KITCHEN);
  const bar = await call("/kitchen/tickets", tokens.BAR);
  assert.equal(kitchen.body.length, 1);
  assert.equal(kitchen.body[0].item, "Veg Xacuti");
  assert.equal(bar.body.length, 1);
  assert.equal(bar.body[0].item, "Beer");
});

test("a station account sees its own station and outlet only", async () => {
  const a = await makeShack("Table 4");
  const b = await makeShack("Table 9");
  for (const shack of [a, b]) {
    const placed = await call("/orders", shack.captain, {
      placeId: shack.place.id,
      requestId: "one",
      items: [{ menuItemId: shack.items.xacuti.id, quantity: 1 }],
    });
    assert.equal(placed.status, 201);
  }

  const own = await call("/kitchen/tickets", a.tokens.KITCHEN);
  assert.equal(own.status, 200);
  assert.equal(own.body.length, 1);
  assert.equal(own.body[0].place, "Table 4");
  assert.equal(own.body[0].item, "Veg Xacuti");

  // Asking for another station is refused
  assert.equal((await call("/kitchen/tickets?station=BAR", a.tokens.KITCHEN)).status, 403);
  assert.equal((await call("/kitchen/tickets?station=NOPE", a.tokens.KITCHEN)).status, 403);
  // Asking for its own station explicitly is fine
  assert.equal((await call("/kitchen/tickets?station=KITCHEN", a.tokens.KITCHEN)).status, 200);

  // The other company's kitchen sees only its own ticket
  const other = await call("/kitchen/tickets", b.tokens.KITCHEN);
  assert.equal(other.body.length, 1);
  assert.equal(other.body[0].place, "Table 9");
  assert.notEqual(other.body[0].id, own.body[0].id);

  // Captains cannot open a station screen
  assert.equal((await call("/kitchen/tickets", a.captain)).status, 403);
});

test("station accounts sign in with their station; unassigned ones are refused", async () => {
  const shack = await makeShack();
  for (const type of TYPES) {
    assert.equal(shack.stationOf[type], type);
  }
  assert.equal(shack.captainStation, null);

  const unassigned = await db.staff.create({
    data: {
      companyId: shack.company.id, outletId: shack.outlet.id, code: "NO-STATION",
      role: "STATION", pinHash: hashPin("1111"),
    },
  });
  assert.ok(unassigned.id);
  const login = await call("/auth/login", "", { company: shack.code, code: "NO-STATION", pin: "1111" });
  assert.equal(login.status, 200);
  assert.equal(login.body.station, null);
  assert.equal((await call("/kitchen/tickets", login.body.token)).status, 403);
});
