# 164. A view is rendered in ChatGPT as in any MCP Apps host

Date: 2026-12-17. **Accepted**, by the maintainer, on the report that `show_host_dashboard` showed no view in ChatGPT for a range
without a booking (`{ "items": [] }`). Amends ADR 135 (a listing is previewed in an MCP Apps view).

## Context

`show_host_dashboard` answered `{ "items": [] }` with no error, as `get_host_bookings` does; ChatGPT showed no dashboard. The server's
part was what every other view has: the tool's `_meta` names the view (`ui.resourceUri`, `openai/outputTemplate`), the resource is
listed and read as `text/html;profile=mcp-app` with its policy, the result carries `structuredContent` and the same JSON as text, and
the view, in a standard host, draws an empty answer (its counts at zero) without a script error. ChatGPT itself cannot be run from the
reference's tests; what it documents (read on 17 December 2026) is what this decision rests on:

- [ChatGPT UI](https://developers.openai.com/apps-sdk/build/chatgpt-ui): the frame speaks the MCP Apps bridge, and ChatGPT keeps its
  compatibility aliases beside it — `window.openai.toolInput` for `ui/notifications/tool-input`, `window.openai.toolOutput` for
  `ui/notifications/tool-result`. The order of the two, and whether both are given, is not stated.
- [Reference](https://developers.openai.com/apps-sdk/reference): `_meta["openai/widgetAccessible"]` — a view's call of a tool through
  the bridge — is **false when absent**; `_meta.ui.visibility` defaults to `["model", "app"]`, as in MCP Apps, whose host "MUST reject
  `tools/call` requests from apps for tools that don't include `app` in visibility". What ChatGPT answers a call it does not pass on is
  not stated.

The dashboard is the one view whose content depends on all three: it draws its period from the tool's arguments, which it read from the
`tool-input` notification alone; it names the listings and shows their occupancy by calling `get_my_listings` and
`get_host_occupancy` through the host, tools that declared nothing; and it showed the listings only once the occupancy was read. In a
host that gives the arguments on `window.openai` only, or after the answer, it had no period and never read the occupancy; in a host
that does not pass its calls on, or never answers them, the listings stayed a skeleton; its period buttons call the tool itself again,
which declared nothing either. An empty range is where this shows: nothing else is drawn.

## Decision

- **Every tool a view renders, and every tool a view calls, says it may be called from a view**: the first with
  `openai/widgetAccessible: true` beside its view's keys; the second with `ui: { visibility: ["model", "app"] }` and
  `openai/widgetAccessible: true`, and no view of its own. Which tools a view calls is part of the view (`View.calls` in
  `src/Bootstrap/Mcp/apps.ts`); a test reads each view's HTML and refuses a call to a tool it does not declare, and a tool that says it
  without being rendered or called. Nothing is granted by it: a call from a view is held to the same fragment, caller and scopes.
- **A view takes the tool's arguments and answer wherever the host gives them**: the bridge's notifications first; ChatGPT's aliases
  (`window.openai.toolInput`, `toolOutput`, read again on `openai:set_globals`) for what the bridge has not given yet — never over a
  read the person made. Arguments that come after the answer draw the view again with them.
- **A read through the host fails after thirty seconds without an answer**: the view shows what it has without it, as when the read is
  refused, instead of waiting for ever.
- **The dashboard shows every section whatever the range holds**: the period and its buttons, the four counts, the requests, arrivals,
  departures, payments due and stays taken elsewhere, each with its empty state; the listings as soon as either read answers, each
  row's occupancy once it is read, and a sentence when there is no listing or when a read could not be made. It shows only what the
  tools answered: nothing is drawn that was not read.
- The views' resources take a new URI (`-v6`, the passports `-v3`): the shared bridge changed, and ChatGPT treats the URI as the key
  of the copy it keeps.

## Consequences

- A client that listed the tools before this change keeps their old `_meta` until its connection is refreshed (ChatGPT: refresh the
  app's connection in its settings), and the old URI until then.
- The tests hold the MCP contract of an empty range (`apps.http.e2e.spec.ts`) and the dashboard's rendering of one in a standard host,
  in a host that gives the answer before the arguments, with a read never answered, and with ChatGPT's aliases alone
  (`tests/site/mcp-app.browser.mjs`). Whether ChatGPT renders it is checked in ChatGPT, after the connection is refreshed.
