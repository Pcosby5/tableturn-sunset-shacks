import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import * as XLSX from "xlsx";
import { app } from "../src/app";
import { db } from "../src/db";
import { closeQueue } from "../src/queue";
import { startMenuImportWorker, stopMenuImportWorker } from "../src/workers/menuImport";
import { hashPin } from "../src/modules/auth/password";
import { cleanMenuRow, seventyPercent } from "../src/modules/imports/menu";

process.env.JWT_SECRET ??= "test-only-secret";
const server = app.listen(0);
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;

// The worker runs inside the API process, as in production
startMenuImportWorker();

after(async () => {
  server.close();
  await stopMenuImportWorker();
  await closeQueue();
  await db.$disconnect();
});

const HEADERS = ["CODE", "SHACK", "SECTION", "ITEM", "PRICE", "MADE_AT", "HAPPY_HOUR_PRICE", "GST"];
const book = (rows: unknown[][]) => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([HEADERS, ...rows]);
  XLSX.utils.book_append_sheet(wb, ws, "MENU");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
};

async function makeAdmin() {
  const code = randomUUID();
  const company = await db.company.create({ data: { code, name: "T" } });
  const outlet = await db.outlet.create({ data: { companyId: company.id, name: "Baga" } });
  for (const role of ["ADMIN", "CAPTAIN"] as const) {
    await db.staff.create({
      data: { companyId: company.id, outletId: outlet.id, code: role, role, pinHash: hashPin("1111") },
    });
  }
  const login = async (staffCode: string) =>
    ((await (await fetch(`${url}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ company: code, code: staffCode, pin: "1111" }),
    })).json()) as { token: string }).token;
  return { company, outlet, admin: await login("ADMIN"), captain: await login("CAPTAIN") };
}

const upload = (token: string, body: Buffer) =>
  fetch(`${url}/imports/menu`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/octet-stream" },
    body,
  });

const readImport = async (token: string, id: string) =>
  (await (await fetch(`${url}/imports/${id}`, {
    headers: { authorization: `Bearer ${token}` },
  })).json()) as any;

// The request returns 202; poll GET until the worker finishes
async function waitForImport(token: string, id: string) {
  for (let i = 0; i < 100; i++) {
    const job = await readImport(token, id);
    if (job.status === "COMPLETED" || job.status === "FAILED") return job;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("import did not finish in time");
}

test("menu row cleaning follows the agreed rules", () => {
  assert.equal(seventyPercent(38000), 27000);

  const bar = cleanMenuRow(
    { CODE: "SS074", SHACK: "ANJUM", SECTION: "BAR", ITEM: "MOJITO", PRICE: "Rs 380",
      MADE_AT: "bar", HAPPY_HOUR_PRICE: "HH", GST: "5%" },
    2,
  );
  assert.equal(bar.result, "CORRECTED");
  assert.equal(bar.outletName, "Anjuna");
  assert.equal(bar.name, "Mojito");
  assert.equal(bar.pricePaise, 38000);
  assert.equal(bar.happyPricePaise, 27000);
  assert.equal(bar.taxPercent, 18);

  const food = cleanMenuRow(
    { CODE: "SS002", SHACK: "ANJUM", SECTION: "FOOD", ITEM: "Goan Fish Curry Rice",
      PRICE: "380/-", MADE_AT: "KIT", HAPPY_HOUR_PRICE: "HH", GST: "5%" },
    3,
  );
  assert.equal(food.station, "KITCHEN");
  assert.equal(food.taxPercent, 5);
  assert.equal(food.happyPricePaise, null);

  const blank = cleanMenuRow(
    { CODE: "SS116", SHACK: "ANJUM", SECTION: "BEACH", ITEM: "Sunbed (full day)",
      PRICE: "", MADE_AT: "BEA", HAPPY_HOUR_PRICE: "", GST: "5%" },
    4,
  );
  assert.equal(blank.result, "CORRECTED");
  assert.equal(blank.onSale, false);
  assert.equal(blank.taxPercent, 18);
});

test("the menu file loads as a background job, twice, with no duplicates and a report for every row", async () => {
  const { company, outlet, admin, captain } = await makeAdmin();
  const file = book([
    ["X1", "BAGA", "Bar", "kingfisher pint", "240+tax", "BAR", "HH", "GST"],
    ["X2", "ANJUM", "FOOD", "Goan Fish Curry Rice", "380/-", "KIT", "HH", ""],
    ["X3", "BAGA", "BAR", "Tender Coconut", "140", "bar", "", "5%"],
    ["X4", "BAGA", "BEACH", "Sunbed (half day)", "", "beach boy", "", ""],
    ["X4", "BAGA", "BEACH", "Sunbed (half day)", "300", "beach boy", "", ""],
    ["X6", "Baga", "BAR", "Beer Large", 200, "BAR", 140, "18%"],
  ]);

  assert.equal((await upload(captain, file)).status, 403);

  // The request only queues the job and returns 202 with its id
  const queued = await upload(admin, file);
  assert.equal(queued.status, 202);
  const { id, status } = (await queued.json()) as any;
  assert.ok(id);
  assert.equal(status, "QUEUED");
  const captainReport = await fetch(`${url}/imports/${id}`, {
    headers: { authorization: `Bearer ${captain}` },
  });
  assert.equal(captainReport.status, 403);

  const first = await waitForImport(admin, id);
  assert.equal(first.status, "COMPLETED");
  assert.ok(first.finishedAt);
  assert.equal(first.totalRows, 6);
  assert.equal(first.loaded, 1);
  assert.equal(first.corrected, 4);
  assert.equal(first.leftOut, 1);
  assert.equal(first.rows.length, 6);
  const duplicate = first.rows.find((r: any) => r.rowNumber === 6);
  assert.equal(duplicate.result, "LEFT_OUT");
  assert.match(duplicate.reason, /duplicate of row 5/);

  const anju = await db.outlet.findUnique({ where: { companyId_name: { companyId: company.id, name: "Anjuna" } } });
  assert.ok(anju);
  const items = await db.menuItem.findMany({ where: { outlet: { companyId: company.id } } });
  assert.equal(items.length, 5);
  const pint = items.find((i) => i.code === "X1")!;
  assert.equal(pint.name, "Kingfisher Pint");
  assert.equal(pint.pricePaise, 24000);
  assert.equal(pint.happyPricePaise, 17000);
  assert.equal(pint.taxPercent, 18);
  const sunbed = items.find((i) => i.code === "X4")!;
  assert.equal(sunbed.onSale, false);
  assert.equal(sunbed.outletId, outlet.id);

  // Second run: same report, nothing added
  const secondQueued = await upload(admin, file);
  assert.equal(secondQueued.status, 202);
  const second = await waitForImport(admin, ((await secondQueued.json()) as any).id);
  assert.equal(second.status, "COMPLETED");
  assert.equal(second.totalRows, 6);
  assert.equal(second.leftOut, 1);
  assert.equal(second.rows.length, 6);
  assert.equal((await db.menuItem.count({ where: { outlet: { companyId: company.id } } })), 5);

  // The report is readable, and another company cannot read it
  const other = await makeAdmin();
  const report = await fetch(`${url}/imports/${id}`, {
    headers: { authorization: `Bearer ${admin}` },
  });
  assert.equal(report.status, 200);
  const hidden = await fetch(`${url}/imports/${id}`, {
    headers: { authorization: `Bearer ${other.admin}` },
  });
  assert.equal(hidden.status, 404);
  assert.equal((await db.menuItem.count({ where: { outlet: { companyId: other.company.id } } })), 0);
});
