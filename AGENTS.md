# Working in northwind-checkout

Sample repository for Relay's demo runs. Northwind, its people and its code are made up.

- Node runs the TypeScript directly (type stripping). Import local files with their .ts extension, and use only types
  that can be erased: no enum, no namespace, no parameter properties.
- `npm test` runs every src/**/*.test.ts with node:test. Put a test next to the file it tests.
- docs/spec-3.2.md is the contract for checkout. If the code needs to differ from it, the spec changes first, and only
  its owner changes it.
- What customers read lives in locales/en/checkout.json. Never put a bank's raw decline code in front of a customer.
- A database change is a new file in db/migrations, numbered after the last one. Never edit a migration that has run.
