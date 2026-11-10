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
