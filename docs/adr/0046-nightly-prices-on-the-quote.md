# 46. Nightly prices on the quote and the booking

## Context

Travellers want to see why a stay costs what it costs. A quote shows one `Nights` line, the sum of its nights, and a booking
shows the lines of its quote. The price of each night was already decided: `priceStay` (docs/adr/0016-seasonal-prices-on-the-listing.md)
charges each night of the stay its own price, the listing's or the season's that covers it, before any discount. But the quote
threw that breakdown away after summing it.

The product's owner decided the hot spot before the code was written (`conventions/storms/nightly-prices-on-the-quote.yaml`):
nothing new is added to the wall. The quote's read model shows the nights that were priced, and the storm asks for no new
context, port, command or event.

## Decision

- **The quote keeps the price of each night.** `priceStay` returns the nights with the lines, in date order, each with the price
  its terms gave it. A quote stores them in `quotes.nightly_prices` as JSON (`[{ date, price }]`), written with the quote and never
  changed, and `GET /quotes/{id}` gains `nightlyPrices`.
- **A booking keeps the nights of its quote.** `BookStay` copies the quote's nights into the booking, in `bookings.nightly_prices`,
  and `GET /bookings/{id}` gains `nightlyPrices`.
- **A change of dates shows the nights of the new stay.** `ChangeBookingDates` prices the new stay with `priceStay`, as it already
  does for its lines, and the booking takes the nights with them, in the same write.
- **The nights add up to the Nights line by construction.** `priceStay` computes the Nights amount as the sum of the same nights it
  returns, so the two cannot disagree.
- **No new context, relationship, port or event.** The nights come from the listing terms Booking already reads
  (`IListingTerms.visibleNightlyPrices`), the same prices it passed to Pricing as the nights' amount. `StayPrices` answers only
  the lines and the code, so it does not carry the nights; the storm's wording that the quote "shows what StayPrices answered"
  holds for the amount, and the nights are the terms that amount was priced from. `conventions/domain.yaml` is unchanged.
- **The conditions versions do not record the nights.** A booking's conditions record the stay, its lines and its terms, which
  are what the traveller accepted (docs/adr/0026-the-conditions-as-they-were-accepted.md). The nights are a breakdown of the
  Nights line of the stay the booking is on, and are shown for that stay only.

## Why

The breakdown is the same numbers that priced the stay, so the quote shows what it charged and does not read the listing again.
A quote is frozen when it is given (docs/adr/0005-quotes-and-the-tourist-tax.md), and so are its nights: a later change of the
season does not change them. A booking's nights follow its dates, because they are the nights it charges now.

## Consequences

- A quote or booking stored before this change has no nights: `nightly_prices` defaults to `[]` (`ALTER TABLE ... ADD COLUMN IF
  NOT EXISTS`). Their Nights line is kept, but their nights are not, since the prices they were charged per night were not
  recorded. Nothing is backfilled.
- `BookingListResSchema` reuses `BookingResSchema`, so the booking rows of a list carry `nightlyPrices` too.
- The response schema lists `nightlyPrices` as required: Fastify's serialiser drops any field its schema does not name.

## When to revisit

- When the traveller must see the nights a booking was accepted with after its dates changed, the nights join the conditions
  versions, one list per version.
