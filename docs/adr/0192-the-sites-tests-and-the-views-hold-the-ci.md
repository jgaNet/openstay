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
- `test:site` named its files one by one, and a file added beside them and not to the list (`account-security.browser.mjs`) ran
  nowhere.

## Decision

- **`ci.yml` runs `yarn test:site`** after the unit tests, in the Chromium the pinned Playwright drives
  (`yarn playwright install --with-deps chromium`, cached by the lockfile).
- **`ci-site-only.yml` checks the page**: the site's checks (brand, navigation, CSP, French typography) and `yarn test:site`,
  without the code's suites, which do not read the page. It keeps the workflow's name and the job's id, so the required check is
  met by one or the other and by neither without the site's tests.
- **`test:site` runs every `tests/site/*.test.mjs` and `tests/site/*.browser.mjs`**, by pattern: a test added to the folder runs.

## Consequences

- A change to the site, or to a view, is not green until the browser tests pass; the job takes the time of the browser's
  install (cached) and of the suite, one file at a time.
- A browser test that depends on the machine (a font, a timing) now fails a pull request where it only failed a person's run:
  it is fixed in the test, never by taking the file out of the pattern.
