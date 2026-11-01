# 16. A search's filters are asked of Listings through ListingTerms, and the amenity list is refused by Listings' own domain

## Context

Feature 12 (`conventions/storms/search-filters.yaml`) lets a traveller narrow a search by the highest nightly price, the
amenities a place must have, and whether it takes pets. Filters only remove listings: what remains keeps the order the
search already has. ADR 15 anticipated this: when a search filters by amenity, "the search's port needs the amenities
too". The storm decided where the filters run before the code: in Booking's search, with the candidates asked through
`ListingTerms`, which answers the listings that pass them.

The architecture needed no new context and no new relationship. The Listings → Booking link already carries
`ListingTerms` (ADR 4, ADR 5, ADR 6, ADR 15), and the search already reads the published listings through it. What is
new is that the port takes the filters, and that it can refuse one: an amenity outside the list is a refusal, and a
port that only returns rows cannot say so.

## Decision

- **The filters are fields of the search, checked by Booking's domain.** `StaySearch` takes an optional highest nightly
  price in cents, which must be a whole number of 0 or more (`InvalidMaxPrice`), a list of amenities (none when not
  given, a name given twice counted once), and `pets`, which is `true`, `false` or absent (`InvalidPets` for any other
  value). A filter that makes no sense is refused in the domain, not by the transport's schema (API-BODY-SHAPE); the
  transport only reads the query string as text and splits the list of amenities.
- **`ListingTerms` answers the filtered listings, and may refuse.** `IListingTerms.findPublished` takes the city, the
  guests and the filters, and answers `IResult<FoundListing[]>`. The order is still the port's, stated once and kept by
  the adapter; the handler filters the candidates by the calendars and never sorts.
- **The amenity list is Listings' domain, and Booking does not copy it.** `ListingsAsTerms`, Booking's adapter, checks the
  amenities asked with `Amenities.create` from Listings' Domain, which the dependency table allows an Infrastructure to
  read. An amenity outside `AMENITIES`, which that check refuses, becomes Booking's `UnknownAmenity`, so the refusal is
  Booking's own and the list is still named once.
- **Listings answers the filtered rows.** `IPublishedListings.findPublishedInCity` takes a `PublishedFilter` (the highest
  price, the amenities every listing must have, and whether pets must be allowed) and keeps the same order. The SQLite
  adapter filters on the price in the query and on the amenities and the house rules in code, as it already filters on the
  city. Listings' port does not validate: its caller has already done so with Listings' own domain.
- **An empty price, an empty list of amenities and `pets=false` filter nothing.** An empty `maxPrice` is no maximum, so
  `maxPrice=` is the same as not giving it; `pets=false` is the same as not giving `pets`.

## Consequences

- No context, and no relationship, is added or changed. `conventions/domain.yaml` keeps the Listings → Booking
  relationship, with its `why` extended to name the filters a search narrows by.
- A listing with no amenities is found by a search that names none, and by none that names one; a listing whose house
  rules forbid pets is found by a search that does not ask for pets, and by none that does.
- The filter is read on the listing as it is now. A quote and a booking keep the terms they were made under (ADR 15); a
  search answers the listings as they are published today.
- The order of a search with filters is the order of the same search without them, with the listings that do not pass
  taken out.

## When to revisit

When a filter needs a rule the listing does not state as a flag, a value or a list, the port's filter becomes a value of
Listings' domain with its own factory. When a search needs to be sorted by something other than the price, the port's
order becomes a parameter, and the storm for it is written first.
