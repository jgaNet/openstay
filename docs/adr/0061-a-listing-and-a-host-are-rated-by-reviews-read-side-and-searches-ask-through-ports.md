# 61. A listing and a host are rated from the published reviews by Reviews' read side; Listings and Booking ask through ports they own

## Context

Request 59 (`conventions/storms/ratings.yaml`): a traveller comparing listings reads a rating before the reviews. A listing shows its
rating, and each listing a search finds shows it too; a host shows one over all the listings they host. The ratings come from the
published reviews of the stays (ADR 59, ADR 60), and from nothing else: a review its author alone may read yet counts for nothing, and
a host's review of a guest rates the guest, so it counts for no listing and no host.

The storm's hot spot was decided before the code: the rating is computed by Reviews' read side from the published reviews, and
Listings and Booking's search ask for it through ports they own, answered from that read model. This record keeps the decisions the
code then makes that the storm does not name.

## Decision

- **Reviews computes the ratings.** `Rating.ts` in Reviews' Domain holds the rule: each criterion's average over the published
  traveller's reviews, rounded half up to one decimal in exact integer arithmetic (4.25 is 4.3); the overall is the average of those
  three rounded averages, rounded the same way; the count is the number of reviews. A listing with none has no rating; a host with none
  has `overall: null` and `count: 0`. The host's rating is the same rule over all the reviews of all their listings together, not an
  average of the listings' ratings.
- **Publication is decided at the read, from the day asked.** A traveller's review counts once its stay's two reviews are published
  (`isPublished`, ADR 60): both written, or the window closed. Nothing runs on a timer, so a server started with a later
  `CLOCK_OFFSET_DAYS` shows a closed window at once, and a review written now is counted at once.
- **Listings and Booking each own a port.** Listings declares `IListingRatings` for the detail of a listing (`GET /v1/listings/{id}`),
  and Booking declares its own for the search (`GET /v1/listings`), each taking the listing ids and the day and answering a map of
  ratings by listing id. The adapters `RatingsOfListings` (one per context, in its Infrastructure) read Reviews' `IStayReviewQueries`
  and compute with Reviews' `ratingsOfListings`, so neither keeps a copy of the reviews. The search attaches each found listing's rating
  and never sorts: its order is the port's, as before.
- **Reviews gets a host's listings from Listings, and a host's existence from Accounts, through ports it owns.** The host rating
  (`GET /v1/hosts/{id}/rating`, `GetHostRating`) asks `IListingHosts.listingIdsOf` for every listing the host hosts in every state,
  answered from Listings' read model, and reads the published reviews of them. It asks `IAccounts.exists` whether the id is an account,
  answered from Accounts' read model, so an id no account has is a `404`; a host with no listing is `200` with `count: 0`. Anyone reads it.
- **The relationships are declared in the domain map before the code is merged.** `conventions/domain.yaml` declares Reviews → Listings
  and Reviews → Booking, each customer-supplier and anti-corruption layer, carried by the owned port `IListingRatings`. Reviews →
  Listings is new; Listings → Reviews and Accounts → Reviews already carry `IListingHosts`, and the new `listingIdsOf` and `IAccounts`
  ride on those links without a new relationship.
- **A rating is a view, not a stored fact.** Nothing about a rating is persisted: it is computed on each read, so the reviews are the
  only record. The read is one query per context over `stay_reviews` by listing, with no join across contexts.

## Consequences

- A listing's detail gains `rating` (`null` with no published review); the search's listings each gain `rating`. `GetMyListings` does
  not show ratings, as the request does not ask for them there.
- The host rating is one query on Reviews and one on Listings' read model per request, and scales with the host's listings' reviews;
  there is no index beyond `stay_reviews_by_listing`, which the pilot's size does not need.
- Listings' and Booking's adapters import Reviews' Domain read-model port and rating rule, as Listings' pricing adapter imports Pricing's;
  the dependency is the declared one, Reviews → Listings and Reviews → Booking.
