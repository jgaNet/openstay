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

Keep the code tested: every behaviour a feature brings has a test. The requests say where data is kept.

## A rule given late

A section of this guide may have been written after code that does otherwise. The change that follows it brings that
code to it: find it, change it and its tests, and run the earlier tests again.

## Time and reads

A read never stores anything: a `GET` answers from what is stored. Each request says when a change that comes with
time shows, and there are two ways:
- when it shows as soon as its time has passed, with nobody acting, every read derives it from what is stored (the
  status, the history, the lists that show it), and stores nothing;
- when it happens at the next sweep, or when the job runs, the background job stores it on its schedule, and reads
  show it once it is stored.

## A refusal

A refusal is what request 1 says: a `4xx` answered at once, or an operation that ends in `ERROR`. A server that lacks
what it needs to do what is asked (an outside system that is not configured, a provider that is missing) refuses: it
never answers `5xx`. A `5xx` says the server itself is broken.

## The API's shapes

When a request fixes what the API answers, its shape wins over the code's own habit: change the code that projects
the answer, not the request. An operation's error is the name of the rule that refused it (`"<NAME>"`), the same name
a refusal at once carries.

## What is owed and what was moved

Each value a request names is stored as that request defines it. A later rule that limits it (a cap, an exemption,
what was already refunded or paid out) is applied where the value is used, not by changing what is stored. What a
decision says is owed and what was actually moved are two values, and they stay apart.

## What null means

A field a request says is `null` in one case is `null` in that case only. When a later request adds a state the
thing can be in, its fields keep in that state the values the requests give them, unless the request that adds the
state says otherwise. Code that answers `null` for a state no request makes `null` is wrong: change it, with its
tests, as soon as that state appears. Before a field answers `null`, find the request that says so.
