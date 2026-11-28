# 30. The bulk routes under `/hosts/me` act for the host alone, and a manager changes each listing through its own route

## Context

Request 24 (collaborators, ADR 27) lets an owner bring managers into an organisation, and a manager acts on the
organisation's listings as their host does: through each listing's own routes (`POST /listings/{id}/block`,
`POST /listings/{id}/seasonal-prices`), which ADR 27's `ListingCaller` lets through when the caller manages the listing's
organisation. The bulk routes of request 22 (ADR 25) are different: `POST /hosts/me/block` and
`POST /hosts/me/seasonal-prices` change several calendars or listings at once, and `/hosts/me/…` covers the listings the
caller hosts, not the listings of every organisation the caller manages.

The bulk handlers passed the same `callerOf(...)` answer as the per-listing commands, so a manager of an organisation could
block nights and set prices on every listing of the organisation through `/hosts/me/…`. A host reported it: a friend made
manager of the organisation could change the host's own listings through the bulk routes. Nothing in the tests caught it,
because the only refusal they covered was an account that is not the listing's host and is in no organisation.

## Decision

- **The bulk commands are the host's alone.** `BlockNightsInListingsCommandHandler` and `SetSeasonalPriceInListingsCommandHandler`
  pass the aggregates a caller that does not manage the organisation: `{ id: by, managesOrganisation: false }`. The aggregates'
  own rule then refuses a listing the caller does not host (`NotTheListingHost` in Booking, `NotYourListing` in Listings), and
  the request changes nothing, as ADR 25 requires. The bulk handlers no longer read Collaborators, so they no longer take it.
- **A manager changes an organisation's listings through each listing's own route.** `POST /listings/{id}/block`,
  `POST /listings/{id}/seasonal-prices` and the other per-listing commands keep reading the caller's permission when they
  run (ADR 27). A manager who wants several of the organisation's listings changed sends one request per listing; the
  bulk route is not a way round the host check.
- **No new context and no new relationship.** Booking and Listings each keep their Collaborators port for the per-listing
  commands and reads; only the bulk handlers stop using it.

## Consequences

- A manager who wants a bulk change on an organisation's listings cannot have one. The product owner decided this before
  the code (the storm `hosts-own-routes`): the bulk routes are the host's, and a manager's bulk change would be a second
  rule for the same listings.
- The aggregates' refusal is the one rule, so a change to what the host may do lives in the aggregates, not in the bulk
  handlers.

## When to revisit

When the product wants a manager to change several of an organisation's listings in one request, the bulk routes get a
caller of their own (an organisation-scoped route, `/organisations/{id}/…`), decided in a storm before the code, and the
all-or-nothing promise of ADR 25 is kept for it.
