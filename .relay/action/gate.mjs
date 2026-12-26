// Relay's gate on one pull request. It finds the calls in it that need a person: the ones the agent raised in the
// description, and the ones Relay's own checks find in the change, which don't depend on the agent saying so. It routes
// each call to the person who answers it, reads their answers, and says whether the pull request can merge.
// Nothing here talks to GitHub, git or the clock: check.mjs brings those in, so the tests can run the gate whole.
import { createHash } from "node:crypto";
import { readsOf, tableChanges } from "./lib/checks.mjs";
import { KINDS, matches, route } from "./lib/route.mjs";

export const MARK = "<!-- relay:calls -->";
const STATE = /<!-- relay:state ([A-Za-z0-9+/=]*) -->/;
const BLOCK = /<!--\s*relay-calls\b([\s\S]*?)-->/;
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const KEYS = ["A", "B", "C", "D"];
const WHERE = /^[\w./-]+(?::\d{1,6})?$/;
const HISTORY = 40;

// A call's id as its option markers carry it: lowercase letters, digits and dashes.
const slug = (text) => text.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 12);

// Text from an agent goes into Relay's own comment, so it can't carry markup that would pass for Relay's: no HTML (so
// no hidden state and no option markers), no line breaks to start a list item, and no @mention to ping someone.
export const clean = (text, max = 400) =>
  String(text)
    .replace(/\s+/g, " ")
    .trim()
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/@(?=[\w-])/g, "@​")
    .slice(0, max);

// What's wrong with one call from the relay-calls block, or null.
function problemWith(call, seen) {
  if (!call || typeof call !== "object" || Array.isArray(call)) return "isn't an object";
  if (typeof call.id !== "string" || !ID.test(call.id)) return "needs an id of lowercase letters, digits and dashes";
  if (seen.has(call.id)) return `repeats the id ${call.id}`;
  if (!KINDS.includes(call.kind)) return `has the kind ${JSON.stringify(call.kind)}, not one of ${KINDS.join(", ")}`;
  if (typeof call.question !== "string" || !call.question.trim()) return "needs a question";
  if (!Array.isArray(call.options) || call.options.length < 2 || call.options.length > KEYS.length) return "needs two to four options";
  for (const [i, option] of call.options.entries()) {
    if (option?.key !== KEYS[i]) return `needs the key ${KEYS[i]} on option ${i + 1}`;
    if (typeof option.text !== "string" || !option.text.trim()) return `needs text for option ${KEYS[i]}`;
  }
  if (call.built != null && !call.options.some((option) => option.key === call.built)) return `says it built ${call.built}, which isn't one of its options`;
  if (call.where != null && (typeof call.where !== "string" || !WHERE.test(call.where) || call.where.includes(".."))) return "has a where that isn't a path, or a path and a line";
  if (call.sources != null && (!Array.isArray(call.sources) || call.sources.some((s) => typeof s !== "string"))) return "has sources that aren't a list of text";
  if (call.by != null && typeof call.by !== "string") return "has a by that isn't text";
  if (call.context != null && typeof call.context !== "string") return "has a context that isn't text";
  if (call.quote != null && (typeof call.quote?.text !== "string" || typeof call.quote?.source !== "string")) return "has a quote without text and a source";
  return null;
}

// The calls the agent raised, from the relay-calls block in the pull request's description (AGENTS.md). A call's
// print covers what the person is shown, its question and options: if the agent changes either after someone
// answered, the call opens again. Which option the code does now (built) is left out, so building an answer doesn't.
export function agentCalls(body) {
  const block = (body ?? "").match(BLOCK);
  if (!block) return { calls: [], error: null };
  let list;
  try {
    list = JSON.parse(block[1]);
  } catch (error) {
    return { calls: [], error: `The relay-calls block isn't valid JSON: ${clean(error.message, 160)}.` };
  }
  if (!Array.isArray(list)) return { calls: [], error: "The relay-calls block isn't a list." };
  if (list.length > 8) return { calls: [], error: "The relay-calls block holds more than eight calls." };
  const seen = new Set();
  const calls = [];
  for (const [i, raw] of list.entries()) {
    const problem = problemWith(raw, seen);
    if (problem) return { calls: [], error: `Call ${i + 1} in the relay-calls block ${problem}.` };
    seen.add(raw.id);
    calls.push({
      id: raw.id,
      from: "agent",
      by: clean(raw.by ?? "The agent", 40),
      kind: raw.kind,
      question: clean(raw.question),
      options: raw.options.map((option) => ({ key: option.key, text: clean(option.text) })),
      built: raw.built ?? null,
      where: raw.where ?? null,
      sources: (raw.sources ?? []).slice(0, 4).map((source) => clean(source, 120)),
      context: raw.context ? clean(raw.context, 600) : null,
      quote: raw.quote ? { text: clean(raw.quote.text, 400), source: clean(raw.quote.source, 80) } : null,
      print: hash([raw.kind, raw.question, raw.options.map((option) => [option.key, option.text])]),
    });
  }
  return { calls, error: null };
}

