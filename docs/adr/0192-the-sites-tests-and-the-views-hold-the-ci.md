# 192. The site's tests and the views' tests hold the CI

Date: 2026-12-21. **Accepted**, by the maintainer, who validated the production hardening plan (finding F10 of the audit of
21 December 2026) and asked for this change first: « Validé, commence par la première PR ».

## Context

The site's pages and the MCP Apps views are tested in a browser (`tests/site/*.browser.mjs`: the pages as a person sees them,
the views in a host that frames them as an assistant's client does, with its Content-Security-Policy and axe's WCAG rules).
None of these tests ran in the CI:

- `ci.yml` ran the conventions, the site's checks, the format, the lint, the types, the unit and the end-to-end suites, and never
  `yarn test:site`; nothing installed a browser.
- A change to `site/` alone ran `ci-site-only.yml`, which only printed a line so that the required job "checks" was met: such a
  change was green with no test and no check at all, the site's own (brand, navigation, CSP, typography) included.
- And the two workflows were meant never to run together, yet GitHub runs a workflow filtered on `paths` when **any** changed file
  matches, not when every one does: a pull request touching the site and anything else (#211, #212) ran both, and the empty one
  reported a green "checks" beside the real one.
- A pull request's run went on after the pull request was merged, checking a state nobody would merge any more.
- `test:site` named its files one by one, and a file added beside them and not to the list (`account-security.browser.mjs`) ran
  nowhere.

## Decision

- **One workflow, `ci.yml`, for every change**, with no path filter; `ci-site-only.yml` is removed. Its job "checks" reads the
  changed files itself (between the pull request's base and its head, or what the push to main brought): the site's checks,
  the format, the lint, the conventions and **`yarn test:site`** always run, in the Chromium the pinned Playwright drives
  (`yarn playwright install --with-deps chromium`, cached by the lockfile); the fonts, the types, the unit and the end-to-end
  suites are skipped when every changed file is the product page's (`site/`, `pages.yml`), and such a push to main deploys
  nothing. When the changed files cannot be told, everything runs.
- **A pull request has one run at a time**: a new push to its branch, or its merge or closing, cancels the run still going
  (`concurrency`, and the `closed` event, which starts a run that only does that). A run on main is never cancelled: its deploy
  must not stop mid-rollout (deploy.yml keeps its own order).
- **`test:site` runs every `tests/site/*.test.mjs` and `tests/site/*.browser.mjs`**, by pattern: a test added to the folder runs.

## Consequences

- A change to the site, or to a view, is not green until the browser tests pass; the job takes the time of the browser's
  install (cached) and of the suite, one file at a time.
- A browser test that depends on the machine (a font, a timing) now fails a pull request where it only failed a person's run:
  it is fixed in the test, never by taking the file out of the pattern.
