# 48. Each night's price is frozen on the quote, and the booking carries the nights of its stay

## Context

A traveller sees what a stay costs in one nights line (ADR 19), and cannot see why: the season's prices and the listing's nightly price
are added up into one amount. The product's owner decided before any code that each night of a quote shows its price as the quote
priced it, before any discount, in date order; that the prices add up to the nights line; that a booking shows the nights of its quote;
and that a change of dates (ADR 23) shows the nights of the new stay (feature 44, `conventions/storms/nightly-prices-on-the-quote.yaml`).
The storm also decided that nothing new joins the wall: the quote's read model shows what StayPrices answered. No new context and no new
relationship.

## Decision

- **The quote freezes each night.** `Quote.create()` gives `nightlyPrices`: one `{ date, price }` per night of the stay, in date order,
  each at the listing's season price for that night or else its nightly price (the same rule ADR 19 applies). The nights line is their
  sum, so the two cannot disagree. The discount, the fees and the tax are not applied to a night; they stay the lines they were.
- **The booking carries them.** `Booking.book()` copies the quote's nights, and `Booking.changeDates()` replaces them with the new
  quote's, as it replaces the stay and its lines. The booking's conditions versions (ADR 29) keep their lines and total as before; the
  nights are the stay's current ones and are not kept per version.
- **The API.** `GET /v1/quotes/{id}` and `GET /v1/bookings/{id}` gain `nightlyPrices`, as the response schemas declare it, required. The
  booking's shared schema is the one every booking read uses, so a booking list carries the same field.
- **Storage.** `booking.quotes` and `booking.bookings` gain `nightly_prices`, a JSON array of `{ date, price }`, added by
  `ALTER TABLE ... ADD COLUMN IF NOT EXISTS ... DEFAULT '[]'`. A row written before this feature has no nights and reads with `[]`.

## Why the nights are frozen, not derived

A quote never changes (ADR 6), so its nights must be kept with it: a host's later season price changes the next quote, not the one given.
Deriving the nights when they are read would read the listing as it is now, and the nights line would then disagree with the quote the
traveller was shown. A booking takes its quote's nights for the same reason its lines are copied, not read again.

## Consequences

- **Rows made before this feature show no nights.** Their nights line is the sum of prices that were not kept, so `nightlyPrices` is
  empty and does not add up to the nights line for those quotes and bookings. Their prices cannot be recovered: a season's price was
  changed in place. This is the cost of freezing; it is not hidden.
- **The nights of a changed booking are the new stay's only.** A booking that was changed shows the nights of its current stay, which is
  what the storm asked for; the nights of its first stay are in its first quote, if the traveller kept it.
- **The shape is additive.** The new field is required on the two reads, so an older client that ignores unknown fields is unaffected.

## When to revisit

When a traveller needs the nights of an earlier version of a booking, the nights go into the conditions versions the way lines do (ADR 29).