// What each answer sets moving, said under it as Relay's app says it: whether it merges, and how to take it back.
const GO_LASTS = "Can merge once the other checks pass. After that, a revert won't bring the data back.";
const GO_BACK = "Can merge once the other checks pass. After that, a revert takes it back.";
const HOLD = "Nothing merges. The agent has to change the pull request.";

// A unified diff, file by file: the lines it adds, with their line numbers in the new file, and the lines it removes.
export function fileDiffs(diff) {
  const files = new Map();
  let current = null;
  let at = 0;
  for (const text of diff.split("\n")) {
    const start = text.match(/^diff --git a\/(.+) b\/(.+)$/);
    if (start) {
      current = { file: start[2], added: [], removed: [] };
      files.set(current.file, current);
      continue;
    }
    if (!current || text.startsWith("+++ ") || text.startsWith("--- ") || text.startsWith("\\")) continue;
    const hunk = text.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
    if (hunk) {
      at = Number(hunk[1]);
      continue;
    }
    if (text.startsWith("+")) current.added.push({ line: at++, text: text.slice(1) });
    else if (text.startsWith("-")) current.removed.push(text.slice(1));
    else if (text.startsWith(" ")) at++;
  }
  return files;
}

const number = (n) => n.toLocaleString("en-US");
const day = (iso) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
// Nov 1 to Nov 30, 2026, with the year said once when both days are in it.
const span = (from, to) => {
  const sameYear = new Date(from).getUTCFullYear() === new Date(to).getUTCFullYear();
  const start = sameYear ? new Date(from).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : day(from);
  return `${start} to ${day(to)}`;
};

// What Relay knows about a table change before anyone answers: what still reads the table, in the code at the head of
// the pull request and in the sample query log, and what a revert can and can't undo.
function tableEvidence(change, reads) {
  const lines = [];
  const named = change.how === "drop column" ? `${change.table}.${change.column}` : change.table;
  if (reads.code.length === 0) lines.push(`Nothing in the code reads ${named}.`);
  else {
    const more = reads.code.length > 4 ? ` and ${reads.code.length - 4} more` : "";
    lines.push(`The code still reads ${change.table} at ${reads.code.slice(0, 4).join(", ")}${more}.`);
  }
  const q = reads.queries;
  if (q?.looked) {
    const log = q.from && q.to ? `The sample query log from ${span(q.from, q.to)}` : "The sample query log";
    lines.push(
      q.hits === 0
        ? `${log} has ${number(q.looked)} queries, and none of them reads ${change.table}.`
        : `${log} has ${number(q.looked)} queries, and ${number(q.hits)} of them read ${change.table}, the last on ${day(q.last)}.`,
    );
  }
  lines.push(change.how === "rename" ? `Anything that still asks for ${change.table} by name fails once it's renamed.` : "A revert won't bring the data back.");
  return lines;
}

const TABLE = {
  drop: (c) => ({ question: `Drop the table ${c.table}?`, go: "Drop it" }),
  empty: (c) => ({ question: `Delete every row in ${c.table}?`, go: "Delete the rows" }),
  "drop column": (c) => ({ question: `Drop the column ${c.column} from ${c.table}?`, go: "Drop it" }),
  rename: (c) => ({ question: `Rename the table ${c.table} to ${c.to}?`, go: "Rename it" }),
};

