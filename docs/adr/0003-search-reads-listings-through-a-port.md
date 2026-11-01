# 3. Search reads the published listings through a port Booking owns

## Context

Search is Booking's (ADR 1). It needs the published listings of a city and the order they are found in, and
only Listings knows those. The dependency table lets a context's Infrastructure read another context's
Domain (its ports and read models), but not its Application. The listings' read side (`IListingQueries`,
`ListingView`) lives in Listings' Application, so Booking cannot import it.

## Decision

- **Listings declares a read port in its own Domain**, `IPublishedListingQueries`, with the `PublishedListing`
  it returns. Its SQLite read adapter implements it, and its wiring file exports that adapter as
  `publishedListingQueries`: the one thing another context is given.
- **Booking owns the port it asks through**, `IListingTerms` (in its Application), in its own words, and
  `SearchListings` asks it. Its adapter `ListingsTerms` (in Booking's Infrastructure) implements the port over
  Listings' read port and translates. That file is the only one that imports Listings, so the link
  Listings → Booking is carried by one file, and its contract is `ListingTerms`.
- **The order is stated on both ports** and kept where the rows are read: the query orders by the lowest
  nightly price, then the first publication, then the id. `ListingsTerms` does not sort. The order is proved
  by Listings' `SqliteListingQueries.spec.ts` (the contract) and `ListingsTerms.spec.ts` (the translation keeps it).
- **The city is matched whatever its case in code**, not in SQL: SQLite folds only ASCII case, and a city
  is written in any alphabet. The query first keeps the published listings that take the guests, then folds
  both sides with NFC and `toLocaleLowerCase`.
- **The relationship Listings → Booking is no longer planned** in the context map, since the code carries it.
- **A search that makes no sense is refused by the value object** (`StaySearch`), with the rule's name; the
  route's schema checks only the types. The refusal answers 400.

## Consequences

- No context is added and the dependency table does not change; the building blocks and the shared kernel are
  untouched.
- The nights check is not made yet: no calendar blocks or books a night. When the calendar arrives, its check
  goes in `SearchListingsQueryHandler`, through a port Booking owns, and no listing is found for a stay it
  cannot give.
- Booking's search reads Listings' rows through a query that scans the published listings of enough capacity.
  That is fine at the pilot's size.

## When to revisit

When the calendar lands (the nights check), when a second context needs the same read side (then it is a
published integration event or a shared read model, decided in a storm), or when the city scan grows with the
number of listings (then keep a folded city column in the listings' table).
