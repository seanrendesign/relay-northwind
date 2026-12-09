// The gate as GitHub runs it (.github/workflows/relay.yml, from the default branch): read the event, read the pull
// request's change with git, run the gate, and write its answer back: Relay's comment in the conversation, and the
// check named Relay on the latest commit, which the branch's rules require before anything merges into main.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { evaluate, fileDiffs, MARK } from "./gate.mjs";
import { makeClient } from "./github.mjs";
import { readOwners } from "./lib/route.mjs";
import { renderCheck, renderComment } from "./render.mjs";

export const BOT = "github-actions[bot]";

// Relay's rules, from the default branch the workflow checked out and never from the pull request, so a change
// can't rewrite the rules it's judged by. A change to them is itself a call for the engineer (rules.json).
export function readConfig(dir) {
  const read = (file) => JSON.parse(readFileSync(path.join(dir, ".relay", file), "utf8"));
  return { team: read("team.json"), rules: read("rules.json"), owners: readOwners(dir, path.join(".relay", "owners")) };
}

const git = (dir, args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });

// The pull request's change as data: its diff from where it branched off, and its files checked out into a folder
// of their own to be read. Nothing in them is run, installed or imported.
export function readChange({ dir, number, base, head, fetch = true }) {
  let from = base;
  if (fetch) {
    git(dir, ["fetch", "--no-tags", "--quiet", "origin", `+refs/pull/${number}/head:refs/relay/head`, `+refs/heads/${base}:refs/relay/base`]);
    from = "refs/relay/base";
  }
  const fork = git(dir, ["merge-base", from, head]).trim();
  const diff = git(dir, ["diff", "--no-color", "--no-ext-diff", "--no-renames", fork, head]);
  const tree = path.join(mkdtempSync(path.join(os.tmpdir(), "relay-")), "head");
  git(dir, ["worktree", "add", "--detach", "--quiet", tree, head]);
  return { diff, tree, close: () => git(dir, ["worktree", "remove", "--force", tree]) };
}

// What someone just did, from the webhook's payload: a reply that starts with /relay, an edit of Relay's comment
// (which is how a tick arrives), or anything else that changed the pull request.
export function eventOf(name, payload, stickyId) {
  const sender = payload.sender?.login ?? null;
  const body = payload.comment?.body ?? "";
  if (name === "issue_comment" && payload.action === "created" && /^\/relay\b/i.test(body.trim()))
    return { kind: "reply", text: body, sender, comment: payload.comment.id };
  if (name === "issue_comment" && payload.action === "edited" && stickyId && payload.comment?.id === stickyId && payload.sender?.type !== "Bot")
    return { kind: "tick", from: payload.changes?.body?.from ?? "", to: body, sender };
  return { kind: "change" };
}

// Which pull request an event is about: one of its own events, a comment on it, or the signal workflow finishing
// (workflow_run). A finished signal lists a pull request from this repository; one from a fork is found by the
// branch it came from.
export async function numberOf(client, payload) {
  if (payload.pull_request) return payload.pull_request.number;
  if (payload.issue) return payload.issue.pull_request ? payload.issue.number : null;
  const signal = payload.workflow_run;
  if (!signal) return null;
  if (signal.pull_requests?.length) return signal.pull_requests[0].number;
  const owner = signal.head_repository?.owner?.login;
  if (!owner || !signal.head_branch) return null;
  return (await client.pullsFrom(`${owner}:${signal.head_branch}`))[0]?.number ?? null;
}

const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);

// The check named Relay on the pull request's latest commit. A new run when the calls change, so each call's
// annotation is added once; otherwise the same run is updated without annotations, since GitHub keeps adding every
// update's annotations to the ones a run already has.
async function writeCheck(client, { sha, calls, verdict, output, link, now }) {
  const key = hash(calls.map((call) => [call.id, call.print]));
  const runs = (await client.checkRuns(sha)).filter((run) => run.app?.slug === "github-actions" && run.name === "Relay");
  const same = runs.find((run) => run.external_id === key);
  const body = { status: "completed", conclusion: verdict.conclusion, completed_at: now, details_url: link, external_id: key };
  if (same) await client.updateCheck(same.id, { ...body, output: { title: output.title, summary: output.summary } });
  else await client.createCheck({ name: "Relay", head_sha: sha, ...body, output });
}

export async function run({ client, dir, eventName, payload, repo, server = "https://github.com", now = new Date().toISOString(), fetch = true, log = console.log }) {
  const number = await numberOf(client, payload);
  if (!number) {
    log("Not a pull request, so nothing to do.");
    return null;
  }
  const pr = await client.pull(number);
  if (pr.state !== "open") {
    log(`#${number} is ${pr.state}, so nothing to do.`);
    return null;
  }
  const config = readConfig(dir);
  const comments = await client.comments(number);
  const sticky = comments.filter((c) => c.user?.login === BOT && c.body?.includes(MARK)).at(-1) ?? null;
  const event = eventOf(eventName, payload, sticky?.id);
  const change = readChange({ dir, number, base: pr.base.ref, head: pr.head.sha, fetch });
  try {
    const result = evaluate({ body: pr.body, diff: change.diff, tree: change.tree, config, previous: sticky?.body, event, now });
    const blob = `${server}/${repo}/blob/${pr.head.sha}`;
    const body = renderComment({ ...result, team: config.team, blob });
    let link = sticky?.html_url ?? pr.html_url;
    if (sticky && sticky.body !== body) await client.editComment(sticky.id, body);
    else if (!sticky && (result.calls.length || result.error)) link = (await client.comment(number, body)).html_url;
    if (event.kind === "reply") await client.react(event.comment, result.reaction ?? "confused");
    const changed = new Set(fileDiffs(change.diff).keys());
    const output = renderCheck({ ...result, team: config.team, blob, link, changed });
    await writeCheck(client, { sha: pr.head.sha, calls: result.calls, verdict: result.verdict, output, link, now });
    log(`#${number} at ${pr.head.sha.slice(0, 7)}: ${result.verdict.title} (${result.verdict.conclusion}).`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${output.title}\n\n${output.summary}\n`);
    return result;
  } finally {
    change.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  const payload = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
  const client = makeClient({ token: env.GITHUB_TOKEN, repo: env.GITHUB_REPOSITORY, api: env.GITHUB_API_URL });
  run({ client, dir: process.cwd(), eventName: env.GITHUB_EVENT_NAME, payload, repo: env.GITHUB_REPOSITORY, server: env.GITHUB_SERVER_URL }).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
