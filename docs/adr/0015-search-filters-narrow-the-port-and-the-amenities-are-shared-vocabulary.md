# 15. A search's filters narrow the port's answer, and the amenities are shared vocabulary

## Context

Request 12 (search filters, `conventions/storms/search-filters.yaml`) lets a traveller narrow a search by a highest
nightly price, the amenities a place must have, and whether it takes pets. Feature 3 (ADR 4) already answers a search
in Booking, which asks Listings for the published listings of a city through `ListingTerms`, in one stated order.
The storm decided that the filters are parameters of that search, that they run in the port's answer, and that a
filter that makes no sense is a 400 of the query. It did not say where the list of amenities is kept.

Two things were needed. Booking must refuse an amenity outside the list in its own `Search`, so Booking must be able
to read the list; and it must not keep a second copy of it, which would drift from the one Listings uses for what a
host declares (request 11, ADR 14: the terms of a listing are Listings').

## Decision

- **The filters are a value of the search, validated by `Search`.** `SearchFilters` holds a highest price in cents
  (`null` when none), the amenities named (every one of them must be on the list; a name repeated is read once), and
  whether pets are required. Each refusal is one exception, so a client can act on each: `InvalidMaxPrice` (not a
  whole number of cents, or below 0), `UnknownFilterAmenity` (an amenity outside the list, or an empty one between
  commas), `InvalidPets` (neither `true` nor `false`). A parameter that is not given filters nothing; a parameter
  given empty is refused, not read as no filter.
- **The port takes the filters and answers the listings that pass them.** `IListingTerms.findPublishedInCity` gains a
  `SearchFilters` argument. Its contract says the filters remove listings and never reorder them: the order is still
  the one ADR 4 states (cheapest nightly price, then first published, then id), and the search never sorts.
- **Listings answers the filters in its read model.** `IListingQueries.findPublishedInCity` gains a `ListingFilters`
  argument, which is Listings' own words. The price and the pets flag are filtered in SQL, where the columns are; the
  amenities are read from their JSON column and filtered with the city, in JavaScript. The adapter `ListingsTerms`
  maps Booking's filters across and sorts nothing.
- **The amenity list is shared vocabulary, in `SharedKernel/Domain/Amenities.ts`.** `AMENITIES` and `AmenityName` move
  there from Listings. The kernel holds what every context agrees on, as it already holds the Email and the Roles; the list is a
  vocabulary, not a rule, so both Listings (which keeps the amenities a host declares, through its `Amenities` value
  object) and Booking (which refuses the names it does not know) read the same constant. Nothing else moves: the value
  object, its exceptions and the aggregate's rules stay in Listings, as the storm for amenities decided.
- **The context map is unchanged.** The relationship Listings → Booking is the one already carried by `ListingTerms`
  (ADR 4); the filters are a parameter of it. Booking still imports nothing of Listings but its read model's Domain,
  through its Infrastructure, as before.

## Consequences

- `GET /v1/listings` takes `maxPrice`, `amenities` and `pets`, all text in the query string. The body and query
  schemas check their shape only; the values are refused by the domain, as a 400 that names the rule.
- A search with filters asks Listings with the same SQL index as a search without them, plus two conditions. The city
  and the amenities are still matched in JavaScript; that is the cost ADR 4 already accepted for the city's case.
- The shared kernel now holds a list that changes with the business (an amenity added to the list is a change to
  the kernel and to every context that reads it). That is deliberate: the list is one thing, read by two contexts.
- The amenity names are the contract a client sends: `wifi`, `kitchen`, and so on, as request 11 lists them.

## When to revisit

When the filters grow beyond these three (a range of prices, a minimum capacity, a rating), each becomes a field of
`SearchFilters` and of `ListingFilters`, with its own refusal, and the port's contract says what it removes. When the
listings grow beyond a city-sized read, the filters move into the query itself, as ADR 4 already anticipates.
