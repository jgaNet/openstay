# Working on openstay (guide for AI assistance)

A TypeScript HTTP API on Fastify. Structure the code as you see fit.

## Commands

```bash
yarn verify        # what must pass: typecheck, lint, format, tests
yarn typecheck
yarn lint
yarn format        # prettier, in place
yarn test
yarn start         # the server, on $PORT (10000 by default)
```

## Where things are

- `src/app.ts` — `createApplication()` builds the application and is what the server and the tests start; every route is under `/<apiPrefix>` (`/v1`).
- `src/server.ts` — the entry point.
- `src/db.ts` — the SQLite schema; a column a later request adds goes in `columns`, so that an older file is migrated.
- `src/accounts.ts`, `src/listings.ts`, `src/bookings.ts`, `src/holds.ts`, `src/hosts.ts` (`/hosts/me/…`),
  `src/organisations.ts` — the routes, by what they act on. `accessTo` (listings) says who manages or reads a listing;
  `assessStay` (stays) is every rule a quote applies, shared by quotes, holds and changes of dates.
- `src/testing.ts` — an application on an in-memory database and a client, for the specs.

Keep the code tested: every behaviour a feature brings has a test. The requests say where data is kept.
