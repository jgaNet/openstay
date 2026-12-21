# 197. The CI runs its checks side by side, and the end-to-end suites in three shards

Date: 2026-12-21. **Accepted**, by the maintainer: « Fais les 4 opti », after the optimisations proposed for the CI.

Merged as 193 beside the agenda's ADR 193, which kept the number; renumbered 197, the next free one. ADR 194 builds on it.

## Context

The CI was one job (ADR 192). Its steps ran one after the other: the conventions, the site's checks, the format, the lint,
the types, the unit tests, the site's tests in a browser, then the 187 end-to-end files. A lint error was known only once
every step before it had run, and a pull request waited for the sum of all of them.

ADR 192 also skipped the code's checks when every changed file was the product page's (`site/`), "which the code does not
read". That is not so. The server reads `site/ink-stamp.js`, and the image carries it. The indexable pages are written
from `site/listing/` and `site/en/listing/`, and an end-to-end test holds them. The unit tests read the `/connect` page's
registry and the sign-in page's styles. A change to the page could break a suite it did not run, and a push of the ink
stamp alone deployed nothing.

## Decision

- **Jobs that run at once.**
  - `changes` reads the changed files.
  - `static` runs the conventions first, then the brand, navigation, CSP and typography checks, the format, the lint and
    the types.
  - `units` runs the unit tests, with a PostgreSQL: the adapters' specs (`Postgres*.spec.ts`) create their databases on it.
  - `site` runs the site's tests in Chromium.
  - `e2e` runs the end-to-end suites in **three shards** (`jest --shard=n/3`), each with a PostgreSQL of its own. A failing
    shard does not stop the others.
- **`checks` waits for every job** and fails if any failed or was cancelled. A job skipped because the change does not
  reach it counts as passed. A branch rule requires `checks`, as before, and `deploy` follows it.
- **What a change to the page alone runs.** The static checks, the unit tests and the site's tests always run. The types
  and the end-to-end suites are skipped only when no changed file is one the server, its image or its end-to-end tests
  read: `site/ink-stamp.js`, `site/listing/index.html` and `site/en/listing/index.html` count as code. When one of them
  changes, everything runs and a push to main deploys. `deploy.yml` counts them as code too, when an older deploy decides
  whether it still stands.

## Consequences

- A pull request waits for its longest job, an end-to-end shard (about a third of the suite), rather than for every step
  in a row. A static error is known in a minute or two.
- A run uses more runner minutes. Every job installs the dependencies (cached), and the three shards each start a
  PostgreSQL and the application's fonts.
- The list of the page's files the code reads is written in two workflows. A new file of `site/` the server reads is added
  to both, or a change to it alone is not tested by the end-to-end suites nor deployed.

## When to revisit

ADR 194 makes a pull request's shards run only the end-to-end tests its change reaches (`clean-ddd affected`); main keeps
the whole suite.
