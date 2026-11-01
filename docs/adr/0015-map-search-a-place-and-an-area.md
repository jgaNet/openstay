# 15. Map search: a place on the listing, an area on the search, the city optional

## Context

Request 14 lets a host place a listing on the map, and a traveller search an area as well as, or instead of, a city.
The storm (`conventions/storms/map-search.yaml`) decided the hot spot: the place is a value of the listing, the area is
a parameter of the search Booking serves, and the query answers the candidates in the box. It carries one link, the
existing owned port from Listings to Booking, so no context and no relationship is new.

Three facts had to be placed:

- **A listing's place is one value, not a list.** A host places a listing once and may move it; the search reads the
  one place it has. A listing with no place is never found by an area.
- **The search's city is optional.** Until now a search named a city, and `StaySearch` refused one without it. An area
  alone is a search too, so the city is no longer required, but a search with neither is still refused.
- **The box is checked where it is read.** Its edges are text on the wire, like the filters; the domain reads them and
  refuses what makes no sense, and the query tests the places against the four edges.

## Decision

- **`Location` is a value object of Listings' Domain.** A latitude is from -90 to 90 degrees and a longitude from -180
  to 180, both finite numbers. The listing holds one location or none; `locate()` replaces it, is refused for an
  archived listing, and records `ListingLocated`. It is saved as two nullable columns, both set or both null.
- **`LocateListing` is a command of Listings, one handler, behind `PUT /listings/{id}/location`.** The host of the
  listing calls it; a body of the wrong shape is refused by the transport, a coordinate out of range by the domain.
  `GET /listings/{id}` gains `location`, `{ latitude, longitude }` or `null`.
- **`SearchArea` is a value object of Booking's Domain, with its own range checks.** Its four edges come as text
  (`south`, `west`, `north`, `east`); a blank edge is no edge. Given none, there is no area and the search is by city
  as before. Given some and not all, `AreaEdgesIncomplete`. Given all, each must be a number within its range
  (`CoordinateNotANumber`, `CoordinateOutOfRange`), and the south not above the north nor the west east of the east
  (`AreaInverted`). The ranges are written again in Booking rather than shared: a shared kernel of two numbers is not
  worth a dependency between two contexts' domains.
- **`StaySearch` needs a city or an area.** Neither is `PlaceMissing`, replacing `CityMissing`. A city given with an
  area narrows by both.
- **The port takes the area and an optional city.** `IPublishedListingQueries.publishedIn` and Booking's `IListingTerms`
  take `city: string | undefined`, and the filters gain `area`. The query matches the box inclusively on both edges
  (`BETWEEN`), and a listing with no place never matches, since a NULL comparison is not true. The order is unchanged.
- **The search response is unchanged.** A found listing is still the same shape: the map is for the traveller who
  asks by area, and the place itself is read from `GET /listings/{id}`.

## Consequences

- The owned port Listings → Booking carries the area and an optional city, and nothing about places leaves Listings
  except through its read side.
- A search by area with no stay, or with a stay, is narrowed the same way: the stay's limits and calendar still apply
  after the box, in the search handler.
- A box that crosses the antimeridian (its west east of its east) is refused, not wrapped. A search across 180 degrees
  is for a later decision.
- The schema has no migration: the database is created with the new columns, as earlier features did.
