import { test } from "node:test";
import assert from "node:assert/strict";
import { declineMessage } from "./decline-message.ts";

test("tells the customer when funds are short", () => {
  assert.equal(declineMessage("insufficient_funds"), "Your card doesn't have enough funds. Try another card.");
});

test("never shows a raw decline code", () => {
  for (const code of ["insufficient_funds", "expired_card", "suspected_fraud", "bank_timeout", "authentication_failed"] as const) {
    assert.doesNotMatch(declineMessage(code), /_/);
  }
});
