import { test } from "node:test";
import assert from "node:assert/strict";
import { pay } from "./pay.ts";
import { BankDeclinedError } from "../payments/errors.ts";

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
