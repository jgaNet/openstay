# 64. A search is sorted by rating when it asks, in Booking's search over the rating port, and says which order it is in

## Context

Request 62 (`conventions/storms/sort-by-rating.yaml`): a traveller may ask for the best-reviewed places first, and must be able to tell
which order a search is in. A search (`GET /v1/listings`) may give `sort=rating`; without `sort`, or with `sort=default`, it keeps the
order it has always had; any other value is a search that makes no sense and is a `400`. The rating order is the highest
`rating.overall` first, then the listings with no published review (`rating: null`), and within a tie, and among the unrated, the order
the search gives without `sort`. Every answer carries the header `X-Order` (`rating` or `default`).

The storm decided the two hot spots before the code: Booking's search sorts, with the rating from its port over Reviews' read model
(ADR 61), and the feature adds nothing to the wall. So no context and no relationship between contexts is new: this record keeps the
decisions the code makes that the storm does not name. It amends ADR 61, which says the search "never sorts": the port's order is still
the default, and the search now sorts only when it is asked to.

## Decision

- **The sort is a value of the search, validated in the domain.** `Search` carries a `sort` of `default` or `rating`, read from
  `sort` (not given is `default`). Any other value is refused with `UnknownSort`, as a `400` that names the rule. The transport checks
  `sort` for its shape only, text, as it checks every parameter: which values are allowed is the domain's to refuse (API-BODY-SHAPE).
- **The order is one function of the listings and their ratings, in Booking's handler.** `byRating` sorts by `overall`, highest first,
  with the unrated last. It is a stable sort, so listings with the same overall, and the unrated among themselves, keep the order the
  port gives. It runs after the listings are found and rated, so it never finds other listings: the city, the area, the dates, the guests
  and the filters apply before it, as they did.
- **The handler answers the order it used.** `SearchListingsQueryHandler` returns `{ listings, order }` (`SearchAnswer`), so the order
  the answer is in is the one the handler decided, not one the controller reads again from the query. The controller sets the
  `X-Order` header from it and returns the listings, so the body stays the array request 3 describes.
- **Ratings are read on each search.** The rating is computed by Reviews' read side as of the day asked (ADR 61), so a review published
  changes the order of the next search, and nothing about the order is stored.

## Consequences

- The default order is unchanged: a search without `sort`, or with `sort=default`, answers the port's order with `X-Order: default`.
- The search's query gains `sort`, and its `200` answer declares the `X-Order` header; the listings' fields are unchanged.
- Sorting is done in memory over the listings a search finds, which the search already holds; it adds no query and no index.
- ADR 61's "never sorts" describes the port's order, which is still the default; this record is the place the search's own order is
  decided.
