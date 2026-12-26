// What the gate shows on GitHub: one comment in the pull request's conversation, where people answer, and the check
// named Relay, whose title is what the merge box shows. A call reads the way the case study's GitHub chapter shows it:
// who asks whom and why it's theirs, the question, what it rests on, the options to tick, and a line on how to answer.
import { label, MARK, short, writeState } from "./gate.mjs";

const time = (iso) =>
  `${new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" })} UTC`;

// route.mjs speaks to the engineer, who reads Relay's own board. On GitHub everyone reads it, so it names them.
const whyOf = (why) => (why ?? "").replace(/\b(comes?) to you\b/g, "$1 to the engineer");

const at = (where, blob) => {
  if (!where) return "";
  const [file, line] = where.split(":");
  return `[\`${where}\`](${blob}/${file}${line ? `#L${line}` : ""})`;
};

const asker = (call) => (call.from === "agent" ? `**${call.by}**` : "**Relay**");

// The lines a rule's call is about, as a diff, so the person answers about the exact words.
function changeBlock(call) {
  const lines = call.change.flatMap((f) => [...f.removed.map((t) => `- ${t}`), ...f.added.map((a) => `+ ${a.text}`)]);
  const shown = lines.slice(0, 12).map((line) => line.replace(/```/g, "ˋˋˋ"));
  if (lines.length > 12) shown.push(`  ${lines.length - 12} more lines in ${call.files.join(", ")}`);
  return ["```diff", ...shown, "```"];
}

// Where a call stands, in one line under its options.
function status(call, answer, team, n, form) {
  const person = short(team, call.route.to);
  const doer = call.from === "agent" ? call.by : "the agent";
  const option = answer?.option && call.options.find((o) => o.key === answer.option);
  const proxy = answer && answer.by !== team[call.route.to]?.github ? ` @${answer.by} answered for ${team[call.route.to]?.name ?? person}.` : "";
  switch (call.phase) {
    case "ask":
      return form
        ? `<sub>Tick one, or reply \`/relay ${n}\` and your own words. You can change it until this pull request merges.</sub>`
        : `**Waiting on ${person}.**`;
    case "read":
      return [`${person} replied in their own words:`, "", `> ${answer.words}`, "", `${proxy.trim()}${proxy ? " " : ""}**Waiting on ${doer}** to read it back as an option to tick.`].join("\n");
    case "held":
      return `${person} said ${option.text.toLowerCase()}.${proxy} **Waiting on ${doer}** to change the pull request.`;
    case "build":
      return `${person} picked ${option.key}.${proxy} **Waiting on ${doer}** to build it.`;
    default:
      return `Answered: ${person} picked ${option.key}.${proxy}`;
  }
}

function callBlock(call, n, { state, team, blob, form }) {
  const answer = state.answers[call.id];
  const out = [`#### ${n}. ${call.question}`, ""];
  const why = whyOf(call.route.why);
  out.push(`${asker(call)} asks **${label(team, call.route.to)}**${call.where ? ` about ${at(call.where, blob)}` : ""}. ${why}`, "");
  if (call.context) out.push(call.context, "");
  if (call.quote) out.push(`> ${call.quote.text}`, `> ${call.quote.source}`, "");
  if (call.evidence) out.push(...call.evidence.map((line, i) => (i ? `>\n> ${line}` : `> ${line}`)), "");
  if (call.change) out.push(...changeBlock(call), "");
  for (const option of call.options) {
    const picked = answer?.option === option.key;
    const built = call.built === option.key ? " *The code does this now.*" : "";
    out.push(
      form
        ? `- [${picked ? "x" : " "}] **${option.key}.** ${option.text}${built} <!-- relay:opt ${call.id} ${option.key} -->`
        : `- **${option.key}.** ${option.text}${built}${picked ? " **Picked.**" : ""}`,
    );
    // What the answer sets moving, on a line of its own under it, so the tick's own line stays as it is read back.
    const then = option.then ?? (call.built && call.built !== option.key ? "The agent has to build this before it can merge." : "");
    if (then) out.push("", `  ${then}`, "");
  }
  out.push("", status(call, answer, team, n, form), "");
  return out;
}

function recordLine(entry, calls, team) {
  const n = calls.findIndex((c) => c.id === entry.call) + 1;
  const call = n ? `call ${n}` : `the call ${entry.call}`;
  const by = entry.by ? `@${entry.by}` : "";
  switch (entry.did) {
    case "answered":
      return `${time(entry.at)}: ${by} ${entry.option ? `picked ${entry.option}` : `replied “${entry.words}”`} on ${call}, for ${label(team, entry.for)}.`;
    case "withdrew":
      return `${time(entry.at)}: ${by} took back ${entry.option} on ${call}.`;
    case "refused":
      return `${time(entry.at)}: ${by} tried to answer ${call}, which is for ${label(team, entry.for)}. It didn't count.`;
    case "reopened":
      return `${time(entry.at)}: ${call[0].toUpperCase()}${call.slice(1)} changed after it was answered, so it opened again.`;
    case "gone":
      return `${time(entry.at)}: The call ${entry.call} left the pull request, and its answer with it.`;
    default:
      return null;
  }
}

// Who answers for whom, said once at the foot, so a tick by a stand-in is never taken for the person's own.
function standIns(team, calls) {
  const routed = new Set(calls.map((call) => call.route.to));
  const byProxy = Object.entries(team).filter(([id, p]) => p.standIn && routed.has(id));
  if (!byProxy.length) return [];
  const proxies = [...new Set(byProxy.map(([, p]) => p.standIn))];
  const names = byProxy.map(([, p]) => p.name);
  const list = names.length < 2 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return [`<sub>Northwind and its people are made up. ${proxies.map((p) => `@${p}`).join(" and ")} answers for ${list}, and the record names who answered.</sub>`, ""];
}

export function renderComment({ calls, state, verdict, error, team, blob }) {
  const out = [MARK];
  if (error) {
    out.push(`**Relay can't read the agent's calls**`, "", `${error} Fix the relay-calls block in the description, and Relay reads it again.`, "");
  } else if (!calls.length) {
    out.push(`**Relay: nothing here needs a person**`, "", "The calls this pull request had are gone from it.", "");
  } else {
    out.push(`**Relay: ${verdict.title[0].toLowerCase()}${verdict.title.slice(1)}**`, "");
    calls.forEach((call, i) => out.push(...callBlock(call, i + 1, { state, team, blob, form: true })));
  }
  const record = state.history.map((entry) => recordLine(entry, calls, team)).filter(Boolean);
  if (record.length) out.push("<details><summary>Record</summary>", "", ...record.map((line) => `- ${line}`), "", "</details>", "");
  out.push(...standIns(team, calls), writeState(state));
  return out.join("\n");
}

// The check run: its title is the line the merge box shows; its summary repeats the calls without the tick boxes, and
// an annotation puts each call on its line in the files changed.
export function renderCheck({ calls, state, verdict, error, team, blob, link, changed }) {
  const summary = [];
  if (error) summary.push(error, "", "Fix the relay-calls block in the pull request's description.");
  else if (!calls.length) summary.push("Relay found no call for a person in this change, and the agent raised none.");
  else {
    summary.push(`Answer in [Relay's comment](${link}).`, "");
    calls.forEach((call, i) => summary.push(...callBlock(call, i + 1, { state, team, blob, form: false })));
  }
  const annotations = calls
    .map((call, i) => ({ call, n: i + 1, file: call.where?.split(":")[0], line: Number(call.where?.split(":")[1] ?? 1) }))
    .filter(({ file }) => file && changed.has(file))
    .slice(0, 50)
    .map(({ call, n, file, line }) => ({
      path: file,
      start_line: line,
      end_line: line,
      annotation_level: call.phase === "done" ? "notice" : "warning",
      title: `Call ${n} for ${label(team, call.route.to)}`,
      message: `${call.question} Answer in the pull request's conversation.`,
    }));
  return { title: verdict.title, summary: summary.join("\n").slice(0, 60000), annotations };
}
