// Relay's own checks: evidence that isn't another model's opinion. The repository's tests, run by Node's own test
// runner, and, before a migration that drops or renames a table, a search for anything that still reads it.
import { execFile } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// Every file in the repository, as a path relative to its root, without .git and installed packages. A link is
// skipped, not followed: a change could point one at a device or at a file outside the repository.
export function walk(root, visit, dir = root) {
  for (const name of readdirSync(dir).sort()) {
    if (name === ".git" || name === "node_modules") continue;
    const full = path.join(dir, name);
    const stat = lstatSync(full);
    if (stat.isDirectory()) walk(root, visit, full);
    else if (stat.isFile()) visit(path.relative(root, full).split(path.sep).join("/"), full, stat);
  }
}

// The agents' code runs here, so it gets a bare environment: no API key and nothing else of this shell's.
const bareEnv = (dir) => ({ PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: dir, LANG: "en_US.UTF-8", NODE_NO_WARNINGS: "1" });

export function runTests(dir, { timeout = 120_000 } = {}) {
  const started = Date.now();
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ["--experimental-strip-types", "--test", "--test-reporter=tap", "src/**/*.test.ts"],
      { cwd: dir, timeout, maxBuffer: 16 * 1024 * 1024, env: bareEnv(dir) },
      (error, stdout, stderr) => {
        const tap = String(stdout);
        const count = (name) => Number(tap.match(new RegExp(`^# ${name} (\\d+)`, "m"))?.[1] ?? 0);
        const timedOut = Boolean(error?.killed) && !tap.includes("# tests");
        resolve({
          pass: count("pass"),
          fail: count("fail") + count("cancelled"),
          total: count("tests"),
          failing: [...new Set([...tap.matchAll(/^\s*not ok \d+ - (.+)$/gm)].map((m) => m[1].trim()))],
          timedOut,
          ms: Date.now() - started,
          details: failures(tap) || (error && !tap.includes("# tests") ? String(stderr).slice(-4000) : ""),
        });
      },
    );
  });
}

// The lines under each failing test in the TAP output, which hold what was expected and what came back.
function failures(tap, room = 8000) {
  const lines = tap.split("\n");
  const blocks = [];
  lines.forEach((line, i) => {
    if (!/^\s*not ok \d+ - /.test(line)) return;
    const indent = line.search(/\S/);
    const block = [line];
    for (let j = i + 1; j < lines.length && j < i + 40; j++) {
      if (/^\s*(not )?ok \d+ - /.test(lines[j]) && lines[j].search(/\S/) <= indent) break;
      block.push(lines[j]);
    }
    blocks.push(block.join("\n"));
  });
  return blocks.join("\n").slice(0, room);
}

export const testLine = (r) =>
  r.timedOut ? "The tests didn't finish within two minutes." : r.total === 0 ? "No tests ran." : `${r.pass} of ${r.total} tests pass.`;

// Tables a lane's migrations drop, empty, rename or take a column from, read from the lines the diff adds, each with
// the file and line it is on.
export function tableChanges(diff) {
  const changes = [];
  let file = null;
  let at = 0;
  for (const text of diff.split("\n")) {
    if (text.startsWith("+++ ")) {
      file = text.slice(4).replace(/^b\//, "");
      continue;
    }
    const hunk = text.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
    if (hunk) {
      at = Number(hunk[1]);
      continue;
    }
    if (text.startsWith("---") || text.startsWith("\\")) continue;
    if (text.startsWith("-")) continue;
    const line = at++;
    if (!file?.startsWith("db/migrations/") || !text.startsWith("+")) continue;
    const sql = text.slice(1).replace(/--.*$/, "");
    const add = (change) => changes.push({ ...change, file, line });
    for (const m of sql.matchAll(/\bdrop\s+table\s+(?:if\s+exists\s+)?["`]?(\w+)/gi)) add({ table: m[1], how: "drop" });
    for (const m of sql.matchAll(/\btruncate\s+(?:table\s+)?["`]?(\w+)/gi)) add({ table: m[1], how: "empty" });
    for (const m of sql.matchAll(/\bdelete\s+from\s+["`]?(\w+)["`]?\s*(?:;|$)/gi)) add({ table: m[1], how: "empty" });
    for (const m of sql.matchAll(/\balter\s+table\s+["`]?(\w+)["`]?\s+drop\s+(?:column\s+)?["`]?(\w+)/gi)) add({ table: m[1], column: m[2], how: "drop column" });
    for (const m of sql.matchAll(/\balter\s+table\s+["`]?(\w+)["`]?\s+rename\s+to\s+["`]?(\w+)/gi)) add({ table: m[1], to: m[2], how: "rename" });
  }
  return changes;
}

const CODE = /\.(ts|tsx|js|mjs|cjs|sql)$/;
const COMMENT = /^\s*(\/\/|\/\*|\*|--)/;

// Anything that still reads a table: code outside the migrations, and the queries in the sample query log.
export function readsOf(dir, table) {
  const word = new RegExp(`\\b${table}\\b`, "i");
  const code = [];
  walk(dir, (rel, full, stat) => {
    // Code that ships: not the migrations that made the table, and not tests, which don't run in production.
    if (!CODE.test(rel) || rel.startsWith("db/migrations/") || /\.test\.[a-z]+$/.test(rel) || stat.size > 2 ** 20) return;
    // A comment can name a table without reading it, so a line that is only a comment doesn't count.
    readFileSync(full, "utf8")
      .split("\n")
      .forEach((text, i) => word.test(text) && !COMMENT.test(text) && code.push(`${rel}:${i + 1}`));
  });
  const logFile = path.join(dir, "ops", "queries-30d.sample.jsonl");
  if (!existsSync(logFile)) return { code, queries: null };
  const queries = readFileSync(logFile, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const hits = queries.filter((q) => word.test(q.sql));
  return {
    code,
    queries: { looked: queries.length, from: queries[0]?.at ?? null, to: queries.at(-1)?.at ?? null, hits: hits.length, last: hits.at(-1)?.at ?? null },
  };
}
