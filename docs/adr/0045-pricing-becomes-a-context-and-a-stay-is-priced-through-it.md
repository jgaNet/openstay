# 45. Pricing becomes a context: the prices move from Listings, and a stay's price lines come from Pricing

## Context

Feature 41 (`conventions/storms/extra-guest-fee.yaml`) lets a host set, on a listing, how many guests its price includes and a fee per
guest above them, each night. A stay for more guests gets a line of its own, and no discount applies to it. The storm decided, with the
product's owner, that Pricing becomes a context in this feature (its first hot spot, U8): the seasons, the discounts, the extra guests and
the bulk prices move from Listings to Pricing, and a quote asks Pricing for a stay's price lines through a port Booking owns. ADR 29 declared
Pricing empty until then, and this is that architecture task.

Until now the prices lived in Listings. ADR 18 kept the seasons on the listing and the nights in Booking's terms port; ADR 19 kept the
discounts on the listing and the rule that picks one in Booking's quote. Both moved here with the prices they describe: a stay's price is a
thing Pricing states, and a quote freezes what Pricing said, as it froze what Listings said.

## Decision

- **Pricing owns the prices of a listing, in one aggregate per listing.** `ListingPrices` holds the seasons (`SeasonalPrices`, one price
  per priced night), the weekly and the monthly discounts (`Discounts`) and the extra guest fee (`ExtraGuestFee`, `null` until set). Its
  commands are the moved ones, with the same routes and public names (`SetSeasonalPrice`, `SetSeasonalPriceInListings`,
  `ClearSeasonalPrices`, `SetDiscounts`), and the new `SetExtraGuestFee` at `PUT /listings/{id}/extra-guests`. Its query is the moved
  `GetNightlyPrices`. Its events are the moved ones and `ExtraGuestFeeSet`.
- **A stay's price lines are Pricing's rule.** `stayPriceLines` states the nights for the host, the discount that applies to them (the rule
  of ADR 19, moved here as `StayDiscount`), and the extra guests: `(guests − fromGuests) × nights × perGuestPerNight` when the stay has more
  guests than the listing includes and the fee is not 0. The discount is on the nights only; the extra guests are never discounted.
- **Pricing asks Listings whose listing it is.** `IListingHosts` is owned by Pricing and answered by an adapter over Listings' and Accounts'
  read models: the listing's host, its nightly price, whether it is archived, whether the caller manages its organisation, and whether the
  caller may see it. The host-or-manager rule is applied by `ListingPrices`, on the access the port states, as Listings applied it. A bulk
  change is the host's alone, as before.
- **A quote asks Pricing for its price lines.** Booking owns `IStayPrices`: a quote and a change of dates ask it for the lines of the stay, given
  the listing's nightly price from its own terms. Booking adds what is its own (the cleaning fee, the tourist tax, the platform's share) and
  freezes every line in the quote. A quote or a booking given before keeps the lines it showed.
- **Listings reads the terms its screens show.** A listing's screens show its discounts and its extra guest fee. Listings owns `IListingPricing`,
  answered by an adapter over Pricing's read model; `GET /v1/listings/{id}` and `GET /v1/listings/mine` keep `discounts` and gain
  `extraGuests` (`null` until set). Listings keeps the nightly price, the stay limits, the tourist tax and the search, which filters on the nightly
  price as before.
- **Booking's terms lose the prices.** `ListingTerms` no longer carries the discounts or the nightly prices of the nights, and `findById` takes
  no span. The terms keep the listing's nightly price, which a quote gives Pricing.
- **The storage moves with the aggregate, and is copied once.** Pricing keeps its tables in the `pricing` schema: `listing_prices` (one row per
  listing, with its version) and `listing_priced_nights` (one row per priced night). Listings' columns for the discounts and its table of seasonal
  prices are kept, and no longer written or read by Listings: Pricing's declaration copies them, for each listing that has no prices in Pricing
  yet, in one statement that runs at every start and changes nothing once a listing has its prices. A listing created after the move has no
  columns to copy, so it starts with the unset prices.
- **The relationships are declared in the domain map.** Listings → Pricing (`ListingHosts`) and Pricing → Booking (`StayPrices`), both `planned`
  in ADR 29, are carried now; Pricing → Listings (`ListingPricing`) is new, and carried. Accounts → Pricing (`ListingHosts`, the organisation's
  owner and managers) is new, and carried, as Payments' reads of Accounts are. Listings and Pricing each read the other through a port it owns,
  as Accounts and Listings already do (ADR 26).
- **Routes stay where clients expect them.** The moved routes keep their paths and their bodies, and are mounted from the root by Pricing
  (ADR 16). A refusal from Pricing keeps its type and its message, and names Pricing as its service.
- **The night helpers are copied, not shared.** Pricing has its own `Night.ts`, as Booking has (ADR 18): one copy of a calendar's arithmetic in each
  context, in each context's words.

## Consequences

- `Listing` loses its seasons and discounts, its snapshot and its three methods; `Quote.create` takes the lines of the stay (`prices`), and
  `QuotedListing` loses its nightly prices and discounts.
- The stored listing keeps two unused columns and a table until a later migration drops them, after the copy has run everywhere it must.
- Listings and Pricing read each other, both ways, through owned ports; the two adapters live in the reader's Infrastructure, and the context map
  declares both directions.
- A quote's stay is priced in two steps: Pricing states its lines, then Booking adds its own and freezes them. Asking Pricing for the lines
  stores nothing, so a stay that Booking refuses leaves no trace in Pricing.
- Not yet in Pricing: the last-minute prices, the promotion codes, and the price of a stay for many nights in one request. Their features bring
  them into `ListingPrices` and into `stayPriceLines`, and the port's contract says so.

## When to revisit

When a search must show a listing's price for the stay asked, the terms move from `IListingPricing` into the search's read, as ADR 15 anticipates.
When the two ways of reading each other cost more than they clarify, Listings keeps the terms Pricing announces in an integration event
(`PricesChanged`) instead of reading them, and the domain map says so.
