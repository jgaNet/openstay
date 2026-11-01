# 4. Booking searches the listings through a port it owns, and Listings' read model is public

## Context

Feature 3 (search) is stormed in `conventions/storms/search.yaml`. A traveller names a city and may give the dates
of a stay and the guests; the search finds the published listings of that city that take the guests, in one stated
order, and keeps those that can give every night of the stay. Decision 1 put search in Booking, since only Booking
knows which nights a listing can give, and declared the relationship Listings → Booking (`ListingTerms`) `planned`.

The read the search needs is Listings' (the published listings, their prices, their first publication), and
Booking may read another context only through its Infrastructure's view of that context's Domain: the table
(`conventions/architecture.yaml`) lets an Infrastructure import `others.Domain` and nothing of another context's
Application. Listings' read-model port `IListingQueries` and its `ListingView` sat in Listings' Application, which
Booking's Infrastructure could not reach. This is the same situation as ADR 3 for Accounts.

## Decision

- **Search is Booking's.** Booking owns the `SearchListings` query and the `Search` value object (`Domain/Search`),
  which validates a search as a whole: a city, the dates given both or neither and at least one night apart, and at
  least one guest (1 when none is given). A search that makes no sense is a failed Result, a 400 that names the rule.
- **Booking owns the port it asks: `IListingTerms` in `Application/Ports`.** Its contract is the order and the
  filter: the published listings of the city, whatever its case, that take the guests, cheapest nightly price first,
  then the listing first published, then by id. The handler never sorts; the adapter keeps the order it is given.
- **The answer is an adapter in Booking's Infrastructure, `ListingsTerms`,** over Listings' read model. The order is
  Listings' query's (`ORDER BY nightly_price, first_published_at, id`), tested against SQLite in Listings.
- **Listings' read model moves to its Domain** (`Domain/Listing/Ports/IListingQueries.ts`, `Domain/Listing/ListingReadModels.ts`),
  as Accounts' did in ADR 3. It gains one query, `findPublishedInCity(city, guests)`. Listings' handlers and adapters
  keep their behaviour; only their imports move.
- **Calendars are a port of Booking's too, `IListingCalendars`,** asked only when the search gives dates. No calendar
  holds a night yet (blocking and booking come in later features), so the adapter `OpenCalendars` answers that every
  night is free. The calendar feature replaces that adapter with the aggregate that keeps the nights.
- **The relationship Listings → Booking is declared as carried** (its `planned` flag is removed): the code carries it,
  over an owned port, with the contract `ListingTerms`. The composition root builds `ListingsTerms` from Listings'
  read model and gives it to Booking's wiring, which imports nothing of Listings.

## Consequences

- `GET /v1/listings` is served by Booking, under the `/listings` prefix that Listings also serves (its routes are
  `POST /`, `/mine` and `/:id`; the collection's read is free).
- Listings' read model is now a public read of Listings' Domain. What `ListingView` and `findPublishedInCity` expose is
  the contract to keep stable: a change to either is a change to what Booking reads.
- The city is matched in JavaScript, not in SQL, so that its case folds beyond ASCII. A search reads every published
  listing of enough capacity; that is right for the pilot and is the first thing to change when the listings grow.
- Until the calendar feature, every listing gives every night. A search with dates and no blocked nights returns the
  same listings as one without.

## When to revisit

When listings grow beyond a city-sized read, the city and the guests move into an index or a query of their own. When
the calendar feature arrives, `OpenCalendars` is replaced by the calendar aggregate; the search does not change.
