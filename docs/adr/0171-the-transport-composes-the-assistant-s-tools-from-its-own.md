# 171. The transport composes the assistant's tools from its own

Date: 2026-12-17. **Accepted**, by the maintainer, who asked for everything an assistant would need to help more: what is due now,
search on flexible dates, places side by side, advice on a host's prices, drafted and translated messages, and a measure of where
the assistant fails. It extends ADR 170: the guide is no longer the only tool the transport answers itself.

## Context

Some questions people ask an assistant are answered by no single operation, only by several read together:

- **"What do I have to do?"** A booking to pay, a request to answer before it expires, an arrival to prepare, unread messages, a
  draft listing. The answer is spread over bookings, a host's bookings, arrival instructions, conversations and listings. The
  assistant had to make five to ten calls, and it often missed one.
- **"A week in July."** A search takes dates. A period becomes a free stay only after the calendar of each candidate is read and the
  stay is priced, which applies its limits, its arrival days and its booking window.
- **"Which of these two?"** The facts a choice rests on are in each listing and in the price of the stay at each.
- **"How do I fill my calendar?"** A host's occupancy, the free nights soon, the gaps shorter than the minimum stay, and the
  discounts the listing has.

None of these decides a rule or keeps anything. Each is a reading of what the caller may already read, tool by tool.

## Decision

- **A composed tool is answered by the transport from the server's own tools.** Each tool it uses is called as the caller, through
  the same call as any other: the same shape check, scopes, delegation, acting session, refusal and log line. A composed tool
  decides no rule, writes nothing and keeps nothing. It refuses only the shape of its own input, and a caller missing where its
  tools need one (401, before anything runs). When the first tool it needs refuses, that refusal is its own.
- **They are listed in one file**, `src/Bootstrap/Mcp/composed.ts`, each with the tools it may use. A test holds every one of those
  to a served tool, and the composed tool's name apart from them. They are published in the catalogue beside the guide (ADR 170).
  Their `_meta` says `akoste/composed`, and there is no `akoste/operation`: they are not operations of the inventory (ADR 101).
- **Four tools:**
  - `show_my_todo`: what is due now, as traveller and as host, most urgent first, each with its tool and, when it engages the
    person, the operation to ask the approval for. Shown in a view.
  - `search_flexible_dates`: the stays of `nights` nights free in a period of at most 62 days, each priced as the listing prices
    it. Shown in the search results view.
  - `show_comparison`: two or three places side by side, with the full price of the stay or the rule that refused it. Shown in a
    view.
  - `get_pricing_advice`: advice from the host's own calendars, each with why, what to propose, and the tool and arguments that
    would act on it.
- **The date is Akoste's.** The wiring passes the one clock to the MCP server (DOMAIN-ONE-CLOCK, ADR 59). A server built without
  one, in a test, reads the building blocks' system clock.
- **Advice is a proposal.** The figures in it (a 15 % last-minute discount, 10 % and 20 % for long stays) are starting points the
  assistant presents. A price changes only through the host's own tool, once they agree.
- **A message is drafted, never sent unasked.** The instructions and the guide say to draft it in the recipient's language, show it
  and send it with `send_message` once the person agrees. No tool translates: the model does.

## Consequences

- An assistant answers "what do I have to do?", "a week in July", "which one?" and "how do I earn more?" in one call each.
- The transport now holds a few readings that are not operations. They stay readings: a composed tool that had to decide something
  or keep something would be an operation of a context, with its handler, its route and its tests.
- A composed tool costs its tools' calls. A flexible search reads at most 12 calendars and prices at most three stays each.

## Amendment: a flexible place

The maintainer then asked for a flexible place: a region, a wish, a distance from a town, several places at once. A search reads
a city or an area, and an assistant that turns "within an hour of Lyon" into four edges gets them wrong.

- **`search_places`** searches up to five places with the same criteria. A place is a city, a point with a radius (30 km by
  default, at most 300), or an area. The answer gives the listings of every place, one from each in turn, each once and named by
  its place, and says what each place found.
- **Widening is said.** With `widen` (the default), when nothing is found anywhere, each point's radius is doubled and each area
  grown by half its size on each side, twice at most. The answer says how far, and the assistant tells the person. A city is never
  widened: a point around it is what to propose.
- **`search_flexible_dates` takes the same places**, so a flexible place and flexible dates go together.
- **The instructions and the guide** tell the assistant to ask "sea, mountains, countryside or city?" when the person has no place
  in mind. It then searches the areas it knows for that wish, with the settings that say it (`get_listing_settings`), and turns a
  driving time into a radius (an hour is about 60 to 80 km).

## Amendment: a road trip

The maintainer then asked for a calendar to prepare a road trip: the traveller names the places to visit, and the assistant finds
where to sleep at each, on the right dates. This first step is a reading, like the others; keeping a trip, to come back to it, would
be a context's.

- **`plan_road_trip`** takes the first arrival and two to eight stages, each a place as `search_places` takes it and the nights
  spent there (1 to 14, 45 in all). The stages follow each other: a stage's check-out is the next one's check-in.
- **Each stage is a search of its own**, on its dates, with the same criteria; a point or an area that finds nothing is widened on
  its own, and the stage says how far. Up to `options` listings (three by default, five at most) are priced for the stay, in the
  search's order; one whose rules refuse the stay is left out.
- **The trip's cheapest total** is the sum of each stage's cheapest stay, given only when every stage has one, in one currency.
- **A trip that cannot be** is refused by name, `InvalidTrip` (400): a start before Akoste's today, fewer than two stages or more
  than eight, a stage's nights or the trip's out of bounds. A stage that is no place is `InvalidPlace`, as in `search_places`.
- **The view `road-trip`** shows the trip as a calendar, each night in its stage's colour, then each stage and its options; asking
  for a quote sends the person's request in the conversation. Each stay is quoted and booked on its own, on its own approval.
