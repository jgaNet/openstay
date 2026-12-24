# 233. « Que faire aujourd'hui ? » looks where the person is

Date: 2026-12-24. **Accepted**, by the maintainer, who asked for the intent « Que faire aujourd'hui ? »: take where the person is
and propose things to do.

## Context

Things to do are found around a point (`search_activities`, ADR 193), and `what_to_do_now` (ADR 188) answers only on a trip under
way. Asked « Que faire aujourd'hui ? » with no place said, the assistant had to ask where the person was, even when Akoste knew
tonight's stage, or when the client passed a rough position beside the call: ChatGPT sends `openai/userLocation` in a tool call's
`_meta`, a city's point, which the person may have turned off.

## Decision

- **A composed tool, `show_things_to_do_today`** (ADR 171), rendered by the activity search's view as the same cards to swipe. It
  writes nothing: what the person keeps is kept by the tools the view asks, on their gesture.
- **The place, in this order:** the one the person gave (`lat`, `lng`, `place`); else tonight's stage of the trip under way
  (`get_my_trips`, then `get_trip_now`: a trip whose days hold today, never the next one); else the point the client passed beside
  the call; else the call is refused `PlaceUnknown` (422), for the assistant to ask where, find the point with `search_places` and
  call again. A place the person names always comes first: a hint is not a proof.
- **`around` says which** (`given`, `stage` with its trip, `client`), and the view says it to the person: a rough place may be
  wrong, and they can say where they are.
- **The client's hints are read at the transport.** `hintsOf` keeps `openai/userLocation` only when it gives a point on Earth, and
  passes it to the composed tools alone; no operation, no context and no stored record sees it. It is never logged.
- **Today is Akoste's today** (DOMAIN-ONE-CLOCK): the server's clock the transport passes to every composed tool.

## Consequences

- « Que faire aujourd'hui ? » answers at once on a trip, and in most conversations without one.
- The person's rough position is used for that answer and kept nowhere.
- A client that passes no position, or a person who turned it off, is asked where they are, as before.
