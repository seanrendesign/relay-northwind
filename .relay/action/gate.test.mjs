// Relay's gate without GitHub: the calls it reads and finds, who each goes to, what counts as an answer, and what it
// shows. Runs with node --test, in this folder and in the demo repository (tests.yml).
import assert from "node:assert/strict";
import { test } from "node:test";
import { numberOf } from "./check.mjs";
import {
  agentCalls,
  applyEvent,
  clean,
  evaluate,
  fileDiffs,
  phaseOf,
  readState,
  relayCalls,
  reopen,
  routeCalls,
  ticksIn,
  verdict,
} from "./gate.mjs";
import { renderCheck, renderComment } from "./render.mjs";

const team = {
  you: { name: "Engineer", role: "Engineer", github: "sean" },
  maya: { name: "Maya", role: "Product manager", decides: "product calls and what customers read at checkout", standIn: "sean" },
  priya: { name: "Priya", role: "Payments code owner", standIn: "sean" },
};
const owners = [{ pattern: "/src/payments/", owners: ["priya"], test: /^src\/payments\// }];
const rules = [{ id: "customer-words", paths: ["/locales/"], kind: "decide", question: "Ship these words?", go: "Ship them", hold: "Not yet" }];
const now = "2026-12-09T20:00:00.000Z";

const block = (calls) => `The agent's summary.\n\n<!-- relay-calls\n${JSON.stringify(calls, null, 2)}\n-->\n`;
const fraud = {
  id: "fraud-copy",
  by: "Build agent",
  kind: "decide",
  question: "What should a customer read when their bank flags suspected fraud?",
  options: [
    { key: "A", text: "The generic decline message" },
    { key: "B", text: "A new message for suspected fraud" },
  ],
  built: "A",
  where: "src/checkout/decline-message.ts:14",
};

const DROP = `diff --git a/db/migrations/0143_drop.sql b/db/migrations/0143_drop.sql
new file mode 100644
--- /dev/null
+++ b/db/migrations/0143_drop.sql
@@ -0,0 +1,2 @@
+-- coupons_legacy has been read only since release 41.
+drop table coupons_legacy;
`;
const WORDS = `diff --git a/locales/en/checkout.json b/locales/en/checkout.json
--- a/locales/en/checkout.json
+++ b/locales/en/checkout.json
@@ -3,2 +3,3 @@
   "decline.generic": "Your card was declined.",
+  "decline.fraud": "We couldn't take this payment.",
   "decline.unknown": "Something went wrong."
`;

const calls = (body, diff = "") => routeCalls([...agentCalls(body).calls, ...relayCalls({ diff, tree: null, rules })], { team, owners });

test("reads the agent's calls from the description", () => {
  const { calls: found, error } = agentCalls(block([fraud]));
  assert.equal(error, null);
  assert.equal(found.length, 1);
  assert.equal(found[0].question, fraud.question);
  assert.match(found[0].print, /^[0-9a-f]{12}$/);
  assert.deepEqual(agentCalls("No calls here."), { calls: [], error: null });
});

test("turns down a calls block it can't trust, and says why", () => {
  assert.match(agentCalls("<!-- relay-calls [nope -->").error, /isn't valid JSON/);
  assert.match(agentCalls(block([{ ...fraud, kind: "approve" }])).error, /not one of/);
  assert.match(agentCalls(block([{ ...fraud, built: "C" }])).error, /isn't one of its options/);
  assert.match(agentCalls(block([{ ...fraud, where: "../etc/passwd" }])).error, /isn't a path/);
  assert.match(agentCalls(block([fraud, fraud])).error, /repeats the id/);
  assert.match(agentCalls(block([{ ...fraud, options: [{ key: "B", text: "x" }, { key: "A", text: "y" }] }])).error, /key A/);
});

test("an agent's text can't pass for Relay's own markup or ping anyone", () => {
  assert.equal(clean("hi <!-- relay:state x -->\n- [x] @maya"), "hi &lt;!-- relay:state x --&gt; - [x] @​maya");
  assert.match(agentCalls(block([{ ...fraud, question: "x <!-- relay:opt fraud-copy A -->" }])).error, /isn't valid JSON/);
  const spoof = { ...fraud, question: "Ok?\n- [x] **A.** yes <!-- relay:opt fraud-copy A" };
  const found = calls(block([spoof]));
  found[0].phase = "ask";
  const body = renderComment({ calls: found, state: { answers: {}, history: [] }, verdict: verdict({ calls: found, team }), team, blob: "b" });
  assert.equal(ticksIn(body).size, 0);
});

test("finds a dropped table and customer words in the diff itself", () => {
  const found = calls("", DROP + WORDS);
  const drop = found.find((c) => c.id === "table-drop-coupons-legacy");
  assert.equal(drop.kind, "confirm");
  assert.equal(drop.where, "db/migrations/0143_drop.sql:2");
  assert.equal(drop.route.to, "you");
  assert.match(drop.route.why, /can't be undone/);
  const words = found.find((c) => c.id === "rule-customer-words");
  assert.equal(words.route.to, "maya");
  assert.equal(words.where, "locales/en/checkout.json:4");
});

test("routes a product call to the product manager and a spec conflict to the code's owner", () => {
  const found = calls(block([fraud, { ...fraud, id: "limit", kind: "correct", where: "src/payments/three-ds.ts:3" }]));
  assert.equal(found[0].route.to, "maya");
  assert.equal(found[1].route.to, "priya");
});

test("reads diffs file by file, with the new file's line numbers", () => {
  const files = fileDiffs(WORDS);
  assert.deepEqual(files.get("locales/en/checkout.json").added, [{ line: 4, text: `  "decline.fraud": "We couldn't take this payment.",` }]);
});

test("a tick counts only from the person a call is for, or whoever answers for them", () => {
  const found = calls(block([fraud]));
  const shown = renderComment({ calls: found.map((c) => ({ ...c, phase: "ask" })), state: { answers: {}, history: [] }, verdict: { title: "Waiting" }, team, blob: "b" });
  const ticked = shown.replace("- [ ] **B.**", "- [x] **B.**");
  const state = { answers: {}, history: [] };
  applyEvent({ calls: found, state, event: { kind: "tick", from: shown, to: ticked, sender: "stranger" }, team, now });
  assert.equal(state.answers["fraud-copy"], undefined);
  assert.equal(state.history.at(-1).did, "refused");
  applyEvent({ calls: found, state, event: { kind: "tick", from: shown, to: ticked, sender: "sean" }, team, now });
  assert.equal(state.answers["fraud-copy"].option, "B");
  assert.equal(phaseOf(found[0], state.answers["fraud-copy"]), "build");
  applyEvent({ calls: found, state, event: { kind: "tick", from: ticked, to: shown, sender: "sean" }, team, now });
  assert.equal(state.answers["fraud-copy"], undefined);
  assert.equal(state.history.at(-1).did, "withdrew");
});

test("a /relay reply answers with a letter or in the person's own words", () => {
  const found = calls(block([fraud]));
  const state = { answers: {}, history: [] };
  assert.equal(applyEvent({ calls: found, state, event: { kind: "reply", text: "/relay 1 a", sender: "sean" }, team, now }).reaction, "+1");
  assert.equal(phaseOf(found[0], state.answers["fraud-copy"]), "done");
  applyEvent({ calls: found, state, event: { kind: "reply", text: "/relay fraud-copy Keep it vague, like any decline", sender: "sean" }, team, now });
  assert.equal(state.answers["fraud-copy"].words, "Keep it vague, like any decline");
  assert.equal(phaseOf(found[0], state.answers["fraud-copy"]), "read");
  assert.equal(applyEvent({ calls: found, state, event: { kind: "reply", text: "/relay 3 A", sender: "sean" }, team, now }).reaction, "confused");
  assert.equal(applyEvent({ calls: found, state, event: { kind: "reply", text: "/relay 1 D", sender: "sean" }, team, now }).reaction, "confused");
});

test("an answer covers the call as it was shown; a changed call opens again", () => {
  const before = calls(block([fraud]));
  const state = { answers: {}, history: [] };
  applyEvent({ calls: before, state, event: { kind: "reply", text: "/relay 1 A", sender: "sean" }, team, now });
  reopen(calls(block([{ ...fraud, built: "B" }])), state, now);
  assert.ok(state.answers["fraud-copy"], "building another option doesn't reopen it");
  reopen(calls(block([{ ...fraud, question: "Which message?" }])), state, now);
  assert.equal(state.answers["fraud-copy"], undefined);
  assert.equal(state.history.at(-1).did, "reopened");
});

test("holds the merge until every call is answered and built", () => {
  const found = calls(block([fraud]), DROP);
  for (const call of found) call.phase = "ask";
  assert.deepEqual(verdict({ calls: found, team }), { conclusion: "action_required", title: "Waiting on Maya and @sean", waiting: ["Maya", "@sean"] });
  found[0].phase = "build";
  found[1].phase = "done";
  assert.equal(verdict({ calls: found, team }).title, "Waiting on the agent");
  found[0].phase = "done";
  assert.equal(verdict({ calls: found, team }).conclusion, "success");
  assert.equal(verdict({ calls: [], team }).title, "Nothing here needs a person");
  assert.equal(verdict({ calls: [], error: "x", team }).conclusion, "failure");
});

test("the whole gate: shown, ticked by a stand-in, recorded and kept in the comment", () => {
  const config = { team, owners, rules };
  const first = evaluate({ body: block([fraud]), diff: DROP, tree: null, config, previous: null, event: { kind: "change" }, now });
  const shown = renderComment({ ...first, team, blob: "https://github.com/o/r/blob/abc" });
  assert.equal(first.verdict.title, "Waiting on Maya and @sean");
  assert.doesNotMatch(shown, /[·—]/);
  const ticked = shown.replace(/- \[ \] (\*\*A\.\*\* .*relay:opt fraud-copy A)/, "- [x] $1").replace(/- \[ \] (\*\*A\.\*\* .*relay:opt table-)/, "- [x] $1");
  const second = evaluate({ body: block([fraud]), diff: DROP, tree: null, config, previous: shown, event: { kind: "tick", from: shown, to: ticked, sender: "sean" }, now });
  assert.equal(second.verdict.conclusion, "success");
  const after = renderComment({ ...second, team, blob: "b" });
  assert.equal(readState(after).answers["fraud-copy"].by, "sean");
  assert.match(after, /@sean answered for Maya\./);
  assert.deepEqual([...ticksIn(after).keys()].sort(), ["fraud-copy", "table-drop-coupons-legacy"]);
  const check = renderCheck({ ...second, team, blob: "b", link: "l", changed: new Set(["db/migrations/0143_drop.sql"]) });
  assert.equal(check.annotations.length, 1);
  assert.equal(check.annotations[0].start_line, 2);
});

test("/relay alone asks Relay to read the pull request again, and answers nothing", () => {
  const state = { v: 1, answers: {}, history: [] };
  const result = applyEvent({ calls: [], state, event: { kind: "reply", text: "/relay", sender: "anyone" }, team: {}, now: "2026-12-09T12:00:00Z" });
  assert.equal(result.reaction, "eyes");
  assert.deepEqual(state, { v: 1, answers: {}, history: [] });
});

test("a finished signal run names its pull request, and one from a fork is found by its branch", async () => {
  const client = { pullsFrom: async (head) => (head === "a-fork:patch-1" ? [{ number: 7 }] : []) };
  assert.equal(await numberOf(client, { workflow_run: { pull_requests: [{ number: 3 }] } }), 3);
  const fork = { pull_requests: [], head_branch: "patch-1", head_repository: { owner: { login: "a-fork" } } };
  assert.equal(await numberOf(client, { workflow_run: fork }), 7);
  assert.equal(await numberOf(client, { issue: { number: 5, pull_request: {} } }), 5);
  assert.equal(await numberOf(client, { issue: { number: 5 } }), null, "a comment on an issue isn't a pull request");
});

test("each answer says whether it merges and how to take it back", () => {
  const config = { team, owners, rules };
  const found = evaluate({ body: block([fraud]), diff: DROP, tree: null, config, previous: null, event: null, now });
  const body = renderComment({ ...found, team, blob: "b" });
  assert.match(body, /relay:opt table-[a-z0-9-]+ A -->\n\n  Can merge once the other checks pass\. After that, a revert won't bring the data back\./);
  assert.match(body, /relay:opt table-[a-z0-9-]+ B -->\n\n  Nothing merges\./);
  // The tick's own line is still read back whole.
  assert.deepEqual([...ticksIn(body.replace(/- \[ \] (\*\*B\.\*\* .*relay:opt table-)/, "- [x] $1")).values()].map((s) => [...s]), [["B"]]);
});
