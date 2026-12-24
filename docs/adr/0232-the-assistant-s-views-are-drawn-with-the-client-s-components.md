# 232. The assistant's views are drawn with the web client's components, and built into the one document each

Date: 2026-12-24. **Accepted**, by the maintainer, who asked for the components to be shared with the MCP views once the React
client had taken over the site ([ADR 231](0231-the-site-is-rewritten-in-react-beside-itself.md)).

## Context

The assistant's views (`mcp-apps/`, seventeen of them, [ADR 135](0135-a-listing-is-previewed-in-an-mcp-apps-view.md)) draw what
the site draws — a listing's photos and card, a booking, a passport and its stamps, a trip, an agenda, cards to swipe — in a copy of
their own: each view's inline script builds its DOM by hand with the kit of `mcp-apps/shared/view.js`. The React client now draws
the same things with components. A host loads a view as one document that loads nothing, from a `ui://` resource the server reads
when it starts; the views' browser tests (`tests/site/mcp-app.browser.mjs`) read their DOM.

## Decision

- **A view is a component of the client.** Each view is written in `web/src/views/<name>/`: its document (`shell.html`: its head,
  its styles, the skeleton it shows before it draws) and its component (`index.tsx`), drawn with the components of
  `web/src/components` where it shows what the site shows, and with the bridge, `web/src/view/bridge.tsx`: the TypeScript port of
  `view.js` (the host's protocol, its context, the tool's answer or the rule that refused it, reads, messages, the frame's height),
  which hands the view the answer and a kit. A component shared by a page and a view takes what it shows as props: what a page
  reads from the site's globals (`window.Akoste`, its words) the page passes in, since a view has none of them.
- **Built into the one document, and committed.** `yarn views:build` bundles each view (the component, the components it uses,
  the bridge, Preact) into one script and writes it into its document, as `mcp-apps/<name>.html`: the file the server serves, as
  before, with what every view shares (`shared/view.css`, the site's ink stamps) still inlined by the server. The built files are
  committed, so that the server, its image and its tests read them without a build of their own; `yarn views:check`, in CI,
  refuses a built view that is not what its sources build. A built view is never edited.
- **Text only, still.** A view's sources never write markup from a string (the build refuses `innerHTML` and Preact's
  `dangerouslySetInnerHTML` in them), and in the views' bundle Preact's one way of writing markup writes text instead.
- **The same tests hold the views.** A view renders the markup its vanilla version rendered — ids, classes, roles, texts — and the
  views' browser tests run unchanged; the specs that read a view's script accept the bundle's double quotes.

## Consequences

- One component for one thing: a change to how a passport or a listing's card is drawn is made once, for the site and the
  assistant, and the tests of both hold it.
- A view weighs Preact and its components (some 50 kB unminified, read once by the host), and a change to a view is two diffs:
  its sources and its built document.
- `mcp-apps/shared/view.js` goes with the last vanilla view; `shared/view.css` stays, the views' own styles, which are not the
  site's: a shared component's classes are styled in the view where the two differ.
