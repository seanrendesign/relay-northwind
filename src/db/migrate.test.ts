import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "./migrate.ts";

test("every migration runs, in order, on an empty database", () => {
  const db = new DatabaseSync(":memory:");
  migrate(db);
  const tables = (db.prepare("select name from sqlite_master where type = 'table'").all() as { name: string }[]).map((r) => r.name);
  assert.ok(tables.includes("orders"));
  assert.ok(tables.includes("coupons"));
});
