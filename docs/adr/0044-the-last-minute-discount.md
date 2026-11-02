# 44. The last-minute discount: Pricing decides which discount a stay takes

## Context

An empty night is lost money. A host wants to lower the price of a stay that starts soon, so that the night is not left
empty. Until now a quote's discounts were the weekly and the monthly percentages of the listing, and the quote chose one
of them in Booking (docs/adr/0017-discounts-on-the-listing-and-the-quote-decides.md). The domain map says that Pricing
decides "which discount applies: the largest that applies, only", but feature 41 left the choice where it was, because the
discounts still lived on the listing (docs/adr/0043-the-extra-guest-fee.md).

Feature 42's storm (`conventions/storms/last-minute.yaml`) decided the first hot spot: "Which discount? Pricing's rule: the
largest that applies, one line." Its command and its event are Pricing's.

## Decision

- **The last-minute discount is Pricing's.** `ListingPrices` holds one per listing, next to the extra-guest fee: the days it
  reaches (`withinDays`, a whole number from 1 to 30) and the percentage it takes off the nights (a whole number from 0 to
  50). None until its host sets it. `SetLastMinuteDiscount` (`PUT /listings/{id}/last-minute`) is refused unless the caller
  is the listing's host or a manager of its organisation, the rule of docs/adr/0043-the-extra-guest-fee.md. It records
  `LastMinuteDiscountSet`.
- **Pricing decides which discount a stay takes.** `discountOf` (Pricing's `stayLines.ts`) takes the stay's candidates and
  keeps the largest:
  - the standing discount of the listing: the monthly one from 28 nights, even when it is zero, else the weekly one from 7
    nights, else none (as request 16 says);
  - the last-minute discount, when check-in is at most its days from today, counted in UTC (request 17).
  A discount of zero percent is no discount. On a tie the standing discount is kept, so a quote keeps the label it was given.
- **One line, on the nights.** The discount is one line, named `Weekly discount`, `Monthly discount` or `Last-minute discount`,
  for the host, on the nights only, its amount rounded down to the cent before it is made negative (10 % of 70 007 cents is
  −7 000). It sits before the extra guests, which are never discounted (docs/adr/0043-the-extra-guest-fee.md).
- **The weekly and monthly percentages stay on the listing.** Booking passes them to Pricing as plain values, with the
  stay's guests, nights, check-in, today's day and the nights' amount, through its `StayPrices` port (`StayPriceAsk`).
  Pricing answers the lines of the stay. The quote no longer computes a discount line of its own: the weekly and monthly
  rule and its rounding move to Pricing with the choice, and their tests move with them.
- **Listings shows the discount.** Pricing publishes `LastMinuteDiscountSet` in the published language, as
  `LastMinuteDiscountSetIntegrationEvent`. Listings keeps its own copy, in `listing_last_minute_discounts`, and reads it into
  `GET /listings/{id}` as `lastMinute` (`null` until set). Listings does not import Pricing.
- **No new relationship.** The two relationships this needs are declared already: Booking asks Pricing through
  `StayPrices` (docs/adr/0043-the-extra-guest-fee.md), and Pricing says `LastMinuteDiscountSet` to Listings through the
  integration event beside `ExtraGuestFeeSet`. The contracts each carries are read from the code.
- **The table gains two columns.** `listing_prices` exists from feature 41, and `CREATE TABLE IF NOT EXISTS` would not add the
  columns to it, so the schema adds them with `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`. This is the first such step on
  an existing table, and it is safe to run again.

### The relationships, as the domain map now declares them

| From | To | Mechanism | Carries | Status |
| --- | --- | --- | --- | --- |
| Pricing | Booking | owned port | `StayPrices`: the discount and the extra guests | active (now carries the discount too) |
| Pricing | Listings | integration event | `ExtraGuestFeeSet`, `LastMinuteDiscountSet` | active (now carries the discount too) |

## Why

The product's owner decided the choice is Pricing's, and the domain map already says so. Storing the discount next to the
fee means one aggregate holds the terms of a listing's price that Pricing owns, and one rule, in one place, decides which
discount applies. Passing the weekly and monthly percentages as values, rather than giving Pricing a query port onto
Listings, keeps those terms where they are until the later step that moves them, and adds no relationship that was not
needed. A quote still reads its price through the one port Booking owns, so what a traveller sees is what was given.

## Consequences

- Booking's quote no longer knows the weekly and monthly lengths: `WEEKLY_STAY_NIGHTS` and `MONTHLY_STAY_NIGHTS` are
  Pricing's. The quote's lines are copied when it is given, as before, so quotes and bookings already made keep what they
  showed.
- The standing discounts reach Pricing as values from Booking. When the seasons and the weekly and monthly percentages move
  to Pricing (the later step of docs/adr/0043-the-extra-guest-fee.md), Pricing reads them itself and that ask shrinks.
- A quote asks Pricing for each stay, so a stay's discount is decided on the day it is asked for, as its days of notice are.

## When to revisit

When a second kind of discount joins the candidates of `discountOf`, such as a promotion code (feature 43), its rule is
added there, beside the largest-only choice; or when the standing discounts move to Pricing.
