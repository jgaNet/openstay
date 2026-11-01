# 0016. Seasonal prices: the seasons live on the listing, and a quote reads each night's price through the terms

## Context

A host prices some ranges of nights differently from the listing's nightly price: a season in August is not a night
in November. Until now a quote multiplied the stay's nights by one nightly price, and the terms Booking read from
Listings carried that one price.

## Decision

- **The seasons are part of the listing's terms.** A season is a nightly price for a range of nights, from a day up
  to the night before another, 1 to 365 nights, at least 100 cents. The listing holds its seasons as one aggregate:
  a later season replaces an earlier one on the nights they share, and clearing a range gives those nights back to
  the nightly price. The seasons are stored as their own rows of Listings' database, replaced whole in the save of
  the listing, in the same transaction. The events are `SeasonalPriceSet` and `SeasonalPricesCleared`.
- **Booking reads a price per night through its ListingTerms port.** `visibleNightlyPrices(listingId, callerId, from,
  to)` answers the price of each night of the range, in date order, under the same visibility rule as `visibleTo`.
  Listings answers it from the same pricing rule as its own `GET /listings/{id}/prices`, so the two cannot disagree.
- **A quote's nights line is the sum of each night's own price.** The quote reads the prices once, when it is given,
  and keeps them with its lines like every other term, so a quote or a booking already made keeps its price when a
  season is set or cleared later. Search still compares the listing's nightly price, not its seasons
  (docs/adr/0013-search-filters-narrow-the-listings-at-the-port.md).

## Why

The seasons are an invariant of one listing: which price a night has must be decided in one place, with the nightly
price it falls back to, so a host's change cannot leave two answers for the same night. Booking already reads
Listings' terms through its port (docs/adr/0003-search-reads-listings-through-a-port.md), so the prices travel the same
way and no new relationship between the contexts is needed. The quote keeps what it read, as it keeps its tax and
its house rules, so a later season never rewrites an answer the traveller was given.

## Consequences

- The ListingTerms port gains one method; its adapter is the one place that translates it.
- A night is priced by the season that covers it or by the nightly price. Ranges in a listing's seasons never overlap,
  so a night has one price and the lookup is unambiguous.
- The seasons of a listing are read and written whole. That is cheap for the pilot's listings; a listing with many
  years of seasons would call for reading only the rows that overlap a save, which is not needed yet.

## When to revisit

When a listing's seasons grow large enough that loading all of them on every save is a cost, or when a second
currency or a per-guest price needs the same per-night read.
