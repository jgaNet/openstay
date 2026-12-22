# 216. A view's second tool is listed to a client that renders views

Date: 2026-12-22. **Accepted**, by the maintainer: « Fais-le, si ça ne marche pas je pourrai le voir ». Amends ADR 135 (« No
capability gate ») for the listing only.

## Context

ADR 135 gives a view to a second exposure of an operation: `show_search_results` beside `search_accommodations`, `show_quote`
beside `get_quote`, and so on, so that a client that renders views shows what the person asked to see, while the model reads and
chains with the tool that has none. A client that renders no view (a terminal, an agent in text, the booking benchmark) is still
listed both, and its model rereads the second at every call: for a traveller, 16 tools and about 10 000 characters, a tenth of
what ADR 207 and ADR 213 left.

MCP Apps is an extension negotiated at initialisation: a client that renders views declares `io.modelcontextprotocol/ui` in its
capabilities, and the specification lets a server list other tools to a client that does not. ChatGPT says it implements MCP
Apps; whether it declares the extension is written nowhere we could find, so a client that does not say is served as today.

The remote transport keeps no session (ADR 105): the request that lists the tools is not the one that initialised.

## Decision

- **A tool with a view whose operation another tool reads without one is listed only to a client that renders views, or that has
  not said.** It is still answered when called. A view that is the only tool of its answer (`show_my_todo`, `show_comparison`,
  the composed searches) is listed to every client.
- **A client renders views when it declares `io.modelcontextprotocol/ui` at initialisation.** Over STDIO the server is the one that
  initialised. Over HTTP, what an agent's client declared is kept, in the process, by its OAuth client id, for the requests after
  it; a client the process has not heard from, an anonymous one included, lists every tool.
- **Every initialisation is logged**: the client's name and version, its OAuth client, and whether it renders views. The log is
  how ChatGPT's answer is read; if it renders views without declaring them, this decision is turned back.

## Consequences

- A text client is listed 16 tools fewer as a traveller (188 → 172). The instructions still name the `show_` widgets: a text client that calls
  one is answered.
- After a restart, an agent's client is served every tool until it initialises again, which a client does when it connects.
- With several instances, each learns a client at its own initialisation.
- On the booking benchmark ([arm E](../evaluations/agent-journeys/arm-e-views-2026-12-22/README.md)), a model call rereads
  40.5 k tokens instead of 44.6 k. Two of three B02 trials failed: without the views, the agent searched with
  `search_accommodations`, whose answer did not say a listing was booked on request, and quoted one for a person who wanted to book
  at once. Every search result now says how it is booked (`bookingMode`); B02 then passed 5 of 5 in both arms
  ([B02](../evaluations/agent-journeys/b02-booking-mode-2026-12-22/README.md)), at 0.75 $ a trial with the filter against 1.13 $
  without it.
