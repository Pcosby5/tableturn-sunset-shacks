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

async function makeShack() {
  const code = randomUUID();
  const company = await db.company.create({ data: { code, name: "T" } });
  const outlet = await db.outlet.create({ data: { companyId: company.id, name: "Baga" } });
  const places: Record<string, { id: string; label: string }> = {};
  for (const label of ["Sunbed 12", "Table 4", "Table 5"]) {
    places[label] = await db.place.create({ data: { outletId: outlet.id, label } });
  }
  const beats = await db.station.create({ data: { outletId: outlet.id, type: "BAR" } });
  const kitchenStation = await db.station.create({ data: { outletId: outlet.id, type: "KITCHEN" } });

  const login = async (staffCode: string, role: "CAPTAIN" | "STATION", stationId: string | null = null) => {
    const staff = await db.staff.create({
      data: {
        companyId: company.id, outletId: outlet.id, code: staffCode, role,
        stationId, pinHash: hashPin("1111"),
      },
    });
    const res = await call("/auth/login", "", { company: code, code: staffCode, pin: "1111" });
    return { staff, token: res.body.token as string };
  };
  const captainA = await login("CAP-A", "CAPTAIN");
  const captainB = await login("CAP-B", "CAPTAIN");
  const bar = await login("BAR", "STATION", beats.id);
  const kitchen = await login("KITCHEN", "STATION", kitchenStation.id);

  const beer = await db.menuItem.create({
    data: {
      outletId: outlet.id, code: "B1", name: "Beer", section: "BAR", station: "BAR",
      pricePaise: 20000, happyPricePaise: 14000, taxPercent: 18,
    },
  });
  const curry = await db.menuItem.create({
    data: {
      outletId: outlet.id, code: "F1", name: "Fish Curry", section: "FOOD", station: "KITCHEN" as StationType,
      pricePaise: 36000, taxPercent: 5,
    },
  });

  const order = async (token: string, placeId: string, requestId: string, at: Date, items: { menuItemId: string; quantity: number }[]) => {
    const placed = await call("/orders", token, { placeId, requestId, items });
    assert.equal(placed.status, 201);
    await db.order.update({ where: { id: placed.body.id }, data: { createdAt: at } });
    return placed.body;
  };

  return { company, outlet, places, beer, curry, captainA, captainB, bar, kitchen, order };
}

test("acceptance: move a tab from Sunbed 12 to Table 4 keeps every item and time", async () => {
  const shack = await makeShack();
  const { places, beer, curry, captainA, bar, order } = shack;
  const orderTime = new Date("2027-01-02T12:15:00+05:30");
  await order(captainA.token, places["Sunbed 12"].id, "sun-1", orderTime, [
    { menuItemId: beer.id, quantity: 2 },
    { menuItemId: curry.id, quantity: 1 },
  ]);

  const before = await call(`/tabs/open?placeId=${places["Sunbed 12"].id}`, captainA.token);
  assert.equal(before.status, 200);
  assert.equal(before.body.lines.length, 2);
  assert.equal(before.body.lines[0].orderTime, orderTime.toISOString());

  const moved = await call("/tabs/move", captainA.token, {
    fromPlaceId: places["Sunbed 12"].id, toPlaceId: places["Table 4"].id,
  });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.action, "MOVE");
  assert.equal(moved.body.place.label, "Table 4");

  const afterRes = await call(`/tabs/open?placeId=${places["Table 4"].id}`, captainA.token);
  assert.equal(afterRes.status, 200);
  assert.equal(afterRes.body.place.label, "Table 4");
  assert.equal(afterRes.body.tabId, before.body.tabId);
  assert.deepEqual(afterRes.body.lines, before.body.lines);
  for (const line of afterRes.body.lines) {
    assert.equal(line.orderTime, orderTime.toISOString());
  }
  assert.equal(afterRes.body.subtotalPaise, before.body.subtotalPaise);
  assert.equal(afterRes.body.gstPaise, before.body.gstPaise);
  assert.equal(afterRes.body.totalPaise, before.body.totalPaise);

  // The old place is free and has no open tab
  const oldPlace = await call(`/tabs/open?placeId=${places["Sunbed 12"].id}`, captainA.token);
  assert.equal(oldPlace.body.tabId, null);
  assert.deepEqual(oldPlace.body.lines, []);

  // The station screen shows the new place
  const tickets = await call("/kitchen/tickets", bar.token);
  assert.equal(tickets.status, 200);
  assert.equal(tickets.body.length, 1);
  assert.equal(tickets.body[0].place, "Table 4");
  assert.equal(tickets.body[0].item, "Beer");

  // One open tab per place
  assert.equal(await db.tab.count({ where: { openPlaceId: places["Table 4"].id } }), 1);

  // Who moved it and when is logged
  const log = await db.tabLog.findFirst({ where: { tabId: before.body.tabId, action: "MOVE" } });
  assert.ok(log);
  assert.equal(log.staffId, captainA.staff.id);
  assert.equal(log.fromPlaceId, places["Sunbed 12"].id);
  assert.equal(log.toPlaceId, places["Table 4"].id);
  assert.ok(log.createdAt instanceof Date);
});