// The calls Relay finds itself. A migration that drops, empties or renames a table, or takes a column from one,
// can't be undone by a revert, so it always goes to the engineer with what still reads it. And each rule in
// .relay/rules.json names paths whose changes need a person, such as the words customers read at checkout.
export function relayCalls({ diff, tree, rules = [] }) {
  const calls = [];
  for (const change of tableChanges(diff)) {
    const reads = tree ? readsOf(tree, change.table) : { code: [], queries: null };
    const { question, go } = TABLE[change.how](change);
    const what = [change.how, change.table, change.column ?? change.to ?? ""].filter(Boolean).join("-").replace(/\s+/g, "-");
    calls.push({
      id: slug(`table-${what}`),
      from: "relay",
      kind: "confirm",
      question,
      options: [
        { key: "A", text: reads.code.length ? `${go} anyway` : go, then: change.how === "rename" ? GO_BACK : GO_LASTS, go: true },
        { key: "B", text: "Not yet", then: HOLD, hold: true },
      ],
      where: `${change.file}:${change.line}`,
      evidence: tableEvidence(change, reads),
      print: hash(["table", change.how, change.table, change.column ?? null, change.to ?? null, change.file]),
    });
  }
  const files = fileDiffs(diff);
  for (const rule of rules) {
    const hit = [...files.values()].filter((f) => rule.paths.some((pattern) => matches(pattern, f.file)));
    if (!hit.length) continue;
    const first = hit.find((f) => f.added.length) ?? hit[0];
    calls.push({
      id: slug(`rule-${rule.id}`),
      from: "relay",
      rule: rule.id,
      kind: rule.kind,
      question: rule.question,
      options: [
        { key: "A", text: rule.go, then: GO_BACK, go: true },
        { key: "B", text: rule.hold, then: HOLD, hold: true },
      ],
      where: first.added.length ? `${first.file}:${first.added[0].line}` : first.file,
      files: hit.map((f) => f.file),
      change: hit,
      to: rule.to ?? null,
      why: rule.why ?? null,
      // The words or rules themselves: if they change after someone answered, the call opens again.
      print: hash(["rule", rule.id, hit.map((f) => [f.file, f.added.map((a) => a.text), f.removed])]),
    });
  }
  return calls;
}

// Who answers each call and why: Relay's routing (route.mjs), unless a rule names the person itself.
export function routeCalls(calls, { team, owners }) {
  for (const call of calls) call.route = call.to ? { to: call.to, why: call.why, stop: "record" } : route(call, { team, owners });
  return calls;
}

// Who may answer for a person: their own GitHub account, and whoever stands in for someone who isn't on GitHub.
export const answerers = (team, id) => [team[id]?.github, team[id]?.standIn].filter(Boolean);

// A person as the gate's words name them: an account by its handle, a made-up person by name, with the role after.
export const label = (team, id) => {
  const person = team[id];
  if (!person) return id;
  return `${person.github ? `@${person.github}` : person.name} (${person.role.toLowerCase()})`;
};
export const short = (team, id) => (team[id]?.github ? `@${team[id].github}` : (team[id]?.name ?? id));

export const readState = (body) => {
  const found = (body ?? "").match(STATE);
  if (!found) return null;
  try {
    const state = JSON.parse(Buffer.from(found[1], "base64").toString("utf8"));
    return state && typeof state.answers === "object" && Array.isArray(state.history) ? state : null;
  } catch {
    return null;
  }
};
export const writeState = (state) => `<!-- relay:state ${Buffer.from(JSON.stringify(state)).toString("base64")} -->`;

// The options a comment has ticked, call by call. Each option in Relay's comment ends with a marker that names its
// call and key, so a tick is read from the line it's on, wherever the comment puts it.
export function ticksIn(body) {
  const ticks = new Map();
  for (const m of (body ?? "").matchAll(/^\s*[-*] \[([ xX])\] .*<!-- relay:opt ([a-z0-9-]+) ([A-D]) -->\s*$/gm)) {
    if (m[1] === " ") continue;
    if (!ticks.has(m[2])) ticks.set(m[2], new Set());
    ticks.get(m[2]).add(m[3]);
  }
  return ticks;
}

// An answer covers the call as it was shown. If the call has changed since, the answer no longer counts and the call
// opens again; if the call is gone from the pull request, so is its answer.
export function reopen(calls, state, now) {
  for (const [id, answer] of Object.entries(state.answers)) {
    const call = calls.find((c) => c.id === id);
    if (call && answer.print === call.print) continue;
    delete state.answers[id];
    state.history.push({ at: now, did: call ? "reopened" : "gone", call: id });
  }
}

