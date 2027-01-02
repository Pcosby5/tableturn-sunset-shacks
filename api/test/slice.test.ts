import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { app } from "../src/app";
import { db } from "../src/db";
import { hashPin } from "../src/modules/auth/password";
import { isHappyHour } from "../src/modules/orders/price";

process.env.JWT_SECRET ??= "test-only-secret";
const server = app.listen(0);
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
after(async () => { server.close(); await db.$disconnect(); });

const call = async (path: string, token = "", body?: object) => {
  const res = await fetch(url + path, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
};

test("happy hour edges in India time", () => {
  const ist = (t: string) => new Date(`2027-01-01T${t}:00+05:30`);
  assert.equal(isHappyHour(ist("15:59")), false);
  assert.equal(isHappyHour(ist("16:00")), true);
  assert.equal(isHappyHour(ist("18:59")), true);
  assert.equal(isHappyHour(ist("19:00")), false);
});

test("a captain's drink reaches the bar screen once", async () => {
  const code = randomUUID();
  const company = await db.company.create({ data: { code, name: "T" } });
  const outlet = await db.outlet.create({ data: { companyId: company.id, name: "S" } });
  const place = await db.place.create({ data: { outletId: outlet.id, label: "Table 1" } });
  const item = await db.menuItem.create({
    data: {
      outletId: outlet.id, code: "T-BEER", name: "Beer", section: "BAR", station: "BAR",
      pricePaise: 100, taxPercent: 18,
    },
  });
  const barStation = await db.station.create({ data: { outletId: outlet.id, type: "BAR" } });
  const login = async (role: "CAPTAIN" | "STATION") => {
    await db.staff.create({
      data: {
        companyId: company.id, outletId: outlet.id, code: role, role, pinHash: hashPin("1111"),
        stationId: role === "STATION" ? barStation.id : null,
      },
    });
    return (await call("/auth/login", "", { company: code, code: role, pin: "1111" })).body.token;
  };
  const captain = await login("CAPTAIN");
  const bar = await login("STATION");
  const order = { placeId: place.id, requestId: "r1", items: [{ menuItemId: item.id, quantity: 2 }] };

  assert.equal((await call("/orders", captain, order)).status, 201);
  assert.equal((await call("/orders", captain, order)).status, 200);
  assert.equal((await call("/orders", bar, order)).status, 403);

  const tickets = (await call("/kitchen/tickets?station=BAR", bar)).body;
  assert.equal(tickets.length, 1);
  assert.equal(tickets[0].quantity, 2);
});