test("joining closes the old tab, keeps all lines and history, and shows the new place", async () => {
  const shack = await makeShack();
  const { places, beer, curry, captainA, bar, kitchen, order } = shack;
  const timeA = new Date("2027-01-02T12:00:00+05:30");
  const timeB = new Date("2027-01-02T12:20:00+05:30");
  await order(captainA.token, places["Table 4"].id, "t4-1", timeA, [{ menuItemId: beer.id, quantity: 2 }]);
  await order(captainA.token, places["Table 5"].id, "t5-1", timeB, [{ menuItemId: curry.id, quantity: 1 }]);

  const destBefore = await call(`/tabs/open?placeId=${places["Table 4"].id}`, captainA.token);
  const sourceBefore = await call(`/tabs/open?placeId=${places["Table 5"].id}`, captainA.token);
  const sourceTabId = sourceBefore.body.tabId;
  const expectedLines = [...sourceBefore.body.lines, ...destBefore.body.lines]
    .sort((a, b) => a.orderTime.localeCompare(b.orderTime));

  const joined = await call("/tabs/join", captainA.token, {
    fromPlaceId: places["Table 5"].id, toPlaceId: places["Table 4"].id,
  });
  assert.equal(joined.status, 200);
  assert.equal(joined.body.action, "JOIN");
  assert.equal(joined.body.place.label, "Table 4");

  const afterDest = await call(`/tabs/open?placeId=${places["Table 4"].id}`, captainA.token);
  assert.equal(afterDest.body.tabId, destBefore.body.tabId);
  assert.equal(afterDest.body.lines.length, 2);
  assert.deepEqual(
    afterDest.body.lines.map((l: any) => [l.name, l.orderTime, l.unitPricePaise, l.taxPercent]),
    expectedLines.map((l: any) => [l.name, l.orderTime, l.unitPricePaise, l.taxPercent]),
  );
  // 2 x 20000 with 18% = 40000 + 7200; 1 x 36000 with 5% = 36000 + 1800
  assert.equal(afterDest.body.subtotalPaise, 76000);
  assert.equal(afterDest.body.gstPaise, 9000);
  assert.equal(afterDest.body.totalPaise, 85000);

  // Old place is free, but the old tab row and its orders stay for history
  const afterSource = await call(`/tabs/open?placeId=${places["Table 5"].id}`, captainA.token);
  assert.equal(afterSource.body.tabId, null);
  assert.deepEqual(afterSource.body.lines, []);
  const oldTab = await db.tab.findUnique({ where: { id: sourceTabId } });
  assert.ok(oldTab);
  assert.equal(oldTab.openPlaceId, null);
  assert.equal(await db.order.count({ where: { tabId: destBefore.body.tabId } }), 2);
  assert.equal(await db.tab.count({ where: { openPlaceId: places["Table 4"].id } }), 1);

  // Station screens show the new place for both orders
  const barTickets = await call("/kitchen/tickets", bar.token);
  assert.equal(barTickets.body.length, 1);
  assert.equal(barTickets.body[0].item, "Beer");
  assert.equal(barTickets.body[0].place, "Table 4");
  const kitchenTickets = await call("/kitchen/tickets", kitchen.token);
  assert.equal(kitchenTickets.body.length, 1);
  assert.equal(kitchenTickets.body[0].item, "Fish Curry");
  assert.equal(kitchenTickets.body[0].place, "Table 4");

  // Who joined and when is logged
  const log = await db.tabLog.findFirst({ where: { tabId: destBefore.body.tabId, action: "JOIN" } });
  assert.ok(log);
  assert.equal(log.staffId, captainA.staff.id);
  assert.equal(log.fromPlaceId, places["Table 5"].id);
  assert.equal(log.toPlaceId, places["Table 4"].id);
  assert.ok(log.createdAt instanceof Date);
});

