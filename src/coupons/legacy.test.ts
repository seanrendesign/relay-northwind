import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../db/migrate.ts";
import { findLegacyCoupon } from "./legacy.ts";

test("finds a coupon from before release 41", () => {
  const db = new DatabaseSync(":memory:");
  migrate(db);
  db.exec("insert into coupons_legacy values ('WINTER20', 20, '2025-02-28')");
  assert.equal((findLegacyCoupon(db, "WINTER20") as { percent_off: number }).percent_off, 20);
});
