# 26. A host blocks nights, or sets a season, in several listings in one transaction

## Context

Feature 22 (`conventions/storms/bulk-calendar.yaml`) lets a host block the same nights, or price them as a season (ADR 19), in
several of their listings with one request, all or nothing. The storm decided the one hot spot: one transaction over several
aggregates, not a saga, which would show a half-blocked state.

No new context and no new relationship: Booking holds the calendars and reads the listing's host through `ListingTerms`; Listings
holds the listings.

## Decision

- **Commands `BlockNightsInListings` (Booking) and `SetSeasonalPriceInListings` (Listings)** answer 202 on
  `POST /v1/hosts/me/block` with `{ listingIds, from, to }` and `POST /v1/hosts/me/seasonal-prices` with
  `{ listingIds, from, to, nightlyPrice }`. The transport refuses the shape only (API-BODY-SHAPE).
- **The rule of one aggregate per transaction is broken on purpose.** The handler loads and asks every calendar (every listing,
  for seasons) first, in id order, repeated ids counting once, and only when all agree saves them all in the handler's unit of work.
  The first refusal (a listing not found or not the caller's, a night taken, a bad range or price) is the operation's refusal and
  rolls back what was saved: nothing changes.
- **Concurrency.** Each save keeps its version check (CONC-OPTIMISTIC). A booking made at the same moment on one of the nights
  conflicts with the save, the base handler re-reads and re-decides, and the block is then refused for the taken night, or the
  booking is: one of the two, never both.
- **No listing named** is `NoListingNamed`, the domain's refusal.
- **Events.** Each changed aggregate records its own `NightsBlocked` or `SeasonalPriceSet`, published after the commit.

## Consequences

A transaction touching many aggregates grows with the host's listings and can conflict more often; the request is for a host's own
listings, so the number is small. A saga was refused: it would let a reader see some listings changed and others not.
