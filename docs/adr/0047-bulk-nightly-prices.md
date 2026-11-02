# 47. Bulk nightly prices: Pricing decides the nights, Listings keeps them as seasons

## Context

A host who prices a year by hand wants to send it in one request: up to 366 nights, each with its nightly price, all or
nothing. Each night is a season of one night (docs/adr/0016-seasonal-prices-on-the-listing.md): it replaces the season
an earlier request set for that night, and quotes and bookings already given keep their prices.

The seasons live on the listing, as Listings' terms (ADR 0016), and the storm for this feature
(`conventions/storms/bulk-prices.yaml`) decided that the write belongs to Pricing's `ListingPrices`: one aggregate, one
transaction. ADR 0043 and ADR 0027 kept the seasons in Listings and recorded that they move to Pricing "in a later step".
Moving them now would take the seasons, the bulk seasons across listings and the nightly-price read out of Listings, which
the decided `seasonal-prices` and `bulk-calendar` storms say it owns. Keeping the nights in Listings only would leave the
host's write outside the context that decides who may price a listing. Either way, the nights must have one owner.

## Decision

- **Pricing decides the nights.** `SetNightlyPrices` (`PUT /listings/{id}/prices`, body `{ prices: [{ date, nightlyPrice }] }`)
  is a command of Pricing, answered at once like the extra-guest fee: 204 when every night takes its price, and the
  refusal otherwise. The host of the listing, or a manager of its organisation, may set them; an archived listing takes
  none. The aggregate `ListingPrices` checks the nights as a whole: from 1 to 366 nights, each a real day not before today,
  each named once, each at a whole number of cents from 100. One refused night refuses them all, and nothing is recorded.
- **The write is one transaction in Pricing.** The aggregate records `NightlyPricesSet` with the nights in date order;
  the handler saves `ListingPrices` once, at its version + 1, and the outbox carries the event out of the same commit.
  A concurrent request for the same listing is re-decided on the version it wrote, never applied blindly
  (docs/adr/0003-search-reads-listings-through-a-port.md and the optimistic-concurrency rule).
- **Listings keeps the seasons.** Pricing publishes `NightlyPricesSet` in the published language, as
  `NightlyPricesSetIntegrationEvent`, on the Pricing → Listings relationship already declared for the extra-guest fee
  and the last-minute discount. Listings reacts in its own transaction: each night becomes a season of one night
  (`seasonOfNight`), set with `setSeasonalPrice`, which replaces the earlier season on that night and refuses an archived
  listing. Quotes, the listing's nightly prices and the seasons are all read from Listings, as before, so no night has two
  answers.
- **Pricing keeps no copy of the nights.** Its `ListingPrices` stores only its version; the nights are the event's
  payload until Listings has applied them. Pricing has no read of the nights, so nothing in Pricing needs them stored.
- **The archived check is Pricing's, asked through its ListingHosts port.** `ListingHosts` now answers whether the listing
  is archived, from Listings' read side. Without it Pricing would accept nights that Listings then refuses, and the
  nights would be lost after Pricing had answered yes.

## Why

The nights must have one owner, and the storm decided it is Pricing's. A night's price is decided once, by Pricing, and
Listings applies the decision to the seasons it already owns, the way it applies the extra-guest fee to its copy. The
relationship carries a published fact, so no new relationship between two contexts is needed: the domain map already
declares Pricing → Listings as an integration event, and the reaction is an anti-corruption handler in Listings. The
whole move of the seasons is not needed for the nights to be decided once, and it would break the two decided storms
that put the seasons in Listings.

## Consequences

- **The listing's seasons catch up in a reaction, not in Pricing's transaction.** A quote given in the moment between the
  two commits reads the seasons before the request. The requests are the same request: Pricing has already said yes, and
  Listings applies it right after the commit, in its own transaction. This is the accepted cost of two owners; a reaction
  that fails leaves the nights not applied, so the handler's checks mirror the aggregate's, and a relay retry is the
  recovery path.
- **The reaction fails only when a listing was archived after Pricing answered.** That race is narrow and is logged as a
  failed reaction; it does not undo Pricing's fact.
- **Each night is one `SeasonalPriceSet` on the listing**, up to 366 events for one request. The listing's seasons are read
  and written whole, as ADR 0016 has it, so a very long history of seasons would make the save heavier.
- **No schema change in Pricing and in Listings' seasons table**: the nights are stored as the seasons they already are.

## When to revisit

When the seasons, the discounts and the bulk seasonal prices move to Pricing (the later step ADR 0043 names). Then this
reaction disappears, the seasons are Pricing's own, and the relationship carries the read instead of the copy.