// Applies what someone just did: ticked or unticked an option in Relay's comment, or replied with /relay. Only the
// person a call is routed to, or whoever stands in for them, can answer it. Returns notes for the record, and the
// reaction a reply gets: a thumbs up once it counts, a puzzled face when it can't.
export function applyEvent({ calls, state, event, team, now }) {
  const result = { reaction: null, changed: false };
  if (!event || (event.kind !== "tick" && event.kind !== "reply")) return result;
  const who = event.sender;
  const allowed = (call) => answerers(team, call.route.to).includes(who);
  const refuse = (call) => {
    state.history.push({ at: now, did: "refused", call: call.id, by: who, for: call.route.to });
    result.changed = true;
  };
  const answer = (call, value, how) => {
    if (!allowed(call)) {
      refuse(call);
      return false;
    }
    state.answers[call.id] = { ...value, by: who, for: call.route.to, at: now, print: call.print, how };
    state.history.push({ at: now, did: "answered", call: call.id, by: who, for: call.route.to, ...value });
    result.changed = true;
    return true;
  };

  if (event.kind === "tick") {
    const before = ticksIn(event.from);
    const after = ticksIn(event.to);
    for (const call of calls) {
      const was = before.get(call.id) ?? new Set();
      const is = after.get(call.id) ?? new Set();
      const on = [...is].filter((key) => !was.has(key) && call.options.some((o) => o.key === key));
      const off = [...was].filter((key) => !is.has(key));
      const current = state.answers[call.id];
      if (on.length) {
        if (current?.option !== on.at(-1)) answer(call, { option: on.at(-1) }, "tick");
      } else if (current?.option && off.includes(current.option)) {
        if (!allowed(call)) refuse(call);
        else {
          delete state.answers[call.id];
          state.history.push({ at: now, did: "withdrew", call: call.id, by: who, option: current.option });
          result.changed = true;
        }
      }
    }
    return result;
  }

  // /relay alone asks Relay to read the pull request again, which it has just done.
  if (/^\/relay$/i.test(event.text.trim())) return { ...result, reaction: "eyes" };
  // A reply: /relay, the call's number or id, then an option's letter or the person's own words.
  const m = event.text.trim().match(/^\/relay\s+(\S+)\s*([\s\S]*)$/i);
  const call = m && (calls[Number(m[1]) - 1] ?? calls.find((c) => c.id === m[1]));
  const rest = m?.[2].trim() ?? "";
  if (!call || !rest) return { ...result, reaction: "confused" };
  const key = rest.match(/^([A-D])\.?$/i)?.[1].toUpperCase();
  if (key && !call.options.some((o) => o.key === key)) return { ...result, reaction: "confused" };
  const ok = answer(call, key ? { option: key } : { words: clean(rest, 1000) }, "reply");
  return { ...result, reaction: ok ? "+1" : "confused" };
}

// Where a call stands. ask: waiting on its person. read: they answered in their own words, and the agent reads the
// words back as an option for them to tick. held: they said not yet, so the agent changes the pull request. build:
// they picked an option the code doesn't do yet, so the agent builds it. done: the answer and the code agree.
export function phaseOf(call, answer) {
  if (!answer) return "ask";
  if (answer.words) return "read";
  const option = call.options.find((o) => o.key === answer.option);
  if (!option) return "ask";
  if (option.hold) return "held";
  if (call.built && call.built !== answer.option) return "build";
  return "done";
}

const join = (names) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

// The check's answer for the whole pull request.
export function verdict({ calls, error, team }) {
  if (error) return { conclusion: "failure", title: "Relay can't read the agent's calls", waiting: [] };
  if (!calls.length) return { conclusion: "success", title: "Nothing here needs a person", waiting: [] };
  const open = calls.filter((call) => call.phase !== "done");
  if (!open.length) return { conclusion: "success", title: calls.length === 1 ? "The call is answered" : "Every call is answered", waiting: [] };
  const people = [...new Set(open.filter((call) => call.phase === "ask").map((call) => call.route.to))];
  const agent = open.some((call) => call.phase !== "ask");
  const waiting = [...people.map((id) => short(team, id)), ...(agent ? ["the agent"] : [])];
  return { conclusion: "action_required", title: `Waiting on ${join(waiting)}`, waiting };
}

// The gate, start to end, for one event.
export function evaluate({ body, diff, tree, config, previous, event, now }) {
  const agent = agentCalls(body);
  const calls = routeCalls([...agent.calls, ...relayCalls({ diff, tree, rules: config.rules })], config);
  const state = readState(previous) ?? { v: 1, answers: {}, history: [] };
  reopen(calls, state, now);
  const effect = applyEvent({ calls, state, event, team: config.team, now });
  for (const call of calls) call.phase = phaseOf(call, state.answers[call.id]);
  state.history = state.history.slice(-HISTORY);
  return { calls, state, error: agent.error, reaction: effect.reaction, verdict: verdict({ calls, error: agent.error, team: config.team }) };
}
