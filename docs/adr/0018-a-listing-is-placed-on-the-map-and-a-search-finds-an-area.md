# 18. A listing is placed on the map by its host, and a search finds the listings inside an area through ListingTerms

## Context

Feature 14 (`conventions/storms/map-search.yaml`) lets a traveller look at a map: a host places a listing by its latitude
and longitude, and a search gives an area, a box of four edges, instead of a city, or with one. The storm decided, before
the code, where each thing lives: the place is a `Location` value object on the listing, recorded as `ListingLocated`;
the area is a parameter of the search Booking serves, its edges inclusive; and `ListingTerms` answers the candidates
inside the box.

No new context and no new relationship were needed. The Listings → Booking link already carries `ListingTerms` (ADR 4,
ADR 5, ADR 6, ADR 15, ADR 16), and the search already reads the published listings through it. What is new is that the
port takes an area, and that the box is checked where it is decided: in Booking's search, for what a search asks, and
again in the query, for which listings are inside it.

## Decision

- **A listing has a location once its host places it, and none until then.** `Location` is a value object of Listings'
  Domain: a latitude from −90 to 90 and a longitude from −180 to 180, both finite numbers in degrees
  (`InvalidLatitude`, `InvalidLongitude`). `Listing.locate` places it at any time until the listing is archived, its
  host only, and records `ListingLocated`, which a later placing replaces. `LocateListing` is the command, and
  `PUT /v1/listings/:id/location` the route, answered 202: a range the domain refuses is the operation's ERROR; a body
  that is not a number of degrees is a 400 from the transport's shape (API-BODY-SHAPE). The read model, and so
  `GET /v1/listings/:id`, shows `location` as `{ latitude, longitude }`, or `null` until placed.
- **A search's area is four edges, all or none.** `south`, `west`, `north` and `east` in the query string. Booking's
  `SearchArea` checks them in its domain: a box with some of its edges and not all is refused (`PartialArea`), each
  latitude and longitude is checked against its range (`InvalidLatitude`, `InvalidLongitude`), the south is not above the
  north (`SouthAboveNorth`), and the west is not east of the east (`WestEastOfEast`). The edges are inclusive, and a box
  with equal edges is a line or a point, which is allowed.
- **A search names a city, an area or both.** `city` may be left out when an area is given. A blank city is no city; a
  search with neither is refused as `BlankCity`, whose message now names both. With both, the listings must be in the
  city and inside the box.
- **`ListingTerms` answers the listings inside the area, and the order is unchanged.** `IListingTerms.findPublished` and
  Listings' `IPublishedListings.findPublished` take the city and the area as optional criteria. The adapter checks the box
  in the query, with `latitude BETWEEN ? AND ?` and `longitude BETWEEN ? AND ?`, which are inclusive. A listing with no
  location has NULL coordinates, and NULL is never between two numbers, so a listing with no location is never found by
  an area. The order is still the port's, stated once: the lowest nightly price first, then the listing first published,
  then by id. The area only removes listings.
- **The read port is renamed for what it now takes.** `findPublishedInCity(city, guests, filter)` becomes
  `findPublished(criteria)`, because a search may name no city. Nothing else in the port changes.

## Consequences

- No context, and no relationship, is added or changed. `conventions/domain.yaml` keeps the Listings → Booking
  relationship, with its `why` extended to name the area, and Booking's language gains `Area`.
- A box whose west edge is east of its east edge is refused, so a box cannot cross the 180° meridian. A search near the
  date line gives two boxes, not one.
- Booking repeats the ranges of a latitude and a longitude, as it repeats the amenity list through Listings' domain only
  where it asks for it (ADR 16): a search's rule is Booking's, and Listings' rule is the place's. Both are checked, once
  each, where they are decided.
- The order of a search with an area is the order of the same search without one, with the listings outside the box taken
  out, as with the filters of ADR 16.
- A listing's location is read on the listing as it is now. A search answers listings as they are published today; a
  location is not a term that a quote or a booking freezes, since a stay does not depend on where a place is on the map.

## When to revisit

When a search must cross the 180° meridian, the box becomes a value that Listings and Booking both read, and the storm for
it is written first. When a search must be sorted by the distance from a point, the port's order becomes a parameter, as
ADR 16 names for any new sort.
