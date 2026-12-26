import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { app } from "../src/app";

test("health check responds", async () => {
  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  const res = await fetch(`http://127.0.0.1:${port}/api/v1/health`);
  assert.deepEqual(await res.json(), { status: "ok" });
  server.close();
});
