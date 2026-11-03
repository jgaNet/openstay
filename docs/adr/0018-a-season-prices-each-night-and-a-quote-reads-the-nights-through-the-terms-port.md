# 18. A season prices each night, and a quote reads the price of each night through the terms port

## Context

Request 15 (seasonal prices, `conventions/storms/seasonal-prices.yaml`) lets a host set a nightly price for a range of
nights, and clear a range back to the listing's nightly price. Anyone who sees the listing reads the price of each night.
A quote's nights line is the sum of each night's own price, and a quote or booking already given keeps its prices.

The storm decided where the seasons live (on the Listing, as part of its terms, with a later season replacing an earlier
one on the nights they share) and how a quote reads the prices (`ListingTerms` answers the terms for a range of nights,
each night's price among them; the quote computes its lines in Booking, as today). It did not say how the seasons are
kept, nor what the port's contract becomes.

The context map does not change: the relationship Listings → Booking is the one ADR 4 declares, carried by
`ListingTerms`, and the nights are one more answer of it. No context is added.

## Decision

- **A season is a range of nights and a price.** `Season` is validated as a whole: `NightRange` is from a day to a later
  one, 1 to 365 nights, the day after the last night not included; the price is a whole number of cents, at least 100,
  the same floor as the listing's nightly price. Each refusal is one exception (`InvalidNightRange`,
  `InvalidSeasonalNightlyPrice`). A season may name any days; a quote still refuses a night that is past.
- **The seasons are kept night by night.** `SeasonalPrices` holds one price for each night a host has priced, and no
  more. A season sets its nights, replacing whatever they had; a clear removes its nights, which then take the listing's
  nightly price. So a later season replaces an earlier one on the nights they share by construction, not by a rule
  checked after the fact. Stored as one row per priced night (`listing_seasonal_prices`), written with the listing in the
  same unit of work; a save the version check refuses writes none of them.
- **Only the host sets and clears, and not once archived.** `Listing.setSeasonalPrice` and `clearSeasonalPrices` check
  ownership and the archived state as every other host change does, and record `SeasonalPriceSet` and
  `SeasonalPricesCleared`.
- **Reading the prices follows the visibility of the listing.** `GET /v1/listings/{id}/prices` answers one price per night
  in date order. A listing the caller may not see is 404, the same as one that is not there; a range the domain refuses
  is a 400 that names the rule. The price of an unpriced night is the listing's nightly price, decided once in
  `SeasonalPrices.priceOn`.
- **The terms answer the nights of a stay.** `IListingTerms.findById(listingId, span?)` answers the listing's terms, and
  with a span also the price of each night of it (`nightlyPrices`, in date order). The span is the stay's nights, from the
  check-in up to the check-out. A search asks no span and carries no nightly prices. The adapter reads the nights through
  Listings' query port (`IListingQueries.findNightlyPrices`), which answers the same rule.
- **A quote's nights line is the sum of the nights.** `Quote.create` sums the price of each night of the stay and keeps the
  amount in its lines, as before. A stay whose terms do not price one of its nights is a programming error, and throws.
  A quote or booking given before a season keeps the lines it had, because nothing reads the seasons again after a quote is
  given.
- **The search does not change.** The highest-price filter compares the listing's nightly price (ADR 15).

## Consequences

- `ListingSnapshot`, `ListingTerms` and `QuotedListing` gained fields; the specs that build them carry the nights they need.
- The day helpers (`parseDay`, `nightsBetween`) exist in Listings beside Booking's, one copy of a calendar's arithmetic
  in each context, in each context's own words. The shared kernel does not hold them: a day is not a vocabulary every
  context agrees on, only a rule two contexts happen to share.
- One row is kept per priced night, so a listing with seasons over a long span holds that many rows, and each save
  rewrites them. That is the honest cost of the invariant held by construction; it is acceptable for the pilot, where a
  listing is priced a season at a time.
- The unpriced night's price is the listing's nightly price in two places, Listings' `SeasonalPrices` (the read) and the
  Booking adapter that maps it. The adapter only carries the answer across the port; the rule is written once, in Listings.

## When to revisit

When a listing's seasons span years, store the seasons as ranges with their replacements applied at write time, and keep
the nights only as the read model. When the search must find listings by their seasonal prices, the filter moves into the
query as ADR 15 anticipates, and the port's contract says so.


> Superseded in part by ADR 45: the seasons are Pricing's, and a quote asks Pricing for the lines of its stay through `IStayPrices`; `ListingTerms` no longer carries the nights.