test("move and join work only in the captain's outlet and only for captains", async () => {
  const a = await makeShack();
  const b = await makeShack();
  const otherOutlet = await db.outlet.create({ data: { companyId: a.company.id, name: "Anjuna" } });
  const otherPlace = await db.place.create({ data: { outletId: otherOutlet.id, label: "Table 9" } });
  const time = new Date("2027-01-02T13:00:00+05:30");
  await a.order(a.captainA.token, a.places["Sunbed 12"].id, "a-1", time, [{ menuItemId: a.beer.id, quantity: 1 }]);
  await a.order(a.captainB.token, a.places["Table 4"].id, "b-1", time, [{ menuItemId: a.beer.id, quantity: 1 }]);

  for (const path of ["/tabs/move", "/tabs/join"]) {
    // Another outlet, another company and the same place are refused
    assert.equal((await call(path, a.captainA.token, {
      fromPlaceId: a.places["Sunbed 12"].id, toPlaceId: otherPlace.id,
    })).status, 404);
    assert.equal((await call(path, a.captainA.token, {
      fromPlaceId: otherPlace.id, toPlaceId: a.places["Table 4"].id,
    })).status, 404);
    assert.equal((await call(path, a.captainA.token, {
      fromPlaceId: a.places["Sunbed 12"].id, toPlaceId: b.places["Table 4"].id,
    })).status, 404);
    assert.equal((await call(path, a.captainA.token, {
      fromPlaceId: a.places["Sunbed 12"].id, toPlaceId: a.places["Sunbed 12"].id,
    })).status, 400);
    // Station staff cannot move or join tabs
    assert.equal((await call(path, a.bar.token, {
      fromPlaceId: a.places["Sunbed 12"].id, toPlaceId: a.places["Table 4"].id,
    })).status, 403);
  }

  // Nothing moved
  const source = await call(`/tabs/open?placeId=${a.places["Sunbed 12"].id}`, a.captainA.token);
  assert.equal(source.body.lines.length, 1);
  assert.equal(await db.tabLog.count({ where: { staffId: a.captainA.staff.id } }), 0);

  // Move to a place that already has an open tab is refused; join to a free place is refused
  assert.equal((await call("/tabs/move", a.captainA.token, {
    fromPlaceId: a.places["Sunbed 12"].id, toPlaceId: a.places["Table 4"].id,
  })).status, 409);
  assert.equal((await call("/tabs/join", a.captainA.token, {
    fromPlaceId: a.places["Sunbed 12"].id, toPlaceId: a.places["Table 5"].id,
  })).status, 409);
  // Moving a place with no open tab is not found
  await call("/tabs/move", a.captainA.token, {
    fromPlaceId: a.places["Sunbed 12"].id, toPlaceId: a.places["Table 5"].id,
  });
  assert.equal((await call("/tabs/move", a.captainA.token, {
    fromPlaceId: a.places["Sunbed 12"].id, toPlaceId: a.places["Table 5"].id,
  })).status, 404);
});

test("two captains moving to the same place at once: one wins, one is refused", async () => {
  const shack = await makeShack();
  const { places, beer, captainA, captainB, order } = shack;
  const time = new Date("2027-01-02T14:00:00+05:30");
  await order(captainA.token, places["Sunbed 12"].id, "race-a", time, [{ menuItemId: beer.id, quantity: 1 }]);
  await order(captainB.token, places["Table 5"].id, "race-b", time, [{ menuItemId: beer.id, quantity: 2 }]);

  const body = { fromPlaceId: places["Sunbed 12"].id, toPlaceId: places["Table 4"].id };
  const bodyB = { fromPlaceId: places["Table 5"].id, toPlaceId: places["Table 4"].id };
  const [one, two] = await Promise.all([
    call("/tabs/move", captainA.token, body),
    call("/tabs/move", captainB.token, bodyB),
  ]);
  const statuses = [one.status, two.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  // Exactly one open tab at Table 4, with the winner's items
  assert.equal(await db.tab.count({ where: { openPlaceId: places["Table 4"].id } }), 1);
  const dest = await call(`/tabs/open?placeId=${places["Table 4"].id}`, captainA.token);
  assert.equal(dest.body.lines.length, 1);
  const winner = one.status === 200 ? captainA : captainB;
  const loser = one.status === 200 ? captainB : captainA;
  const winnerPlace = one.status === 200 ? places["Sunbed 12"] : places["Table 5"];
  const loserPlace = one.status === 200 ? places["Table 5"] : places["Sunbed 12"];
  const winnerQty = one.status === 200 ? 1 : 2;
  assert.equal(dest.body.lines[0].quantity, winnerQty);

  // The loser's tab is still open at its own place, unchanged
  const source = await call(`/tabs/open?placeId=${loserPlace.id}`, loser.token);
  assert.equal(source.body.lines.length, 1);
  assert.equal(source.body.lines[0].quantity, winnerQty === 1 ? 2 : 1);
  // The winner's old place is free
  const freed = await call(`/tabs/open?placeId=${winnerPlace.id}`, winner.token);
  assert.equal(freed.body.tabId, null);

  // Only the winner wrote a log row
  const logs = await db.tabLog.findMany({ where: { toPlaceId: places["Table 4"].id } });
  assert.equal(logs.length, 1);
  assert.equal(logs[0].staffId, winner.staff.id);
});
