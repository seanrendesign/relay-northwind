// Who answers a call, and why the lane stops for it. This is Relay's own code, not a model's choice.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

// The kinds of call an agent can hand to a person, as on the Relay board (prototypes/relay-v6/src/types.ts, Kind).
export const KINDS = ["decide", "correct", "context", "pick", "investigate", "confirm"];

// Who decides each kind: Relay 6's defaults (scenario.ts, DEFAULT_RIGHTS). A product call goes to the product manager
// and a call where the code and the spec disagree to whoever owns that code; the rest come to the engineer. What
// can't be undone always comes to the engineer, and no rule can change that (engine.ts, stopsFor).
export const RIGHTS = { decide: "owner", correct: "owner", context: "me", investigate: "me", pick: "me", confirm: "me" };

// A lane goes on without a person only once agents have matched people on that kind of call often enough
// (engine.ts, trusted). In this first slice every call still stops the lane; the record is kept so it can be measured.
export const TRUST_MIN = 3;
export const TRUST_RATE = 0.9;

const YOURS = {
  decide: "No one on the team decides product calls, so it comes to you.",
  correct: "No one owns this code in CODEOWNERS, so it comes to you.",
  context: "Questions of context come to you.",
  pick: "Picks between workable options come to you.",
  investigate: "Something to look into comes to you.",
};

export const readTeam = (repo) => JSON.parse(readFileSync(path.join(repo, ".relay", "team.json"), "utf8"));

// CODEOWNERS, as GitHub reads it: the last pattern that matches a path wins. `file` is relative to the repository; a
// team whose people aren't on GitHub keeps the same lines, with names from team.json, in a file of its own.
export function readOwners(repo, file = path.join(".github", "CODEOWNERS")) {
  file = path.join(repo, file);
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const [pattern, ...owners] = line.split(/\s+/);
      return { pattern, owners, test: patternToRegExp(pattern) };
    });
}

function patternToRegExp(pattern) {
  const anchored = pattern.startsWith("/");
  const body = (anchored ? pattern.slice(1) : pattern)
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "\u0000")
    .replace(/\*/g, "[^/]*")
    .replace(/\u0000/g, ".*");
  return new RegExp(`${anchored ? "^" : "(^|/)"}${body}${pattern.endsWith("/") ? "" : "(/|$)"}`);
}

// Whether a CODEOWNERS pattern, such as /locales/ or *.sql, covers a path.
export const matches = (pattern, file) => patternToRegExp(pattern).test(file);

export function ownerOf(rules, file) {
  let found = null;
  for (const rule of rules) if (rule.test.test(file)) found = rule;
  return found && { pattern: found.pattern, handle: found.owners[0] };
}

// The code file a call is about: where it says, or the first source that is a file outside the docs.
const fileOf = (call) =>
  [call.where, ...(call.sources ?? [])]
    .map((s) => (s ?? "").split(":")[0].trim())
    .find((s) => /\.[a-z]+$/i.test(s) && !s.startsWith("docs/")) ?? null;

export const nameOf = (team, id) => (team[id] ? `${team[id].name} (${team[id].role.toLowerCase()})` : id);

// Routes a call: who answers it, why, and why the lane stops for it ("irreversible" or "record").
export function route(call, { team, owners }) {
  if (call.kind === "confirm") return { to: "you", why: "It can't be undone, so it always comes to you.", stop: "irreversible" };
  if (RIGHTS[call.kind] === "owner" && call.kind === "decide") {
    const pm = Object.keys(team).find((id) => team[id].decides);
    if (pm) return { to: pm, why: `${team[pm].name} decides ${team[pm].decides}.`, stop: "record" };
  }
  if (RIGHTS[call.kind] === "owner" && call.kind === "correct") {
    const file = fileOf(call);
    const owner = file && ownerOf(owners, file);
    const id = owner && Object.keys(team).find((key) => team[key].handle === owner.handle || key === owner.handle);
    if (id) return { to: id, why: `${team[id].name} owns ${owner.pattern} in CODEOWNERS.`, stop: "record" };
  }
  return { to: "you", why: YOURS[call.kind], stop: "record" };
}

// The agents' record on each kind of call: how often the option they would have taken was the one a person chose.
// Only a person's pick counts: not a scripted answer, and not an answer in someone's own words, which no rule repeats.
export const readLedger = (file) =>
  existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : Object.fromEntries(KINDS.map((kind) => [kind, { matched: 0, total: 0 }]));

export function recordAnswer(ledger, file, kind, matched) {
  ledger[kind] ??= { matched: 0, total: 0 };
  ledger[kind].total += 1;
  if (matched) ledger[kind].matched += 1;
  writeFileSync(file, `${JSON.stringify(ledger, null, 2)}\n`);
}

export const trusted = (ledger, kind) =>
  kind !== "confirm" && ledger[kind]?.total >= TRUST_MIN && ledger[kind].matched / ledger[kind].total >= TRUST_RATE;
