# 48. A quote keeps the price of each night it priced, and a booking keeps the nights of the quote it was made from

## Context

Feature 44 (`conventions/storms/nightly-prices-on-the-quote.yaml`) lets a traveller see why a stay costs what it costs. A quote
shows each night of the stay, in date order, at the price the quote priced it: a season's price, or the listing's nightly price
(ADR 18), before any discount. The prices of the nights add up to the amount of the quote's nights line. A booking shows the nights
of its quote, and a change of dates (ADR 22) shows the nights of the new stay. The storm decided that nothing new is added to the
wall: the quote's read model shows what `StayPrices` already answered.

What the storm did not say is where the nights are kept. A quote and a booking are kept as they were given (ADR 28, ADR 45): a later
season or a later listing price must not change what a traveller was shown. The nights are therefore kept with the quote, as its
lines are, and not read again from the seasons when they are asked for.

## Decision

- **The port answers the nights with the lines.** `IListingPriceQueries.findStayLines` returns, with the lines of a stay, the price of
  each of its nights before any discount. The nights line is the sum of those same prices, computed once in Pricing, so the two add
  up by construction and not by a check made afterwards. `IStayPrices.linesOf` carries them across to Booking, which names them
  `{ date, price }` as the API does.
- **A quote freezes its nights.** `Quote.create` takes the nights as it takes the lines, and keeps a copy. They are stored in a
  `nightly_prices_json` column of `quotes`, written with the quote in its one insert, and read back by `fromSnapshot`. A quote is never
  changed afterwards, so the nights it shows are the nights it was given.
- **A booking keeps the nights of the conditions it stands on.** The booking takes the nights of its quote when it is made, and a change
  of dates takes the nights of the new stay, from the quote priced for it, as it takes the new lines. The nights are kept in the
  booking's row, and in each version of its conditions (`booking_conditions`), so that every version shows the nights it was under, as
  it shows its lines (ADR 28).
- **A read answers the nights, in date order.** `GET /v1/quotes/{id}` and `GET /v1/bookings/{id}` gain `nightlyPrices`, and the
  conditions versions gain the same field. The booking's list answers it too, since they share one schema.
- **A quote or booking made before this feature has no nights.** Its `nightly_prices_json` is the empty list by default, and nothing is
  guessed for it: the seasons it was priced by are not kept, so the listing's price today would be a lie for a listing that had a
  season. Such a quote answers `nightlyPrices: []` and does not add up to its nights line. This is the honest cost of keeping nights that
  were never kept, and it is recorded here so that a later decision can backfill them if the product wants that.

## Consequences

- No context or relationship is added: Booking already reads Pricing through `IStayPrices` (ADR 45), and the map does not change. The
  storm declares no new link.
- `Quote.create`, `Booking.changeDates`, the snapshots and the conditions versions take the nights as a required input, so a caller
  that forgets them does not compile. The fixtures that build quotes carry the nights they price.
- Each quote and each version of a booking's conditions stores one more JSON array. A stay of a year is 365 entries, which is
  acceptable for the pilot, where a stay is a few nights.

## When to revisit

When the product wants the quotes and bookings made before this feature to show their nights, decide how to recover them (the listing's
seasons as they were, if they were kept) before backfilling; until then the empty list is the answer. When a stay can be very long, store
the nights as a range of the season they were priced by, and keep the per-night list only in the read model.
