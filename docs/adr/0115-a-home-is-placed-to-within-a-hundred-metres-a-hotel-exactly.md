# 115. A home is placed to within a hundred metres, a hotel exactly: the public read of a listing's point is moved from it, the same way every time, and says by how much

## Context

A listing's point (ADR 17's `LocateListing`) was answered exactly to anyone, by `GET /listings/{id}`, and since the maps (ADR 109's
establishment location and the site's maps of 30 November 2026) by each item of `GET /listings` too. The site drew an area around a home,
but the API still gave the point away: for a home rented by a private person, that is their front door, to anyone, before any stay. A
hotel is the other way round: its address is public, and a traveller looks for the door.

The owner decided on 30 November 2026: "if it is a hotel, no; if it is a private person, give it within a circle of a hundred metres".

## Decision

- **A listing's point, as anyone but its host reads it, is moved from the point the host set by at most a hundred metres**, in a direction
  and by a distance drawn from the listing's id, so that the same listing is always answered at the same moved point: asking again, or
  from another search, never narrows it down. The read answers `location: { latitude, longitude, withinMetres }`, with `withinMetres`
  100: the point the host set lies within a hundred metres of the one answered.
- **A unit of a room type is answered exactly**, `withinMetres` 0: its point is its establishment's (ADR 109), whose address is public. A
  unit detached from its type is a home again, and is answered moved.
- **The host reads their own point exactly**: on `GET /listings/mine`, and on `GET /listings/{id}` when the caller is its host or a member
  of its organisation — owner, manager or viewer, as a viewer reads what a manager reads (ADR 27) — `withinMetres` 0. Confirmed by the
  owner on 5 December 2026.
- **The rule is Listings'**, applied where its read model is projected for a caller, and Booking's search reads the same public point
  through `ListingTerms`. The search of an area still matches the point the host set: a home near an edge may be found with its circle
  partly outside the area, a hundred metres at most.
- **Nothing more exact is answered after a booking.** The traveller learns the address from their host, through the messages, once the
  stay is booked; answering the exact point to a traveller with a booking is a later decision.

## Consequences

- The site draws a circle of a hundred metres around a home's answered point, and a pin on a hotel's; the area of five hundred metres the
  site drew on its own is gone, and the site no longer moves a point itself.
- An assistant, through the MCP tools, reads the same moved point as the site: the privacy holds whatever reads the API.
- A professional's home (a trader who is not a hotel) is a home: moved like a private person's, as the owner confirmed on 5 December 2026. Should a professional ask to be shown
  exactly, it is a choice of the listing, decided then.
