# 226. A view is served at its earlier addresses, ChatGPT is told the site's domain, and a comparison's cover keeps its frame

Date: 2026-12-23. **Accepted**, by the maintainer, after a trip planned from ChatGPT in which the views' tools answered and no view
was drawn, and then, the connection refreshed, the views drawn with the comparison's cover out of its frame.

## Context

- A view is served at a versioned address (`ui://akoste/trip-v4.html`), renamed when its HTML changes, as the Apps SDK asks: « treat
  the resource URI as a cache key ». A host keeps the tools it listed, and the template addresses they carry, until its connection is
  refreshed. Two views were renamed in the week before the test (`stage-cards` v1 → v2, `trip` v3 → v4), and `resources/read` refused
  any address no view was served at: the tool answered, the template could not be read, and nothing was drawn. Nothing was logged.
- ChatGPT reads `openai/widgetDomain` for « open in the app » and links, and asks for it before an app with views is submitted; the
  views declared none. It no longer chooses the frame's origin, which ChatGPT derives from the server's address.
- The comparison's cover sits in its column's head (`thead th`), and its rule held only the cells' images (`td img`): a photo was
  drawn at its own size, a narrow column of a picture as high as the screen on a phone, and a table of one accommodation kept the
  width of two (520 px) and scrolled sideways.

## Decision

- **An earlier address of a view is served the view as it is now**, under the address asked; a later version than the one served,
  or a name no view has, is still refused. The read at an earlier address is logged, and a `ui://` address no view is served at is
  logged as a warning, so that a host asking for a template that is not there is seen.
- **The site's origin is told to ChatGPT as the views' domain** (`openai/widgetDomain`), when the site is served over https. It is not
  given under the standard's `ui.domain`, which the MCP Apps specification leaves to each host and a host may read as the frame's
  origin.
- **The comparison holds its covers to a 4:3 frame wherever they sit**, and a table of one accommodation fits the frame.

## Consequences

- A view renamed no longer leaves a host with a stale tool list without its frame; the HTML it draws is the current one.
- The clients table says what the owner saw in ChatGPT on a phone. The other clients are still not tested.
- The tests: the earlier address served and the later one refused (unit and over HTTP), the domain given to ChatGPT only, and, in
  the browser suite, the comparison on a phone with a portrait photo, which fails without the fix (a cover 450 px wide).
