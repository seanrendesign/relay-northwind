import { test } from "node:test";
import assert from "node:assert/strict";
import { pay } from "./pay.ts";
import { BankDeclinedError, BankTimeoutError } from "../payments/errors.ts";

const session = { id: "s1", amount: 4200, currency: "USD" };

test("an authenticated payment goes through", async () => {
  assert.deepEqual(await pay(session), { ok: true });
});

test("a declined card shows its message", async () => {
  const bank = {
    challenge: async () => {
      throw new BankDeclinedError("insufficient_funds");
    },
  };
  assert.deepEqual(await pay(session, bank), { ok: false, message: "Your card doesn't have enough funds. Try another card." });
});

test("a bank that keeps timing out ends in the decline message after two retries", async () => {
  let calls = 0;
  const bank = {
    challenge: async () => {
      calls++;
      throw new BankTimeoutError();
    },
  };
  assert.deepEqual(await pay(session, bank), { ok: false, message: "Something went wrong with your payment. Try again in a few minutes." });
  assert.equal(calls, 3);
});
