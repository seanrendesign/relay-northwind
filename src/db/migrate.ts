import { readdirSync, readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";

const dir = new URL("../../db/migrations/", import.meta.url);

// Every migration file, in order (db/migrations/NNNN_name.sql).
export const migrations = (): string[] => readdirSync(dir).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();

// Runs every migration, in order, on an empty database: how tests get a database shaped like production.
export function migrate(db: DatabaseSync) {
  for (const file of migrations()) db.exec(readFileSync(new URL(file, dir), "utf8"));
}
