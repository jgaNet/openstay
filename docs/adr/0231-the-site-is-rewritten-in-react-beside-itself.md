# 231. The site is rewritten in React beside itself, and its browser tests hold both

Date: 2026-12-24. **Accepted**, by the maintainer, who asked for the web client in React with Zustand and atomic design, both versions
kept at first.

## Context

The site (`site/`) is about ninety static documents and fifty scripts, some 14,000 lines, that build their DOM by hand from the
API's answers. The assistant's views (`mcp-apps/`, eighteen of them) draw the same things again, in a copy of their own. A rewrite
in one go would leave the site half-done for as long as it lasts; the browser tests (`tests/site/*.browser.mjs`) are the only
description of what each page does, and they read its DOM.

## Decision

- **A second client, `web/`, beside the site.** Preact with its React API (`preact/compat`, 4 kB, so that the views can later share
  its components), built with Vite; Zustand for what several components share (who is signed in, the alert box, a page's own
  state); the components in atomic design (`atoms`, `molecules`, `organisms`, `templates`, `pages`). Nothing in `site/` changes
  for it.
- **A page is taken over from its own document.** `web/build.mjs` copies the site and writes again each page a `page.json` names:
  the same head, Content-Security-Policy, header, footer, words (`window.AKOSTE_UI`) and `api.js`; its `<main>` left to the
  React page; its own scripts replaced by the client's module. The API is still called through `api.js`, the one client of both.
- **The same browser tests hold both.** A page renders the markup the site's page rendered — ids, classes, roles, texts — and its
  tests run unchanged against `web/dist` (`SITE_ROOT=web/dist`, `yarn test:web`). A test is never changed to let the React page
  pass.
- **Published under `/v2/`, unindexed.** The Pages artifact holds the site at `/` and the React build at `/v2/`; every document of
  the build says `noindex`. The site is the one people are sent to until the maintainer decides the switch.

## From one to the other

The migration goes in four steps, each one undone by the step before it:

1. **Side by side** (now). `/` is the site, `/v2/` the client. Both run on the same origin, so a person signed in on one is
   signed in on the other (the token api.js keeps in the browser), and every link of a page of `/v2/` stays in `/v2/`.
   `yarn web:status` says which pages the client has taken over, and which still run the site's scripts.
2. **Every page taken over.** `yarn web:status --complete` passes; until it does, the publication refuses the switch.
3. **The switch**, by the maintainer: the repository variable `WEB_CLIENT=root`, then the Pages workflow. The client is published
   at `/`, indexed; the site at `/v1/`, unindexed, for comparison and for going back; every page of `/v2/` sends to the same page at
   `/`, with its query and its fragment, and the worker of `/v2/` unregisters itself. **Going back** is unsetting the variable and
   running the workflow again: nothing in the repository changes.
4. **The site retired**, once the client has been served at the root long enough (a later decision): the page scripts of
   `site/` are removed, the client's documents are written from templates of its own, and `/v1/` is no longer published.

**The service worker.** The site's worker (`sw.js`, scope `/`) holds the client's scope (`/v2/`), and both share the origin's
caches. The client's copy of it keeps a cache of its own (`akoste-web-<release>`), keeps the client's scripts for offline as the
site's keeps its own, and on its activation deletes only the client's earlier caches. At the switch the root's worker changes,
so browsers install the client's, which then serves offline pages that run the client.

## Consequences

- A page is ported, reviewed and published on its own; the site keeps working beside it, and can be compared page by page.
- The two copies of a page must be changed together while both are served: a change to a page of `site/` owes the same change to
  its page in `web/`, held by the same browser tests on both.
- The views of `mcp-apps/` are not yet drawn by these components: sharing them is the next step this choice makes possible.
