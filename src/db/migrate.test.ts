import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { migrate, migrations } from "./migrate.ts";

const dir = new URL("../../db/migrations/", import.meta.url);

test("every migration runs, in order, on an empty database", () => {
  const db = new DatabaseSync(":memory:");
  migrate(db);
  const tables = (db.prepare("select name from sqlite_master where type = 'table'").all() as { name: string }[]).map((r) => r.name);
  assert.ok(tables.includes("orders"));
  assert.ok(tables.includes("coupons"));
  assert.ok(!tables.includes("coupons_legacy"));
});

test("a coupon from before release 41 is still in coupons once coupons_legacy is dropped", () => {
  const db = new DatabaseSync(":memory:");
  for (const file of migrations()) {
    db.exec(readFileSync(new URL(file, dir), "utf8"));
    // Before release 41, coupons_legacy held every coupon.
    if (file === "0001_init.sql") db.exec("insert into coupons_legacy values ('WINTER20', 20, '2025-02-28')");
  }
  const coupon = db.prepare("select code, kind, value, expires_on from coupons where code = ?").get("WINTER20");
  assert.deepEqual({ ...coupon }, { code: "WINTER20", kind: "percent", value: 20, expires_on: "2025-02-28" });
});
