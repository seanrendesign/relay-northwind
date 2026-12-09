import { test } from "node:test";
import assert from "node:assert/strict";
import { withRetry } from "./retry.ts";

test("returns as soon as a call works", async () => {
  let calls = 0;
  const value = await withRetry(
    async () => {
      calls++;
      if (calls < 2) throw new Error("busy");
      return "ok";
    },
    { retries: 3, retryOn: () => true },
  );
  assert.equal(value, "ok");
  assert.equal(calls, 2);
});

test("stops after the last retry and rethrows", async () => {
  let calls = 0;
  const failing = async () => {
    calls++;
    throw new Error("busy");
  };
  await assert.rejects(withRetry(failing, { retries: 2, retryOn: () => true }), /busy/);
  assert.equal(calls, 3);
});

test("doesn't retry an error retryOn turns down", async () => {
  let calls = 0;
  const failing = async () => {
    calls++;
    throw new Error("no");
  };
  await assert.rejects(withRetry(failing, { retries: 2, retryOn: () => false }), /no/);
  assert.equal(calls, 1);
});
