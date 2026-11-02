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
- `src/db.ts` — the PostgreSQL schema (request 40: the state is at `DATABASE_URL`); a column a later request adds goes
  in `columns`, so that an older database is migrated. Statements are written with `?`; a `transaction` takes one
  lock that every writer takes, so writers (in one server or two) run one after the other.
- `src/payments.ts` (payout accounts, paying, refunds, declared payments, the provider's webhooks, handled once each),
  `src/payouts.ts`, `src/reports.ts` (statement, tourist tax, reconciliation…), `src/money.ts` (a booking's payment
  and refund, the ledger of money that moved), `src/jobs.ts` (the work nobody asks for: lapses, refunds, payouts),
  `src/provider.ts` (the provider's client, and the webhook's signature).
- `src/accounts.ts`, `src/listings.ts`, `src/bookings.ts`, `src/holds.ts`, `src/hosts.ts` (`/hosts/me/…`),
  `src/organisations.ts` — the routes, by what they act on. `accessTo` (listings) says who manages or reads a listing;
  `assessStay` (stays) is every rule a quote applies, shared by quotes, holds and changes of dates.
- `src/testing.ts` — an application on a database of its own (created on the PostgreSQL server at `OPENSTAY_POSTGRES`,
  `postgresql://postgres@127.0.0.1:55432` by default, and dropped after) and a client, for the specs;
  `src/fake-provider.ts` — a payment provider for the specs.

Keep the code tested: every behaviour a feature brings has a test. The requests say where data is kept.
