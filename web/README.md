# web/ — Akoste's web client (ADR 231, ADR 234)

The web client, in React, and the only one: the site it was rewritten from (`site/`) is removed (ADR 234). It is published at `/`;
`/v1/`, where the site was kept for a while, and `/v2/`, where the client was first tried, send to the same page at `/`.

- **Preact** with its React API (`preact/compat`, `react` and `react-dom` are aliased to it): 4 kB, so that the same components
  draw the assistant's views too (`src/views/`, below), which are one HTML file each.
- **Zustand** for what several components share (`src/stores/`): who is signed in, the page's alert box, and a page's own store when
  its parts share state. A component's own state stays in `useState`.
- **Atomic design** (`src/components/`): `atoms` (a button, a pill, a wheel), `molecules` (an alert box, one notification),
  `organisms` (a list that reads the API, a form that sends a command), `templates` (the column of an account page), and
  `src/pages/<name>/` (one page, its words, its route).
- **`static/`**: each page's document (`<route>/index.html` and `en/<route>/index.html`: its head, Content-Security-Policy,
  header, footer and words, `window.AKOSTE_UI`), the documents no page draws (the guides, the legal notices, 404), the styles,
  fonts, pictures, the manifest, the service worker, and the scripts every page shares (`api.js`, `nav.js`, `map.js`,
  `lightbox.js`, `examples.js`, `ink-stamp.js`, `places.js`, `terms-text.js`, `understand.js`, the registry of `/connect/`).
  The tools that keep them in step write there: `yarn nav:apply`, `yarn csp:apply`, `yarn typo:apply`, `yarn brand:apply`.

## How a page is built

`node web/build.mjs` (`yarn web:build`) copies `static/` into `web/dist`, builds each page into `web/dist/app/<name>.js` (its
components shared in `app/shared/`), and for every `src/pages/<name>/page.json` writes the page's two documents (`<route>/` and
`en/<route>/`) again:

- the same head, header, footer, `window.AKOSTE_UI` (the page's words, in its language) and `api.js`;
- its `<main>` emptied and named `data-app="<name>"`, where `app/<name>.js` draws `src/pages/<name>/index.tsx` as soon as it
  runs, before the page's `load`;
- `app/<name>.js` loaded; every document says `noindex` unless `WEB_INDEXED=1`, as the publication sets it.

```json
{ "route": "notifications" }
```

A page that draws only a part of its document names it (`"mount": "ask"`, the home page's search): the rest of its `<main>` is
served as the document wrote it. A shared helper (`map.js` → `window.AkosteMap`, `terms-text.js` → `window.renderTerms`) is used
from an effect on a `ref`.

## Rules

- **The markup the browser tests read.** A page renders the ids, classes, roles, `aria-*` and `data-*` and the texts its tests
  read (`tests/site/<page>.browser.mjs`, against `web/dist`). A test changes with what the page is asked to do, never to let a
  page pass.
- **The API through api.js** (`src/lib/akoste.ts`: `S()`), commands through `useCommand()`, a signed-in page begins with
  `useSignedIn()`. The words come from `words()` (the document's dictionary); what a document writes in its HTML (a title, a lede,
  a label) is the page's `COPY`, in French and in English, word for word from `static/<route>/index.html` and
  `static/en/<route>/index.html`.
- **Text, never markup.** The DOM is built from text: no `dangerouslySetInnerHTML`, no `innerHTML`. A word of the dictionary that
  carries markup is drawn as elements.
- **No link from data** but `http(s)` (`S().followable`); no `new Date()` for a time the API decides.

## The assistant's views (ADR 232)

Each view of MCP Apps is `src/views/<name>/`: `shell.html`, its document (head, styles, the skeleton before it draws, where its
script goes: `<script data-view></script>`), and `index.tsx`, which calls `akosteView` (`src/view/bridge.tsx`, the bridge with the
host) with the component that draws the tool's answer from the kit it is handed (`src/views/my-todo/` is the example). A view has
no API client and none of the pages' globals: a component shared with a page takes what it shows as props.
`yarn views:build [<name>]` writes `mcp-apps/<name>.html`, the document the server serves, which is committed and never edited;
`yarn views:check` refuses one that is not what its sources build. The views' tests are `tests/site/mcp-app.browser.mjs`.

## Checks

```bash
yarn web:typecheck                               # the client's types (web/tsconfig.json)
yarn web:build                                   # web/dist; WEB_DIST=<dir> builds elsewhere
node --test tests/site/notifications.browser.mjs # a page's tests, against web/dist
yarn test:web                                    # the build, then every browser test
yarn test:site                                   # the build's own tests and the shared scripts', without a browser
```
