# 45. Pricing is a context, and the fee per extra guest is its first term

## Context

A place for two that takes four costs the host more. Feature 41 gives a host a fee per guest above the number the price includes,
and a quote a line of its own for it. The product's owner decided before any code (`conventions/storms/extra-guest-fee.yaml`, U8)
that prices are a context of their own: they grow with every pricing idea a host has, and change for their own reasons. Pricing was
declared empty by the J4 session (ADR 30); this feature is the first to give it something to decide.

## Decision

- **Pricing owns the fee.** `ListingPrices` is an aggregate of Pricing, one per priced listing (keyed by the listing, with an identity
  of its own), holding the fee per extra guest: `fromGuests` (1 to 20) and `perGuestPerNight` (0 or more, in cents), none until set.
  The value object `ExtraGuestFee` refuses a value outside those ranges (`InvalidExtraGuestFee`), behind the 202. `SetExtraGuestFee`
  (`PUT /v1/listings/{id}/extra-guests`) records `ExtraGuestFeeSet`.
- **Who.** Only the listing's host or a manager of its organisation. Pricing asks Listings through `ListingHosts`, a port Pricing owns,
  answered over Listings' `IActorsOfListings` (the read port Payments already uses). A caller with no part in the listing is told it
  does not exist; a viewer of its organisation is refused with `NotTheHost`.
- **On the quote.** Booking asks Pricing through `StayPrices`, a port Booking owns, answered over Pricing's read port
  `IExtraGuestFees`. A quote, and the quote that moving a booking's dates makes, adds a line `Extra guests` for the host:
  `(guests − fromGuests) × nights × perGuestPerNight`, when guests exceed `fromGuests` and the fee is above 0. The discounts are taken
  off the nights only, so they do not apply to it. A quote freezes its lines, and a booking copies them, so what was shown is kept.
- **On the listing.** `GET /v1/listings/{id}` gains `extraGuests: { fromGuests, perGuestPerNight }` or `null`. Listings asks Pricing
  through `ExtraGuests`, a port Listings owns, answered over Pricing's read port. This is a third relationship, Pricing → Listings,
  declared in the context map.
- **Wiring.** Listings and Pricing read each other, so their wiring files must not import each other: Pricing's wiring exports the read
  port `extraGuestFees` and `createPricingModule({ actorsOfListings })`, and the composition root gives the Listings port to Pricing.
- **Storage.** The `pricing` schema holds `listing_prices`, written at the version it was read at.

## Consequences

- **Staged move.** The storm's decision is that seasons, discounts, last-minute prices, codes and bulk prices move from Listings to
  Pricing. This feature makes the context real and moves nothing yet: only the new term is Pricing's; the existing price terms stay in
  Listings, read through `ListingTerms`, until each moves under a feature of its own. The context map's `why` says so.
- A listing's fee is read when a quote is given or a listing is read, never cached.
- `GET /v1/listings` (the host's own listings) does not show `extraGuests`; the single listing does.
