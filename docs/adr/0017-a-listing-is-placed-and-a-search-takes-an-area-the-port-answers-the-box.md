# 17. A listing is placed by its host, and a search takes an area: the port answers the candidates in the box

## Context

Request 14 (map search, `conventions/storms/map-search.yaml`) lets a host place a listing on the map, and lets a
traveller search an area of the map instead of, or as well as, a city. The storm decided where the place and the area
live: the place is a `Location` value object on the listing (`ListingLocated`), and the area is a parameter of the
search Booking serves, its edges inclusive, checked by the query, with `ListingTerms` answering the candidates in the
box. It did not say what a search's area is in Booking's words, nor how the port's contract changes.

The context map does not change: the relationship Listings → Booking is the one ADR 4 declares, carried by
`ListingTerms`, and the area is one more parameter of it. No context is added.

## Decision

- **The place is Listings' value object.** `Location` holds a latitude from −90 to 90 and a longitude from −180 to 180,
  in degrees, both finite numbers; each refusal is one exception (`InvalidLatitude`, `InvalidLongitude`). A listing has
  no location (`null`) until its host places it. The host places or moves it at any time until the listing is archived,
  and the aggregate records `ListingLocated`. A stored place is validated again by `fromSnapshot`.
- **The area is Booking's search value.** `SearchArea` is a box of four edges in degrees: its south and north latitudes,
  its west and east longitudes. Booking validates it as a whole when the search is made: all four edges or none
  (`AreaEdgesPartial`), each in range or a refusal that names the edge (`InvalidCoordinate`), the south not above the
  north (`SouthAboveNorth`), the west not east of the east (`WestEastOfEast`). A search names a city, an area, or both;
  one that names neither is refused (`SearchNeedsCityOrArea`). A blank city is still refused (`SearchNeedsCity`).
- **The port answers the candidates in the place.** `IListingTerms.findPublished` takes a `SearchPlace` (a city or
  `null`, an area or `null`) in place of a city. The contract is the same order as before (ADR 4): cheapest first, then
  the first published, then id. The place and the filters only remove listings and never reorder them.
- **Listings checks the box in its query.** `IListingQueries.findPublished` takes a `ListingPlace` of its own words. The
  area is a SQL `BETWEEN` on the two columns, which is inclusive at both edges; a listing with no location is `NULL` there
  and is never found by an area. The city is matched as before, in JavaScript.
- **The read model carries the place.** `ListingView` gains `location`, `null` until placed, and `GET /v1/listings/{id}`
  shows it. The columns are added to an existing database with a migration, as the earlier columns were.

## Consequences

- `ListingTerms` changed its signature, and so did the Listings query port. Both are read by `SqliteListingQueries.spec`
  and `SearchListingsQueryHandler.spec`, which now assert the place; the contract tests of the adapter hold the order.
- The same range of degrees is validated in two contexts (Listings' `Location` and Booking's search). That is two
  copies of one rule in each context's own words, not one shared value: a listing's place is Listings' fact, and a
  search's box is Booking's question. The shared kernel does not hold them, because a range of degrees is not a
  vocabulary every context agrees on, only a rule two contexts happen to share.
- The area is inclusive at the edges and has no wrap at the antimeridian: a box whose west is east of its east is
  refused, so a search across ±180° is not possible in this version.
- The search's order is still the one stated in ADR 4; the area changes which listings are found, never their order.

## When to revisit

When a search must cross the antimeridian, the area becomes two boxes, and the port's contract says so. When the
listings grow beyond a city-sized read, the area moves into the query's index as ADR 4 anticipates for the city.
