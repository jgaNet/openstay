# 54. Closing an account removes it, and the contexts holding something of it forget it through AccountClosed

## Context

A person may leave OpenStay (feature 50, `conventions/storms/closing-an-account.yaml`). The account closes itself, and is refused while
a stay is to come: a booking confirmed or requested, as its traveller, whose check-out is after today, or as the host of a listing, on
a booking of that listing. Its email and password go, so it cannot sign in and its email is free. Its listings are archived; its holds
and favourites are gone. Its bookings, payments, refunds, payouts and receipts stay, and where they named the person they say nothing
about them. The product's owner decided the hot spots before any code: Accounts publishes `AccountClosed`, Listings and Booking react to
it in their own words, and Accounts asks Booking whether a stay is to come through a port it owns (`StaysToCome`).

The relationships were already declared in the context map as `planned` (features 49 and 50), so no new context and no new table is
needed for the reactions; the planned ones are now carried.

## Decision

- **Closing removes the account's row.** `CloseAccount` is a command of Accounts, answered `202` and read at its operation, for the
  signed-in account only. The aggregate's `close()` records `AccountClosed`; the repository deletes the row, with its email and password
  hash, at the version the account was read at, and a newer version is a `ConcurrencyConflictException`. An email that is gone is free for
  a new account, and a closed account's sign-in is refused exactly as an unknown email is, so nobody learns it had an account. The roles
  go with the row, so a closed account's token reads nothing that decides anything.
- **A closing is refused while a stay is to come, asked of Booking through a port Accounts owns.** `IStaysToCome` in Accounts' Application
  Ports, answered by `BookingAsStaysToCome` over Booking's `IStaysToComeRecords` read port, in Booking's Domain, which Booking answers from
  its own bookings: as traveller (`findByTraveller`) and as host (`findByHost`, new), a booking counting as its list shows it at the moment
  asked, so a request whose time is up does not. The check and the removal are two steps; a booking made between them is not seen, which
  the pilot accepts.
- **Accounts publishes `AccountClosed` in the shared kernel.** `AccountClosedIntegrationEvent` (`{ accountId }`) is the published word;
  a domain-event handler in Accounts (`PublishAccountClosedHandler`) turns the recorded `AccountClosed` into it after the commit, through the
  outbox like every fact.
- **Listings archives the host's listings and forgets the favourites.** `ForgetClosedAccountHandler` is the one reaction in Listings: it loads
  the account's listings that are not archived (`loadOfHost`), archives each through the aggregate's own `archive()`, and deletes the account's
  favourites (`forget`), in one transaction. The archiving records `ListingArchived` as any archiving does.
- **Booking releases the account's holds.** `ReleaseHoldsOfClosedAccountHandler` releases each running hold of the account and frees its
  nights in the calendar, as the traveller's own release does, recording `HoldReleased` through the hold, in one transaction.
- **Booking shows no contact of a closed account because there is none to show.** Booking reads the contact of an account through its
  contact port, which answers nothing for a removed account; a booking keeps no copy of it (ADR 10).
- **The context map carries the decision.** The two Accounts relationships of the storm are no longer `planned`; the Booking-to-Accounts
  relationship carries `StaysToCome` next to `TravellerBookings`. The check reads the contracts from the code.

## Consequences

- Accounts gains a command, a route, a domain event, a port, an adapter, and a domain-event handler; its repository gains `load` and
  `remove`. Booking gains a read port and its adapter, a host query, and one reaction. Listings gains one reaction, and its favourites gain
  `forget`. The wiring of Accounts takes Booking's stays read port, as it takes the export's read ports (ADR 53).
- No table is added and no column changes. The money's record is kept as it was: bookings, payments, refunds, payouts and receipts are not
  touched, and what names a closed account names an id that no longer signs in and has no contact.
- A closed host's organisations are not removed, and their membership rows stay: the storm does not decide them. Their listings are archived
  as any listing of the host is.
- A closed account's token is not revoked: it is signed and still verifies, but it reads no role, so it can act as nobody.

## When to revisit

When the product's owner decides a closed account's organisations pass to another owner or are removed, the membership and owner rows of
Accounts are decided by Accounts' own rule. When an account holds a great many listings or holds, the reactions page them through the same
ports. When a booking may be made while its traveller closes, the check and the removal move into one transaction across the contexts' tables,
which the pilot does not do.
