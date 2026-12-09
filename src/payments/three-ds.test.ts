import { test } from "node:test";
import assert from "node:assert/strict";
import { challenge } from "./three-ds.ts";

test("the bank authenticates a normal session", async () => {
  assert.deepEqual(await challenge({ id: "s1", amount: 1200, currency: "USD" }), { status: "authenticated" });
});

test("a failed check is passed on, not retried", async () => {
  let calls = 0;
  const bank = {
    challenge: async () => {
      calls++;
      return { status: "failed" as const };
    },
  };
  assert.deepEqual(await challenge({ id: "s2", amount: 1200, currency: "USD" }, bank), { status: "failed" });
  assert.equal(calls, 1);
});
