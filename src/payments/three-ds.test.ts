import { test } from "node:test";
import assert from "node:assert/strict";
import { challenge } from "./three-ds.ts";
import { BankDeclinedError, BankTimeoutError } from "./errors.ts";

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

test("a check the bank didn't answer in time is tried again, up to twice", async () => {
  let calls = 0;
  const bank = {
    challenge: async () => {
      calls++;
      if (calls <= 2) throw new BankTimeoutError();
      return { status: "authenticated" as const };
    },
  };
  assert.deepEqual(await challenge({ id: "s3", amount: 1200, currency: "USD" }, bank), { status: "authenticated" });
  assert.equal(calls, 3);
});

test("a third timeout is passed on, not retried", async () => {
  let calls = 0;
  const bank = {
    challenge: async () => {
      calls++;
      throw new BankTimeoutError();
    },
  };
  await assert.rejects(challenge({ id: "s4", amount: 1200, currency: "USD" }, bank), BankTimeoutError);
  assert.equal(calls, 3);
});

test("a check the bank declined is passed on, not retried", async () => {
  let calls = 0;
  const bank = {
    challenge: async () => {
      calls++;
      throw new BankDeclinedError("expired_card");
    },
  };
  await assert.rejects(challenge({ id: "s5", amount: 1200, currency: "USD" }, bank), BankDeclinedError);
  assert.equal(calls, 1);
});
