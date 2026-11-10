# 60. The host reviews the guest in Reviews; the two reviews of a stay are one aggregate per booking, published together

## Context

Request 58 (`conventions/storms/guest-reviews.yaml`): the listing's host, or a manager of its organisation, reviews the traveller of a
stay that took place, with a `rating` from 1 to 5 and a comment of 20 to 2,000 characters, in the same window as the traveller's review
(ADR 59). Neither side sees the other's review before writing its own: the two reviews of a stay are published together, when the second
is written or the window closes, whichever comes first. A traveller's published guest reviews are read by any signed-in account.

ADR 59 kept the traveller's review as a `StayReviews` aggregate of its own, published when the window closed. This decision changes that
publication rule, and gives the aggregate both reviews.

## Decision

- **The `StayReviews` aggregate is kept per booking and holds both reviews** (the storm's first hot spot). Its two parts, the traveller's
  review and the guest review, are each written once; a part is never changed. The aggregate is opened empty for a booking, when its first
  review is written, and is saved at version 0 by an insert or at version n by an update of that version, so a second writer who read the
  same version conflicts and the handler re-reads and re-decides (CONC-OPTIMISTIC). Each review gets its own id, generated in the
  behaviour that writes it; the id a client was answered is the one its record keeps.
- **Publication is a rule of the read, not a fact of its own.** A stay's two reviews are published on a day when both are written, or
  when the day is after the window's close (`isPublished` in `ReviewWindow.ts`). A review is shown to anyone who reads the booking, a
  listing or a traveller only when it is published; its author always reads their own, on the booking. This replaces ADR 59's rule that
  the traveller's review waits for the window alone. Nothing runs on a timer: the read answers from the day asked, as ADR 59 chose.
- **Reviews decides who may write the guest review, and asks Listings through a port it owns.** `IListingHosts` (Reviews' Application
  layer) answers, for a listing and an account, whose listing it is and whether the account manages the organisation it is in (its owner
  or a manager). The adapter `ListingsHosts` reads Listings' and Accounts' read models, as Messaging's and Pricing's do. Only the listing's
  host, or a manager of its organisation, writes the guest review; the traveller writes the stay review, as before. A booking the caller
  cannot read is a not-found, as before.
- **The relationships Listings → Reviews and Accounts → Reviews are declared in the domain map** (`conventions/domain.yaml`):
  customer-supplier and anti-corruption layer, each carried by the owned port `IListingHosts` (contract `ListingHosts`). The adapter
  reads Listings' read model for whose listing it is, and Accounts' for what the account is to the organisation the listing is in; the
  check reads both links from the code, so both are declared, as ADR 59 declared Booking → Reviews.
- **The persistence is one row per booking** (`stay_reviews`, unique on the booking), holding the traveller's review and the guest
  review in nullable columns beside the stay's listing, traveller and check-out, with the version. A stay that was reviewed under
  request 57's one-row-per-review shape is not carried over: the pilot's database is rebuilt, as the schemas are declared with
  `CREATE TABLE IF NOT EXISTS`.

## Consequences

- The reads: `GET /v1/bookings/{id}/reviews` answers `{ traveller, host }`, each `null` when there is none or the caller may not read it
  yet; `GET /v1/listings/{id}/reviews` lists the published traveller reviews of a listing; `GET /v1/accounts/{id}/guest-reviews` lists the
  published guest reviews of a traveller, the most recently written first.
- Reviews still reads Booking's facts only through `IStays`, and Listings' and Accounts' facts only through `IListingHosts`.
- Two writers of the same review at once, to two servers, give one review: the second insert or update conflicts, the base handler re-reads,
  and the refusal is `GuestAlreadyReviewed` or `StayAlreadyReviewed`.
- The publication is not an event: a reader of a stay's reviews (a notice, a ranking) would need it as one. Revisit then, as ADR 59 says.
