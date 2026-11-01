# 15. Amenities and house rules are terms of the listing, and a quote and a booking keep the rules as they were accepted

## Context

Feature 11 (`conventions/storms/amenities-and-house-rules.yaml`) lets a host declare what a listing offers, from a fixed
list, and its house rules: whether pets, smoking and events are allowed, and the times guests arrive from and leave before.
A traveller sees both before booking, and what they accepted must stay as they accepted it. The storm decided the two
hot spots before the code: the amenities and the rules live in Listings, as terms of the listing, and a quote reads them
through `ListingTerms` and copies them, and a booking copies them from its quote, as it copies the policy (S6). Nothing
reads them back from the listing.

The architecture needed no new context and no new relationship: the link Listings → Booking already carries
`ListingTerms` (ADR 4, ADR 5, ADR 6), and the tourist tax and the cancellation policy already travel that way. What is new
is two more terms the port answers.

## Decision

- **The amenities are a value object of the listing, `Amenities`, from a fixed list.** Each amenity is one of `wifi`,
  `kitchen`, `parking`, `washer`, `air-conditioning`, `heating`, `pool` or `workspace`, and each is named once. A listing
  has none until its host declares them, and declaring replaces the whole set. The aggregate keeps the set in the order
  the host gave it, and a read shows it in the order of the list. An amenity outside the list, or one named twice, is
  refused with `InvalidAmenity` or `RepeatedAmenity` by the domain, not by the body's schema (API-BODY-SHAPE).
- **The house rules are a value object of the listing, `HouseRules`.** Pets, smoking and events are booleans, nothing is
  allowed until declared. The arrival and departure times are `HH:MM` from `00:00` to `23:59`, and default to `15:00`
  and `11:00`. A time that is not one is refused with `InvalidCheckInTime` or `InvalidCheckOutTime`, by the domain.
- **Only the host declares them, and an archived listing changes no more.** `DeclareAmenities` and `DeclareHouseRules` are
  commands with one handler each, in Listings' module, on the same rules as the stay limits and the tourist tax.
- **A quote copies the rules through `ListingTerms`, once, when it is given.** `ListingTerms` in Booking and
  `TermsOfListing` in Listings carry the house rules; `Quote` freezes them with its other terms and keeps them in its row.
- **A booking copies them from its quote, not from the listing.** `Booking.book` takes the quote's rules, and nothing reads
  them back from the listing afterwards, so a host who declares other rules changes no booking already made.

## Consequences

- No context and no relationship is added or changed. `conventions/domain.yaml` is unchanged; the Listings → Booking
  link keeps its `why`, which already names the terms a quote freezes.
- A database made before this decision gets the defaults by a guarded migration in each table: a listing has no amenities
  and the default rules, and a quote or a booking made before was made under the rules a listing has until its host
  declares them.
- The amenities' list is the domain's. Adding an amenity is a change to `AMENITIES` and to its refusal's message, and
  nothing else in the code names the list.
- The read model shows the amenities in the product's order while the aggregate keeps the request's order. A reader who
  wants the host's order must read it from the event, not from the listing.

## When to revisit

When a search filters by amenity, the list becomes a query over the published listings, and the search's port needs the
amenities too. When a quote needs a rule that is not a flag or a time, the house rules become a value with more fields.
