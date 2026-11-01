# 19. Seasonal prices live on the listing, and a quote sums each night's own price through ListingTerms

## Context

Feature 15 (`conventions/storms/seasonal-prices.yaml`) lets a host price ranges of nights apart from the listing's nightly
price. The storm decided where the seasons live (on the Listing) and how a quote reads them (`ListingTerms` answers the
price of each night asked for; the quote computes its lines in Booking and keeps what it read).

No new context and no new relationship: the Listings → Booking link already carries `ListingTerms` (ADR 4, 5, 6, 15, 16, 18).

## Decision

- **A season is a range of nights with a price.** `NightSpan` (Listings' Domain) is the range: from a date up to the night
  before another, 1 to 365 nights, real days written YYYY-MM-DD (`InvalidSeasonDate`, `NoNightInSeason`,
  `TooManyNightsInSeason`). Listings keeps its own range, as Booking keeps its `NightRange`: a Domain imports no other context.
- **`SeasonalPrices` is a value object of the listing**: separate ranges in date order, none shared. `set` cuts the nights of
  the new range out of the earlier seasons and adds it, so a later season replaces an earlier one on the nights they share
  only; `clear` cuts the nights out, which go back to the listing's nightly price. A price is a whole number of cents, at
  least 100 (`InvalidSeasonalPrice`). Every change gives a new value, so the invariant is one aggregate's.
- **`Listing.setSeasonalPrice` and `Listing.clearSeasonalPrices`** are the host's alone (`NotTheHost`), refused on an archived
  listing, and record `SeasonalPriceSet` and `SeasonalPricesCleared`. Clearing nights that had no season is allowed and still
  recorded. Commands `SetSeasonalPrice` and `ClearSeasonalPrices` answer 202 on `POST /v1/listings/:id/seasonal-prices` and
  `.../seasonal-prices/clear`; the body is refused by the transport for its shape only (API-BODY-SHAPE).
- **`GET /v1/listings/:id/prices?from=&to=`** is the query `GetNightlyPrices`: one `{ date, nightlyPrice }` per night in date
  order, for whoever sees the listing (as `GET /v1/listings/:id`); a range the domain refuses is a 400.
- **Storage**: a `seasonal_prices` JSON column on `listings`, `[]` by default, added to an older database at start-up. The
  version check of ADR 8 covers it with the rest of the listing.
- **`ListingTerms` answers the price of each night asked for.** `IListingTerms.findListing(id, nights?)` and Listings'
  `ITermsOfListings.findTerms(id, nights?)` take the nights, and the terms carry `nightPrices` in that order (none when none
  were asked). `QuoteStay` asks for the nights of the stay; the quote's "Nights" line is the sum of each night's own price
  (a night with no price of its own costs the nightly price), and the quote, frozen as before, keeps it. A booking is made from
  its quote, so it keeps the prices too.
- **Search is unchanged.** The highest-price filter and the order of a search still compare the listing's nightly price.

## Consequences

- Quotes given before a season is set or cleared keep their lines; only quotes given afterwards read the seasons.
- The tourist tax and the cleaning fee are not seasonal.
- A season in the past can be set; it prices nights nobody can book, and is harmless.
- All seasons are read and rewritten with the listing, which is fine for a host's seasons and would not be for thousands.

## When to revisit

When a search must price a stay (a total, or a filter on it), `findPublished` takes the stay's nights and the storm for it is
written first.
