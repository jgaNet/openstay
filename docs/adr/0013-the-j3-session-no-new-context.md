# 13. The second series of features needs no new context

## Context

Fifteen more requests were decided with the product's owner on 2026-11-01, before any of them was written (requests 11 to 25: amenities and house rules, search filters, favourites, the map, seasons, discounts, the booking window, arrival days, changing dates, holds, a host's dashboard, changing several calendars at once, organisations, collaborators, and the conditions as accepted). Each comes with its storm, in `conventions/storms/`, given with the request.

## Decision

- **No new context.** Every term the requests bring belongs to a context that already speaks its language: the terms of a listing are Listings'; holds, changes of dates, the dashboard and the conditions are Booking's; organisations and their members are Accounts'.
- **Organisations and members live in Accounts.** An organisation is a set of accounts and what each may do. *Role* already means traveller or host there, so a member's role is its *permission* (`manager` or `viewer`) inside the model; the API keeps the request's word.
- **Who may act on a listing is decided where the listing or the booking is:** Listings for the listing, Booking for its bookings, each through a port it owns (`Collaborators`), answered over Accounts' read model. `ListingTerms` carries the listing's organisation.
- **`ListingTerms` answers a listing's terms for a range of nights:** each night's price, the discounts, the window, the arrival days and the house rules. The quote still computes its lines in Booking, and keeps what it read.
- **The context map is unchanged,** apart from the language above, in `conventions/domain.yaml`.

## Consequences

Changing several calendars at once (request 22) saves several aggregates in one transaction, on purpose, so that it is all or nothing; its storm says why. Three holds at most per traveller is a count then a write, and two holds made by one traveller at the same instant may both pass; the owner accepted that window.

## When to revisit

When organisations grow beyond who may act (billing, invitations): they are then a context of their own, and the move is recorded here.
