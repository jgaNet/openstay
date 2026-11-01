# 13. Search filters narrow the listings at the port, and the amenity list is shared

## Context

Request 12 narrows a search by the highest nightly price, by amenities, and by pets. Search is Booking's (ADR 1)
and it reads the published listings through `ListingTerms`, a port Booking owns and an adapter over Listings'
read side answers (ADR 3). Two facts had to be placed:

- **The amenities a place may offer are a list the product fixes** (request 11). A filter names some of them, and
  a filter that names one outside the list is refused. Booking's Domain may not import Listings, and a list copied
  into Booking would be a second copy of the vocabulary that drifts from the first.
- **Pets are a house rule** of a listing (request 11), and the nightly price is a column of the listings' table.
  Both are Listings' facts; Booking learns them only through its port.

The storm (`conventions/storms/search-filters.yaml`) decided that the filters run in the search Booking serves,
through `ListingTerms`, which answers the listings that pass them, in the order the search keeps.

## Decision

- **The amenity list moves to the shared kernel** (`src/SharedKernel/Domain/Amenities.ts`): `AMENITIES`,
  `AmenityName`, and `isAmenityName`. It is the vocabulary both Listings (which declares amenities) and Booking
  (which filters by them) agree on, the same kind of thing as the roles. Listings' `Amenities` value object keeps
  its rules and imports the list.
- **Booking owns the filters' shape and their refusals.** `SearchFilters` (Booking's Domain) reads the three values
  as the request sent them, text on the wire: a highest price that is a whole number of cents from 0 up, amenities
  separated by commas, each of the list, and `pets` of `true` or `false`. A value that is absent or blank is no
  filter. A refusal is a failed Result with its rule's name (`MaxPriceInvalid`, `AmenityFilterUnknown`,
  `PetsFilterInvalid`), answered as 400 by the controller, and it is refused before the port is asked.
- **The port answers the listings that pass the filters.** `IListingTerms.publishedIn(city, guests, filters)` takes
  Booking's `ListingFilters`, and Listings' `IPublishedListingQueries.publishedIn` takes its own
  `PublishedListingFilters`, in the same shape. Filters only remove listings: the order is the one the port
  already states, and nothing sorts. The price and the pets are filtered by the query; the amenities are checked
  on each listing's list, read in code next to the city.
- **No context is added and no relationship is.** The link Listings → Booking is the one already declared and
  carried by `ListingsTerms`; its contract `ListingTerms` now carries the filters on the way in.

## Consequences

- The shared kernel now holds a second thing besides the roles and the email: the amenity list. It is a list of
  names, not a behaviour, and it changes only with the product's list.
- A search with no filter asks the port exactly as before, with the no-filter value. The calendar's check and the
  stay limits are unchanged.
- Amenities are checked in code rather than in SQL, as the city is. That is fine at the pilot's size; when the
  listings grow, the amenities become a table of their own, and the price and pets remain in the query.

## When to revisit

When the amenity list is no longer one list for the whole product (per region, per host), the vocabulary is no
longer the shared kernel's. When the listings are too many to scan for the amenities, they become rows of a table
the query joins.
