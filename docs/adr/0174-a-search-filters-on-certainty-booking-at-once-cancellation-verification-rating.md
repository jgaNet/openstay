# 174. A search filters on certainty: booking at once, cancellation, verification, rating

Date: 2026-12-18. **Accepted**, by the maintainer: of the searches proposed, the quick filters, made with what a listing already
answers. Saved searches were proposed too and declined.

## Context

A traveller who wants certainty asks for a place they can book now, cancel without losing much, that was checked and that others
liked. A search already answered each listing's booking mode, cancellation policy, verification (feature 70) and rating (ADR 61),
and filtered on none of them: the traveller read every card.

## Decision

- **Four filters of `GET /listings`**, Booking's, read by the `Search` value object like the others, each only removing listings
  and never reordering them (ADR 64):
  - `instant=true`: only the listings booked at once, with no request for the host to accept;
  - `cancellation=flexible|moderate`: the strictest policy kept, from flexible to strict; `strict` keeps them all and is no filter,
    so it is refused (`UnknownCancellationFilter`);
  - `verified=true`: only the listings an administrator verified;
  - `minRating`: the lowest overall rating kept, from 1 to 5. A listing with no published review has no rating and is left out:
    a filter on rating is a request for listings others rated.
- **Booking applies them** to the terms and the ratings it already reads (`IListingTerms`, `IListingRatings`); no port changes.
  Each value outside its list is refused by its own rule (`InvalidInstantFilter`, `InvalidVerifiedFilter`, `InvalidMinRating`).
- **The assistant** passes them through `search_accommodations`, `search_places`, `search_flexible_dates` and `plan_road_trip`.
- **The site** shows them among the filters (three chips and a select of 4 or 4.5 and up), keeps them in the address, and leaves a
  hotel's rooms out of a search that asks one, as for the other filters only homes answer.

## Consequences

- A new listing, unrated, is not found by a search with `minRating`; it is with the others.
- A hotel's rooms are not filtered by these: their establishment answers none of them yet.
