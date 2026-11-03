# 51. A traveller exports their data, and Accounts assembles it through ports it owns

## Context

Request 49 (`conventions/storms/traveller-export.yaml`) lets a signed-in account ask for everything OpenStay holds about it:
the account without its password, its bookings with their history and conditions, its quotes, its holds, its favourites and
its receipts. These are facts of Booking, Listings and Payments. The storm decided who assembles it: Accounts, through ports it
owns over those contexts' read models, declared as three links into Accounts (the same mechanism as ADR 26).

## Decision

- **A query of Accounts, `ExportMyData`, at `GET /v1/accounts/me/export`.** It is answered at once; the caller is the signed-in
  account, and every port is asked for the caller's id alone, so nothing about another traveller is read.
- **Three ports, owned by Accounts in its words:** `TravellerBookings` (bookings, each with its history and conditions; quotes;
  holds still running), `TravellerFavourites` and `TravellerReceipts`. Their adapters in Accounts' Infrastructure
  (`BookingsOfTravellers`, `FavouritesOfTravellers`, `ReceiptsOfTravellers`) read Booking's, Listings' and Payments' read models,
  which the composition root builds over the one database.
- **Links.** Booking → Accounts and Payments → Accounts, which the map held as planned, are carried now;
  Listings → Accounts, which carried `OrganisationListings`, also carries `TravellerFavourites`.
- **No host contact beyond the booking.** A booking carries the host's email only when the booking itself shows it
  (`contact`, request 9); the export copies what the booking's read model gives and reads nothing from Accounts about the host.
  A quote does not show who asked for it. The account is Accounts' read model, which has no password.
- **The body is loosely typed at the transport:** the items are those the read models give, each context's own shape.

## Consequences

- The export is as large as what a traveller holds; it is not paged. Booking's read model is read twice more per booking
  (history, conditions).
- A change to a context's read model reaches the export through its adapter, which is the place to keep stable.

## When to revisit

When closing an account (feature 50) needs to know whether a stay is to come, it reuses `TravellerBookings`. When exports grow
beyond what one answer carries, they become an asynchronous operation.
