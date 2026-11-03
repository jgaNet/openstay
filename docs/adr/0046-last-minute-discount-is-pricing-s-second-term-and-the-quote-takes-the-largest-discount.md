# 46. The last-minute discount is Pricing's second term, and a quote takes the largest discount that applies

## Context

A host lowers the price of a stay that starts soon, so that an empty night is not lost money. Feature 42
(`conventions/storms/last-minute.yaml`) gives a listing a last-minute discount: a whole percentage from 0 to 50 for the stays whose
check-in is at most a number of days from today, from 1 to 30. The product's owner decided before any code that the prices are
Pricing's (ADR 45): the new term is Pricing's, set by its host, and it reaches Booking's quote and Listings' reading of a listing
through the ports those contexts already own.

The storm also decided the rule for a stay that could have several discounts: the largest one, only, as one line, named for it, off the
nights only, rounded as ADR 20 says. A stay can now have a weekly, a monthly and a last-minute discount at once.

No new context and no new relationship: Pricing → Booking (StayPrices, ADR 45) and Pricing → Listings (ExtraGuests, ADR 45) carry the
new contract, read from the same ports, and the context map says so.

## Decision

- **Pricing owns the discount.** `ListingPrices` (Pricing's aggregate, one per priced listing) holds a `LastMinuteDiscount`: `withinDays`
  (a whole number from 1 to 30) and `percent` (a whole number from 0 to 50), none until set. The value object refuses anything else with
  `InvalidLastMinuteDiscount`, behind the 202. `SetLastMinuteDiscount` (`PUT /v1/listings/{id}/last-minute`) records
  `LastMinuteDiscountSet`. A percentage of 0 is a discount that gives nothing: a quote shows no line for it.
- **Who.** The same rule as the fee (ADR 45): only the listing's host or a manager of its organisation. A stranger is told the listing
  does not exist; a viewer is refused with `NotTheHost`.
- **Read ports.** Pricing's read port `ILastMinuteDiscounts` (`findLastMinuteOfListing`) is answered over the same row as the fee's. It
  is a separate port from `IExtraGuestFees`, so each context asks for exactly the fact it shows or prices with. Booking asks it through
  `IStayPrices.lastMinuteOf` and Listings through `ILastMinute.of`; both are read when asked, never cached.
- **On the quote: the largest discount that applies, only.** `Quote` gathers each discount that applies to the stay as a candidate: the
  monthly one from 28 nights, the weekly one from 7 nights, and the last-minute one when the check-in is at most its `withinDays` from
  the day the quote is given (ADR 20's day count, `noticeDays`). A candidate of 0 percent is no candidate. The largest percentage wins,
  and it is one line for the host, named for it, `Monthly discount`, `Weekly discount` or `Last-minute discount`, taken off the nights
  only and rounded down to the cent as ADR 20 says. On a tie the earlier candidate wins (monthly, then weekly, then last-minute), so a stay
  whose discounts are equal shows the line it always showed.
- **Wiring.** Pricing's wiring exports the read port `lastMinuteDiscounts` beside `extraGuestFees`, and the composition root is unchanged:
  Listings and Booking import it from Pricing's module file, which imports neither of them.
- **Storage.** The `pricing` schema's `listing_prices` gains a `last_minute` column (JSON text, as the fee's), added to an older database
  at start-up by `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`. A save writes both terms at the version it was read at.
- **Quotes and bookings already given keep what they showed.** A quote is frozen as before, and a booking is made from its quote.
- **`GET /v1/listings/{id}`** gains `lastMinute: { withinDays, percent }`, or `null` until set.

## Consequences

- **The discount rule changes for weekly and monthly discounts.** ADR 20 said that from 28 nights the monthly percentage replaces the weekly
  one, even when the monthly percentage is 0. The storm for this feature decided "the largest that applies", and that rule now holds
  between all three. A stay of 28 nights with a weekly discount of 25 % and a monthly one of 10 % takes the weekly 25 %, where ADR 20 gave
  10 %; a stay of 28 nights with a monthly discount of 0 % and a weekly one of 10 % takes the weekly 10 %, where ADR 20 gave none. Quotes
  and bookings already given are unchanged (they are frozen); the unit tests of ADR 20 that asserted the replacement are changed to the
  rule of this ADR.
- **Staged move.** As ADR 45 says, only the new term is Pricing's: the weekly and monthly discounts stay on Listings' terms and reach the
  quote through `ListingTerms`, and the discounts move to Pricing in a feature of their own. The quote is the one place the three meet, so
  the largest is taken there, from the facts Booking has, one from each port.
- **A search does not price a stay**, so the last-minute discount does not change a search's filters or its order (as ADR 19 and ADR 20).
- **The day count** is the one the booking window uses (ADR 21, `noticeDays`): the days from today to the check-in in UTC, so a check-in
  today is 0 days away and takes the discount of any `withinDays`.

## When to revisit

When the weekly and monthly discounts move to Pricing, the largest rule moves with them into Pricing's domain, and the quote asks for one
price line per stay. When a discount must stack with another (a promotion code, a seasonal price), the storm for it is written first.
