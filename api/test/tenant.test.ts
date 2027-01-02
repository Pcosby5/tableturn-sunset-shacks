import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { app } from "../src/app";
import { db } from "../src/db";
import { hashPin } from "../src/modules/auth/password";
import { can, type Action } from "../src/modules/auth/permissions";

process.env.JWT_SECRET ??= "test-only-secret";
const server = app.listen(0);
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;

after(async () => {
  server.close();
  await db.$disconnect();
});

async function makeCompany() {
  const code = randomUUID();
  const company = await db.company.create({ data: { code, name: "Test" } });
  const outlet = await db.outlet.create({ data: { companyId: company.id, name: "Shack" } });
  await db.staff.create({
    data: { companyId: company.id, outletId: outlet.id, code: "S1", role: "CAPTAIN", pinHash: hashPin("2468") },
  });
  const res = await fetch(`${url}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ company: code, code: "S1", pin: "2468" }),
  });
  const { token } = (await res.json()) as { token: string };
  return { company, outlet, token };
}

const get = (id: string, token: string) =>
  fetch(`${url}/outlets/${id}`, { headers: { authorization: `Bearer ${token}` } });

test("another company's outlet returns not found", async () => {
  const a = await makeCompany();
  const b = await makeCompany();
  assert.equal((await get(a.outlet.id, a.token)).status, 200);
  assert.equal((await get(b.outlet.id, a.token)).status, 404);
  assert.equal((await get(a.outlet.id, b.token)).status, 404);
});

test("no token and switched-off staff are refused", async () => {
  const a = await makeCompany();
  assert.equal((await get(a.outlet.id, "")).status, 401);
  await db.staff.updateMany({ where: { companyId: a.company.id }, data: { active: false } });
  assert.equal((await get(a.outlet.id, a.token)).status, 401);
});

test("staff cannot be attached to another company's outlet", async () => {
  const a = await makeCompany();
  const b = await makeCompany();
  await assert.rejects(
    db.staff.create({
      data: { companyId: a.company.id, outletId: b.outlet.id, code: "X", role: "CAPTAIN", pinHash: "x:y" },
    }),
  );
});

test("each role can only do its allowed actions", () => {
  const all: Action[] = ["outlet:read", "outlet:manage", "tab:order", "order:create", "order:status",
    "payment:take", "item:void", "day:close", "ticket:ready", "report:read"];
  const expected = {
    ADMIN: ["outlet:read", "outlet:manage", "report:read"],
    MANAGER: ["outlet:read", "item:void", "day:close", "report:read"],
    CAPTAIN: ["outlet:read", "tab:order", "order:create", "order:status"],
    CASHIER: ["outlet:read", "order:create", "order:status", "payment:take"],
    STATION: ["outlet:read", "order:status", "ticket:ready"],
    VIEWER: ["outlet:read", "report:read"],
  } as const;
  for (const [role, allowed] of Object.entries(expected)) {
    assert.deepEqual(all.filter((x) => can(role as keyof typeof expected, x)), allowed);
  }
});
