# 46. A host declares a last-minute discount, and a stay takes the largest discount it could take, alone

## Context

Feature 42 (`conventions/storms/last-minute.yaml`) lets a host lower the price of the stays that start soon. A host sets, on a
listing, a percentage from 0 to 50 for the stays whose check-in is at most a number of days from today, from 1 to 30. A stay
that could take several discounts (weekly, monthly, last-minute) takes the largest one only, as one line named for it, on the
nights only, rounded as ADR 19 says. Quotes and bookings already given keep what they showed. Only the host of the listing, or a
manager of its organisation, sets it. The storm decided, with the product's owner, that the rule of the discount is Pricing's
(its one hot spot).

The storm adds no context and no relationship: the discount is a term of the listing's prices, which Pricing owns (ADR 45), and
a quote asks Pricing for its lines through `IStayPrices`, as it already does. What the storm does change is the contract of that
port. A last-minute discount depends on the day a stay is priced, and ADR 45 said the port's contract would say so when a feature
brought the last-minute prices into `stayPriceLines`.

## Decision

- **The last-minute discount is a term of `ListingPrices`.** `LastMinuteDiscount` is a value object of two whole numbers: the days
  from 1 to 30 (`withinDays`) and the percentage from 0 to 50, each refused by its own exception (`InvalidLastMinuteDays`,
  `InvalidLastMinutePercent`). Until the host sets it a listing has none (`null`). `ListingPrices.setLastMinuteDiscount` checks
  ownership and the archived state as every other price change does, and records `LastMinuteDiscountSet`.
- **Stored in Pricing's `listing_prices`, as two nullable columns.** A database that already ran feature 41 has that table without
  them, so the declaration adds them with `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, which changes nothing on a database that has
  them. `null` in both is no last-minute discount.
- **The command is `SetLastMinuteDiscount`, at `PUT /listings/{id}/last-minute`,** accepted at once like the other price commands.
  Its body is checked for its shape only; the ranges are the domain's to refuse as the operation's error.
- **The rule that picks the discount lives once, in Pricing's `stayDiscountLine`.** A stay's own discount is the one ADR 19 gave
  it (the monthly one from 28 nights, which replaces the weekly one, the weekly one from 7 nights). The last-minute discount is a
  second candidate when the stay starts from today up to `withinDays` days ahead. The larger of the two applies, as one line
  labelled `Last-minute discount`, `Weekly discount` or `Monthly discount`; on a tie the stay's own discount is kept, so adding
  the last-minute discount never changes the line a stay already had. A larger percentage is a larger amount, since the nights are
  the same, so comparing the percentages is comparing the amounts. The amount is `-floor(nights × percent / 100)` in whole cents,
  on the nights only.
- **The days are counted as request 17 counts the notice of a stay:** whole days from the UTC day of the moment the stay is priced
  to its check-in. Pricing states the count (`daysToCheckIn` in `Night.ts`, a copy of Booking's helper, as ADR 45 copied the night
  arithmetic) and does not read the clock itself.
- **The moment is a parameter of the port.** `IStayPrices.linesOf` takes `at: Date` as a fourth argument, and `IListingPriceQueries.findStayLines`
  takes it too. `QuoteStay` now takes one moment for the whole command (the nights free, the price lines, the quote), where it took
  several; `ChangeBookingDates` passes the moment it already had. The moment is the one the quote is given at, so a quote's lines and
  its validity agree.
- **A quote or booking given before keeps what it showed.** Nothing reads the terms again after the lines are frozen in the quote,
  as ADR 45 says.
- **Listings shows it.** `ListingPricingView` gains `lastMinute` (`null` until set), answered by `IListingPricing` from Pricing's
  read model; `GET /v1/listings/{id}` and `GET /v1/listings/mine` gain `lastMinute` beside `discounts` and `extraGuests`.
- **The search does not change.** It reads the nightly price, as ADR 15 and ADR 45 keep it; a discount is priced on a quote.

## Consequences

- No context and no relationship is added or changed; `conventions/domain.yaml` is unchanged. The Booking → Pricing link (`StayPrices`)
  and the Listings → Pricing and Pricing → Listings links stay as ADR 45 declared them, with `IStayPrices` gaining `at`.
- `stayPriceLines` takes the day count and the last-minute terms. Its callers are the Pricing read model only.
- A stay priced by the search is not shown with the last-minute discount. The search shows a nightly price, as before.

## When to revisit

When the discounts depend on the guests or on the season, the candidates the rule compares change shape, and the storm says so.
When promotion codes arrive, they are one more candidate for the largest-one rule: the rule is then the place to decide whether a
code and a last-minute discount can both apply, which the storm of that feature must decide.
