import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../db/migrate.ts";
import { applyCoupon } from "./apply.ts";

const db = new DatabaseSync(":memory:");
migrate(db);
db.exec("insert into coupons values ('SPRING10', 'percent', 10, '2027-06-01'), ('FIVE', 'amount', 500, null), ('OLD', 'percent', 50, '2025-01-01')");

test("takes a percentage off", () => assert.equal(applyCoupon(db, "SPRING10", 4000, "2026-12-01"), 3600));
test("takes a fixed amount off", () => assert.equal(applyCoupon(db, "FIVE", 4000, "2026-12-01"), 3500));
test("ignores an expired coupon", () => assert.equal(applyCoupon(db, "OLD", 4000, "2026-12-01"), 4000));
