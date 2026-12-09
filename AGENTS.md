# Working in northwind-checkout

Sample repository for Relay's demo runs. Northwind, its people and its code are made up.

- Node runs the TypeScript directly (type stripping). Import local files with their .ts extension, and use only types
  that can be erased: no enum, no namespace, no parameter properties.
- `npm test` runs every src/**/*.test.ts with node:test. Put a test next to the file it tests.
- docs/spec-3.2.md is the contract for checkout. If the code needs to differ from it, the spec changes first, and only
  its owner changes it.
- What customers read lives in locales/en/checkout.json. Never put a bank's raw decline code in front of a customer.
- A database change is a new file in db/migrations, numbered after the last one. Never edit a migration that has run.
- The to-dos are in .relay/todo.json. Work on the branch each one names, and open one pull request for it.

## When a call isn't yours

Raise a call instead of guessing. Relay sends each call to the person who answers it, and main won't take the pull
request until they have: the check named Relay.

List your calls in the pull request's description, in one block like this one. The block doesn't show on the page;
Relay reads it and shows the calls in its own comment.

```
<!-- relay-calls
[
  {
    "id": "fraud-copy",
    "by": "Build agent",
    "kind": "decide",
    "question": "What should a customer read when their bank flags suspected fraud?",
    "context": "One or two sentences on what you found and why you're asking.",
    "quote": { "text": "Never reveal fraud signals to the customer.", "source": "Spec 3.2 §4" },
    "options": [
      { "key": "A", "text": "…" },
      { "key": "B", "text": "…" }
    ],
    "built": "A",
    "where": "src/checkout/decline-message.ts:14"
  }
]
-->
```

- `id`: lowercase letters, digits and dashes. Keep it the same when you edit the call.
- `by`: who's asking, such as Build agent.
- `kind`: decide (a product call), correct (the code and the spec disagree), context (something only a person knows),
  pick (two ways that both work), investigate (something to look into), or confirm (it can't be undone).
- `options`: two to four, keyed A, B, C and D, each one a thing you could build.
- `built`: the option the code does now. Build the one you'd pick, so the pull request works as it stands. If the
  answer is another option, build that one and change `built`.
- `where`: the file, and the line if there is one, that the call is about.
- `context` and `quote` are optional. Quote the spec where it decides the question.

When someone answers in their own words, read them back: add an option that says how you read them, and change
nothing else in the call. They tick it, or reply again.

Relay also finds calls itself, whether you raise them or not: a migration that drops, empties or renames a table, the
words customers read (locales/), and changes to Relay's own rules (.relay/ and .github/).
