# Relay on GitHub

Relay is a review model for an engineer who works with coding agents: what reaches a person, in what form, and why.
This repository runs it on real pull requests. Coding agents (Claude Code) do the to-dos in `.relay/todo.json`, each
on its own branch, and write the pull request for it. A GitHub Action finds the calls in each one that need a person,
sends each call to the person who answers it, and holds the merge until they have.

Northwind, its checkout code and its people are made up. @seanrendesign is the engineer here, and answers for the
product manager, the payments code owner and the support lead, who aren't on GitHub. Relay's record names who
answered for whom.

## What happens on a pull request

1. The agent lists the calls it can't make itself in the description, as AGENTS.md asks.
2. Relay adds the calls it finds in the change itself, which don't depend on the agent saying so: a migration that
   drops, empties or renames a table, words customers will read, and changes to Relay's own rules.
3. Each call goes to one person. A product call goes to the product manager, code that disagrees with the spec to
   that code's owner, and anything that can't be undone to the engineer (`.relay/team.json`, `.relay/owners`,
   `.relay/rules.json`).
4. Relay posts one comment with every call. A person answers by ticking an option, or by replying `/relay 1` and
   their own words, which the agent then reads back as an option to tick. Under each option it says whether it lets
   the change merge, and whether a revert can take it back. `/relay` alone makes Relay read the pull
   request again.
5. The check named Relay asks for action until every call is answered and the code does what was picked. main
   requires it, so nothing merges before then.

## The same questions in Relay's app

Relay's app reads this repository's open pull requests and shows each one as a lane on its track. A question from
Relay's comment opens there with the same options. Reading needs no sign-in. Answering from the app needs the
engineer's own GitHub token, and arrives here as the reply `/relay 1 A`, so the record is the same either way.

## How it's built

- `.github/workflows/relay-signal.yml` runs on each pull request with no permissions, and only says that it changed.
  When it finishes, `.github/workflows/relay.yml` runs from main, as it does on comments: the workflow, Relay's code
  and its rules are never the pull request's own, so a change can't rewrite the rules it's judged by. It reads the
  pull request's code with git and runs none of it.
- `.relay/action/gate.mjs` is the gate: functions over the description, the diff and the answers, with no GitHub in
  them, so its tests run anywhere (`node --test ".relay/action/*.test.mjs"`).
- An answer covers the call as it was shown. If the call changes after someone answered, it opens again.
- Only the person a call is for, or whoever answers for them, can answer it. Answers live in Relay's comment, whose
  edits GitHub keeps.
- No model runs in the gate, and nothing here costs money: Actions are free on a public repository.
