# 20. Discounts are terms of the listing, and a quote takes the discount of the stay's length off its nights

## Context

Feature 16 (`conventions/storms/discounts.yaml`) lets a host give a weekly and a monthly discount on longer stays, each a
whole percentage from 0 to 50. The storm decided where the discounts live (on the Listing, as part of its terms, like
the tourist tax and the seasons) and who decides which one applies (the quote, in Booking: monthly from 28 nights, else
weekly from 7, on the nights only). The listing only declares the percentages, which a quote reads through `ListingTerms`.

No new context and no new relationship: the Listings → Booking link already carries `ListingTerms` (ADR 4, 5, 6, 15, 16,
18, 19), and a quote already freezes the terms it is given with.

## Decision

- **Discounts are a value of the listing.** `Discounts` (Listings' Domain) holds a weekly and a monthly percentage, each a
  whole number from 0 to 50, both 0 until set (`InvalidDiscount`). The `Listing` aggregate keeps it, and
  `Listing.setDiscounts` is the host's alone (`NotTheHost`), refused on an archived listing, and records `DiscountsSet`.
  Setting the same percentages again is allowed and still recorded.
- **Command `SetDiscounts`** answers 202 on `PUT /v1/listings/:id/discounts`; the body is refused by the transport for its
  shape only (API-BODY-SHAPE), and a percentage outside 0 to 50 is the operation's ERROR. `GET /v1/listings/:id` gains
  `discounts: { weeklyPercent, monthlyPercent }`, shown to whoever sees the listing, as the rest of its terms are.
- **`ListingTerms` carries the discounts.** `ITermsOfListings.findTerms` answers `discounts`, and Booking's `ListingTerms`
  carries them through `ListingsAsTerms`; the quote's `QuotedTerms` takes them as the other terms it freezes.
- **The quote decides which discount applies, and what it takes.** `Quote.create` gives, after the nights line, one line
  for the host with a negative amount when a discount applies: a stay of 28 nights or more takes the monthly discount
  instead of the weekly one, a stay of 7 nights or more the weekly one, and a shorter stay none. A discount of 0 percent
  is no discount, so it has no line. It is taken off the nights only: the cleaning fee and the tourist tax are not
  discounted. Its amount is `floor(nights × percent / 100)` cents, rounded down before it is made negative, so 10 % of
  70 007 cents is −7 000. The total is still the sum of the lines.
- **Storage**: a `discounts` JSON column on `listings`, `{"weeklyPercent":0,"monthlyPercent":0}` by default, added to an
  older database at start-up, as ADR 19 added seasonal prices. The version check of ADR 8 covers it with the rest.

## Consequences

- Quotes and bookings already given keep the lines they showed: a quote is frozen as before, and a booking is made from
  its quote (ADR 15, ADR 19).
- A search does not price a stay, so the discounts do not change the search's filters or its order (as ADR 19).
- The discount is a whole percentage of the nights, so a 1 % discount on a stay under 100 cents rounds to nothing; the
  nightly price is at least 100 cents, so a line of zero cannot come from a real night.
- The weekly discount is not added to the monthly one: from 28 nights the monthly percentage replaces the weekly one, as
  the storm decided, even when the monthly percentage is 0.

## When to revisit

When a discount must stack with another (a seasonal price, a promotion) or apply to the cleaning fee, the discount's rule
becomes a value of Booking's domain with its own factory, and the storm for it is written first. When a search must show
a price after discounts, `findPublished` takes the stay's nights, as ADR 19 said.
