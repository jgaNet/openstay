# 19. A host declares the weekly and monthly discounts, and a quote computes the one that applies

## Context

Request 16 (discounts for longer stays, `conventions/storms/discounts.yaml`) lets a host set a weekly and a monthly
discount, each a whole percentage from 0 to 50, both 0 until set. A stay of 7 nights or more gets the weekly one; a stay
of 28 nights or more gets the monthly one instead; a shorter stay gets none. The discount applies to the nights only,
never to the cleaning fee or the tourist tax, and its amount is rounded down to the cent before it is made negative. A
discount that applies is a line of its own in the quote. A quote or booking already given keeps what it showed.

The storm decided where the rule lives: the quote, in Booking, decides which discount applies, on the nights only. The
listing only declares the percentages (`DiscountsSet`), and Booking reads them through `ListingTerms`, the port that
carries the listing's terms across the relationship Listings → Booking (ADR 4, ADR 18).

## Decision

- **The discounts are the listing's terms.** `Discounts` is a value object of two whole percentages, each from 0 to 50,
  validated as a whole in `Discounts.create`; each refusal is `InvalidDiscountPercent`, naming which of the two it is.
  Until the host sets them both are 0, and `Discounts.unset()` says so. The aggregate keeps them as it keeps its other
  terms.
- **Only the host sets them, and not once archived.** `Listing.setDiscounts` checks ownership and the archived state as
  every other host change does, and records `DiscountsSet`. Stored as two columns of the listing, added by a migration
  that gives a database made before them 0 and 0.
- **The listing reads its discounts as a read model.** `ListingView` gains `discounts`, and `GET /v1/listings/{id}`
  answers it, as it answers the other terms.
- **Booking decides which discount applies, in `StayDiscount`.** A stay of 28 nights or more takes the monthly percentage,
  a stay of 7 nights or more takes the weekly one, and a shorter stay takes none. The monthly one replaces the weekly one:
  a 28-night stay whose monthly discount is 0 takes no discount, not the weekly one. A percentage of 0 is no line at all.
- **The amount is the nights' amount, rounded down before it is made negative.** `-floor(nights × percent / 100)` in
  whole cents, so 10 % of 70 007 cents is −7 000. The cleaning fee and the tourist tax are not discounted.
- **The line is for the host, named, and placed after the nights.** It is `{ label: 'Weekly discount' | 'Monthly
  discount', for: 'host', amount < 0 }`, and the total is the sum of the lines as before. A quote with no discount that
  applies has no such line.
- **The terms carry the discounts, and a quote freezes them.** `ListingTerms` answers `discounts` on every answer of the
  port, `findById` and `findPublished` alike, and `QuotedListing` carries them into `Quote.create`. Nothing reads them
  again after a quote is given, so a quote or booking already given keeps what it showed.

## Consequences

- No context and no relationship is added. The Listings → Booking link stays the one ADR 4 declares, carried by
  `ListingTerms`, whose contract gains one field.
- The rule that picks the discount lives once, in Booking's `StayDiscount`. Listings only declares the percentages, so the
  thresholds (7 and 28 nights) are not a Listings rule and are not copied there.
- The search does not change: it reads the nightly price, as ADR 15 keeps it.

## When to revisit

When a host sets a discount per season, or a discount that depends on the guests, the terms change shape and the port's
contract says so. When the thresholds of the stay become a host's choice, the rule moves from Booking's `StayDiscount`
to the listing's terms, and the storm says why.

> Superseded in part by ADR 45: the discounts are Pricing's, and the rule that picks one (`StayDiscount`) lives in Pricing, which states the stay's price lines.
