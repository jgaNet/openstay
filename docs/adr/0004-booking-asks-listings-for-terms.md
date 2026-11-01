# 4. Booking answers a search, asking Listings for terms through a port it owns

## Context

Feature 3 (search) finds the published listings of a city that take the guests and can give every
night of the stay. What a listing is, and whether it is published, is Listings'; which nights it can
give is Booking's calendar (ADR 1). The storm decided both hot spots: Booking answers the search,
asking Listings through a port it owns (ListingTerms), and the order is kept on the port. The context
map declared the relationship Listings → Booking `planned`; this is the code that carries it.

## Decision

- **Booking answers `GET /v1/listings`.** Its query `SearchListings` is mounted under `/listings`,
  beside Listings' own routes, because the API names the collection the traveller searches, not the
  context that answers.
- **The criteria are Booking's domain.** `SearchCriteria` and `Stay` (in `Booking/Domain/Search`)
  refuse a search that makes no sense — `MissingCity`, `IncompleteStay`, `InvalidDate`, `EmptyStay`,
  `InvalidGuests` — answered `400` with that `type`. The query string is typed as text only; the
  application never coerces types, so the controller reads `guests` as a number and the domain refuses
  one that is not a whole number of at least 1.
- **The port is Booking's**: `IListingTerms.publishedIn(city, guests)`, in Booking's words. Its
  documentation states the order — the lowest nightly price first, then the first publication (kept
  through a suspension), then the id — and nobody re-sorts. The adapter `ListingsListingTerms`, in
  Booking's Infrastructure, reads Listings' read-model port (`IListingQueries.findPublishedIn`, added
  for it) and translates; the order is made by that read model in SQL, and held by its spec
  (`SqliteListingQueries.spec.ts`), since Booking's tests may not reach Listings' Infrastructure.
- **The wiring passes the read model**: Listings' `module.local.ts` exports `listingQueries`;
  Booking's wiring hands it to the adapter, as ADR 3 does for Accounts.
- **The calendar is Booking's own port**, `ICalendars.canGiveEvery(listingIds, nights)`, answered by
  `SqliteCalendars` over a `calendar_nights` table: a row is a night a listing cannot give. No feature
  writes it yet, so every night is free; blocking nights and booking them will.
- The relationship is no longer `planned` in `conventions/domain.yaml`.

## Consequences

- Booking depends on the shape of Listings' `ListingView`; a change to it breaks `ListingsListingTerms`,
  and only it. When quotes come, the same port grows the terms of one listing.
- The city matches whatever its ASCII case (SQLite's `NOCASE`); accented capitals are compared as
  written.
- A search reads the listings and then the calendars, outside any transaction: a night taken between the
  two reads may still be found, and the booking that follows is where it is refused.
