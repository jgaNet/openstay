# web/ — the site's client in React (ADR 231)

The site (`site/`) is being rewritten in React, page by page, **beside** the one it replaces: both are built and served while the
migration runs (since the switch, `/` this client and `/v1/` the site). Nothing in `site/` changes for it.

- **Preact** with its React API (`preact/compat`, `react` and `react-dom` are aliased to it): 4 kB, so that the same components
  draw the assistant's views too (`src/views/`, below), which are one HTML file each.
- **Zustand** for what several components share (`src/stores/`): who is signed in, the page's alert box, and a page's own store when
  its parts share state. A component's own state stays in `useState`.
- **Atomic design** (`src/components/`): `atoms` (a button, a pill, a wheel), `molecules` (an alert box, one notification),
  `organisms` (a list that reads the API, a form that sends a command), `templates` (the column of an account page), and
  `src/pages/<name>/` (one page, its words, its route).

## How a page is taken over

`node web/build.mjs` (`yarn web:build`) copies the site into `web/dist`, builds each page into `web/dist/app/<name>.js` (its components shared in `app/shared/`), and for every
`src/pages/<name>/page.json` writes the page's two documents (`<route>/` and `en/<route>/`) again from the site's own:

- the same head, header, footer, `window.AKOSTE_UI` (the page's words, in its language) and `api.js`;
- its `<main>` emptied and named `data-app="<name>"`, where `app/<name>.js` draws `src/pages/<name>/index.tsx` as soon as it runs, before the page's `load`, as the site's scripts did;
- the scripts `page.json` lists in `replaces` removed, `app/<name>.js` loaded instead; every document says `noindex`.

```json
{ "route": "notifications", "replaces": ["notifications.js"] }
```

A helper the site loads and the page still uses (`map.js` → `window.AkosteMap`, `lightbox.js`, `examples.js`, `ink-stamp.js`,
`places.js`, `terms-text.js` → `window.renderTerms`) stays loaded: leave it out of `replaces`, and use it from an effect on a
`ref`. What is the page's own logic is ported.

## Rules

- **The same markup.** A page renders what the site's page rendered: the same ids, classes, roles, `aria-*` and `data-*`, the
  same texts, in the same order, so that the site's browser tests hold both (`SITE_ROOT=web/dist node --test
tests/site/<page>.browser.mjs`). A test is never changed to make the React page pass; a difference is closed in the page.
- **The API through api.js** (`src/lib/akoste.ts`: `S()`), commands through `useCommand()`, a signed-in page begins with
  `useSignedIn()`. The words come from `words()` (the document's dictionary); what the site wrote in its HTML (a title, a lede, a
  label) is the page's `COPY`, in French and in English, word for word from `site/<route>/index.html` and `site/en/<route>/index.html`.
- **Text, never markup.** The DOM is built from text: no `dangerouslySetInnerHTML`, no `innerHTML`. A word of the dictionary that
  carries markup is drawn as elements.
- **No link from data** but `http(s)` (`S().followable`); no `new Date()` for a time the API decides.

## The assistant's views (ADR 232)

Each view of MCP Apps is `src/views/<name>/`: `shell.html`, its document (head, styles, the skeleton before it draws, where its
script goes: `<script data-view></script>`), and `index.tsx`, which calls `akosteView` (`src/view/bridge.tsx`, the bridge with the
host) with the component that draws the tool's answer from the kit it is handed (`src/views/my-todo/` is the example). A view has
no API client and none of the site's globals: a component shared with a page takes what it shows as props.
`yarn views:build [<name>]` writes `mcp-apps/<name>.html`, the document the server serves, which is committed and never edited;
`yarn views:check` refuses one that is not what its sources build. The views' tests are `tests/site/mcp-app.browser.mjs`.

## From the site to the client

The switch is made (ADR 231): the Pages workflow publishes the client at `/`, the site at `/v1/`, unindexed, and sends `/v2/` to
`/`; it refuses to while `yarn web:status --complete` fails. Going back is a repository variable, not a change of code:
`WEB_CLIENT=site`, then the workflow again (the site at `/`, the client at `/v2/`). Until the site is retired, a change to a page of
`site/` is made to its page here too.

## Checks

```bash
yarn web:typecheck                               # the client's types (web/tsconfig.json)
yarn web:status                                  # which pages are in React, which still run the site's scripts
yarn web:build                                   # web/dist; WEB_DIST=<dir> builds elsewhere
SITE_ROOT=web/dist node --test tests/site/notifications.browser.mjs   # a page's tests against the React client
yarn test:web                                    # every browser test against the React client
```
