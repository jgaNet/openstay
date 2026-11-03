# 49. Many nights are priced at once in Pricing, each a season of one night

## Context

A host who prices a year by hand wants to send it in one request (feature 45): a list of up to 366 dates, each with its nightly price,
all or nothing. Each night given is a season of one night (ADR 19): it replaces what an earlier season said for it. The storm
(`conventions/storms/bulk-prices.yaml`) decided whose it is: Pricing's `ListingPrices`, one aggregate, one transaction. Seasons
themselves are still Listings' (ADR 19), and Pricing was split out of Listings to receive the pricing rules as they grow (ADR 45).
No new context and no new relationship: Pricing already supplies Booking (StayPrices) and Listings (ExtraGuests, LastMinute).

## Decision

- **The aggregate.** `ListingPrices` keeps `nights`: the nights priced one by one, in date order. `setNightlyPrices()` takes a
  `NightlyPrices` value, merges it (a night given replaces the price it had, the others keep theirs) and records `NightlyPricesSet`
  with the nights given. `NightlyPrices.create(nights, today)` refuses the whole list with `InvalidNightlyPrices` (none, more than 366,
  a date that is not a real YYYY-MM-DD day, a price that is not a whole number of cents of 100 or more), `NightGivenTwice` or
  `NightInThePast`. Today is a parameter of the handler with a default (DOMAIN-NON-DETERMINISM).
- **The API.** `PUT /v1/listings/{id}/prices` `{ prices: [{ date, nightlyPrice }] }` answers 202 with the operation; the schema checks
  the shapes only (API-BODY-SHAPE). Only the host or a manager of its organisation (ListingHosts); not found for anyone else.
- **Storage.** `pricing.listing_prices` gains `nights`, a JSON array, added by `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`; a row
  written before reads with none.
- **The readers.** Pricing publishes a third read port, `INightlyPrices.findNightlyPricesOf(listingId, nights)`. Booking asks it
  through `IStayPrices.nightPricesOf()`, and a quote (and a change of dates) lays those nights over the season prices Listings gave
  before it prices the stay. Listings asks it through a port of its own, `IOwnNightPrices`, so `GET /v1/listings/{id}/prices` shows
  the same price the quote charges.
- **Kept as accepted.** A quote freezes its nights (ADR 48), so a quote or a booking given before keeps its prices.

## Why not a season in Listings

A night is a season of one night in the product's words, and ADR 19's seasons could hold it. The storm decided otherwise: the price of
a night is a pricing rule, and the rules move to Pricing (ADR 45); 366 seasons written through Listings' aggregate one by one would
not be one transaction in Pricing's words.

## Consequences

- **A night priced alone wins over any season, whichever came last.** The two live in two aggregates of two contexts, with no shared
  clock of their order; a season set in Listings after a night was priced in Pricing does not replace that night's price. A host who
  wants the season back on such a night prices it again in Pricing. This is the cost of keeping seasons in Listings for now.
- **No way to clear a night yet.** A night priced alone keeps its price until it is priced again; clearing (as ADR 19 clears seasons)
  is a later feature.
- **Nights in the past stay stored.** They are never asked for by a quote; pruning them is not needed for correctness.

## When to revisit

When seasons move to Pricing: then a night and a season are one ordered list again, and the later one wins whatever its kind.
