# 194. A pull request runs the end-to-end tests its change reaches

Date: 2026-12-21. **Accepted**, by the maintainer, who asked for the selection in clean-ddd (its ADR 49) and then for its
four steps here: « Oui, fais les 4 étapes ».

## Context

The CI runs the end-to-end suites in three shards (ADR 197): 187 files for every pull request, whatever it changes. A change
to Trips does not reach Booking's tests, and the context map says so. clean-ddd 3.3.0 carries `clean-ddd affected`
(clean-ddd ADR 49), which selects the tests a change reaches from the contexts it touches and the map. OpenStay vendored
clean-ddd 3.2.0, which did not have it.

## Decision

- **clean-ddd 3.3.0 is vendored** (`vendor/clean-ddd-3.3.0.tgz`), packed from clean-ddd's main. It replaces 3.2.0, and
  `yarn architecture affected` answers here.
- **On a pull request, the three shards split the selection.** Each runs `yarn architecture affected --base <the pull
  request's base>`, which prints why each context is selected, then runs its third of the selected files
  (`jest --shard=n/3 --runTestsByPath`). A shard the split leaves empty passes. A change that reaches no end-to-end test
  runs none.
- **On main, every shard runs its third of the whole suite**, as before. A coupling the map does not show escapes the
  selection, and main is where it is caught.
- **Anything outside the contexts selects everything**: the building blocks, the shared kernel, the composition root,
  `exposure/`, `mcp-apps/`, `site/`, the workflows, the manifest and the lockfile. The documents and `conventions/` select
  nothing.

## Consequences

- A pull request that changes one context waits for its tests: 6 files for a change to Trips' wiring, against 187. One that
  changes Booking, which most contexts are downstream of, still runs about half the suite.
- A failure the selection let through shows on main's run, after the merge, and blocks the deploy there (the job `deploy`
  follows `checks`).
- Upgrading clean-ddd is still done by hand: pack the version from clean-ddd, replace the archive in `vendor/`, and run
  `yarn install` and the checks. The 3.3.0 archive was packed from clean-ddd's main and was not published to npm. It
  carries the tooling's other changes since 3.2.0, and OpenStay's checks pass with them.
