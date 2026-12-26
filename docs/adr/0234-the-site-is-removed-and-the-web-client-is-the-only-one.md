# 234. The site is removed and the web client is the only one

Date: 2026-12-26. **Accepted**, by the maintainer, who asked to remove the old version of the site and keep only the one in React.

## Context

ADR 231 rewrote the site (`site/`) in React beside itself, in four steps. The third was made: every page was taken over, the
client was published at `/` and the site kept at `/v1/`, unindexed, for comparison and for going back (`WEB_CLIENT=site`). The
fourth, the site retired, was left to a later decision. Until it was made, every change to a page was owed twice: once to the
site's script, once to its page in `web/`, and the browser tests ran on both. The UX review's fixes (#277) were written twice that
way.

The client did not stand on its own: `web/build.mjs` copied the site, then wrote each page again from the site's document. The
documents (each page's head, Content-Security-Policy, header, footer and words), the styles, fonts, pictures, the service worker
and the helpers every page shares (`api.js`, `nav.js`, `map.js`…) were the site's files.

## Decision

- **The site's files that the client uses move to `web/static/`**, with their history: the documents, the styles, fonts,
  pictures, the manifest, the service worker, the shared helpers, and the documents no page draws (the guides, the legal
  notices, 404). `web/build.mjs` copies `web/static/` and writes each page from its document, as before.
- **The site's page scripts are removed**: the 37 scripts that the pages of `web/src/pages/` had replaced, and the `<script>`
  tags that loaded them. A page's `page.json` now names only its route (and `mount`, `inline` for the home page): there is
  nothing left to replace, and `web/status.mjs`, which counted what was left, goes too.
- **The tools that kept the site in step write in `web/static/`**: the navigation (`nav/`), the Content-Security-Policy
  (`csp/`), French typography (`typo/`), the brand (`brand/`), the indexable pages (`yarn site:pages web/static`). The server
  reads the two files it read from the site there: the passport's ink stamps (`web/static/ink-stamp.js`, which the
  assistant's views include as `static/ink-stamp.js`, and the welcome email draws), and the sign-in page's tokens.
- **The publication is the client alone.** The Pages workflow builds it at `/`, indexed; `/v1/` and `/v2/` send each page to
  the same page at `/`, with its query and its fragment, and their workers unregister themselves. `WEB_CLIENT=site` no longer
  exists: going back is reverting this change.
- **The browser tests run against the client** (`web/dist` by default; `yarn test:web`). `yarn test:site` keeps the tests
  without a browser (the build's own, the home page's reading of a sentence). The switch test still plays a phone that knew
  the site: its worker is `web/static/sw.js` as it is, unbuilt, the one the site served.

## Consequences

- A change to a page is made once, in `web/src/pages/<name>/`, its words in `web/static/<route>/index.html`.
- The browser tests no longer hold two clients: they say what the client does. A test still changes only with what a page is
  asked to do (ADR 231).
- There is no going back to the site by a variable: an old version of a page is in the history.
- The comments that pointed at a script of the site say where the code came from (`the site's former bookings.js`); the ADRs
  before this one keep their links, which name the files as they were.

## When to revisit

When the documents themselves are written from templates of the client's (the head, the header and the footer once, in
`web/`), instead of one HTML file per page and language in `web/static/`.
