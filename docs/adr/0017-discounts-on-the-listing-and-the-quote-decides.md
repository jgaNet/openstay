# 0017. Discounts for longer stays: the listing states the percentages, and a quote decides which one applies

## Context

A host rewards a traveller who stays longer: a weekly and a monthly discount, each a whole percentage of the nights.
Until now a quote charged the nights at their own prices and added the cleaning fee and the tourist tax; nothing
took a share off a longer stay.

## Decision

- **The discounts are a term of the listing.** A `Discounts` value object holds a weekly and a monthly percentage,
  each a whole number from 0 to 50, both 0 until the host sets them. The listing holds them as an invariant of its
  own, set by `SetDiscounts` and recorded as `DiscountsSet`, stored as two columns of the listing and saved with it.
- **The quote decides which discount applies, in Booking.** A stay of 28 nights or more takes the monthly discount
  instead of the weekly one; a stay of 7 nights or more takes the weekly one; a shorter stay takes none. A monthly
  discount of zero does not fall back to the weekly one: the monthly one replaces it.
- **A discount is on the nights only.** Its amount is the nights' amount times the percentage, rounded down to the
  cent, and then made negative: 10 % of 70 007 cents is a line of −7 000. The cleaning fee and the tourist tax are
  never discounted.
- **A discount that applies is a line of its own.** It is labelled `Weekly discount` or `Monthly discount`, is for
  the host, and sits after the nights. A discount of zero per cent is no discount and has no line. The total is still
  the sum of the lines.
- **Booking reads the discounts through its ListingTerms port**, the same port that already carries the nightly price
  and the tourist tax (docs/adr/0003-search-reads-listings-through-a-port.md). No new context and no new relationship:
  the Listings → Booking link is already declared in the context map.
- **A quote keeps what it was given.** The discounts are copied into the quote when it is given, like the tax and the
  house rules, so a later change by the host does not alter a quote or a booking already made.

## Why

The host states the percentages because they are a term of its listing, one place that answers what a stay at it
costs. Which discount applies is a rule of the price of a stay, so it belongs with the other lines of the quote, where
the nights, the fee and the tax already meet. Putting the choice in Listings would make the listing answer a question
about a particular stay length, which is not a fact of the listing.

## Consequences

- The ListingTerms port gains one field, `discounts`, read the same way as the other terms.
- `CREATE TABLE IF NOT EXISTS` does not add columns to a `listings` table that already exists. A database made before
  this feature needs recreating (or a migration) before the discounts can be stored; the pilot has no migrations yet.

## When to revisit

When the discounts need a stay length other than 7 and 28 nights, a discount per season, or a discount that depends on
the traveller, which would make them a per-quote rule and not a term of the listing.
