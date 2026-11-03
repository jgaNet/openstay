# 53. A traveller exports everything OpenStay holds about them, assembled by Accounts through its own ports

## Context

A traveller may ask for everything OpenStay holds about them (feature 49, `conventions/storms/traveller-export.yaml`): their account
without its password, their bookings with their history and conditions, their quotes, their holds, their favourites and their receipts.
The product's owner decided the question before any code: Accounts assembles it, through ports it owns over the read models of Booking,
Listings and Payments. The relationships were already declared in the context map as `planned` (feature 49 and 50), so no new
context is needed; they are carried now.

## Decision

- **`GET /v1/accounts/me/export` is a query of Accounts, for the signed-in account and nobody else.** It answers
  `200 { account, bookings, quotes, holds, favourites, receipts }`, and `401` without a session. `ExportMyData` is its handler.
- **Accounts asks each context through a port it owns, answered by an adapter over that context's read port.** Accounts' ports are
  `ITravellerBookings` (bookings, quotes and holds), `ITravellerFavourites` and `ITravellerReceipts`, in its Application layer. Each
  adapter lives in Accounts' Infrastructure, as Booking's `AccountsHosts` does, and translates into Accounts' words; the anti-corruption
  layer stays on the asking side.
- **Each of the three contexts exposes a read port in its Domain, which an Infrastructure adapter may read.** Booking declares
  `ITravellerBookingRecords` and answers it from its read ports, showing each booking as its list shows it at the moment asked (a request
  whose time is up included), with its history and conditions. Listings declares `IFavouriteRecords` and Payments `IReceiptRecords`, each
  implemented by the store that already answers the traveller's own list. No table, no event and no aggregate is added.
- **The wiring of Accounts is a factory the composition root calls** (`createAccountsModule`), as Pricing's is. Booking, Listings and
  Payments import Accounts' wiring for its roles, so Accounts cannot import theirs back without a cycle; the root gives it the three read
  ports. The wiring file takes the adapters' parameter types from its own Infrastructure, since a wiring file may import another context's
  wiring only.
- **What is shown is what the traveller's own screens show, and no more.** A booking carries no host's contact: a booking's list never shows
  one, and the export copies no field its schema does not name. The response serializer drops any other field, so a password, a contact
  or a column added later has no way out. `hostId` and the accounts in a history are the same ids the traveller's bookings already show.
- **The export is read at one moment.** A booking's status and a hold's running are read at the moment the request is made, as the
  traveller's own bookings and holds are read.

## Consequences

- Accounts gains a query, a route, four read models, three ports and three adapters. Booking, Listings and Payments each gain a Domain
  read port and export it from their wiring. No table, no migration, no integration event and no new context.
- Accounts is built by a factory, so the composition root gives it its ports; the routes and the module now take the one built module.
- The export reads Booking, Listings and Payments in sequence, one query each. Nothing is cached, so the export is never stale.
- Closing an account (feature 50) asks Booking, Listings and Payments through the same kind of port, and the relationships stay declared for it.

## When to revisit

When an account holds years of bookings or receipts, the export pages its lists and each context answers a page at a time. When the
product's owner decides a traveller may see a host's contact on a confirmed booking's export, the port gains the contact through
Booking's contact port, as its own booking view shows it (ADR 10).
