# 224. A stay is booked for open accounts only, read under their lock, which closing an account takes too

Date: 2026-12-23. **Accepted**, by the maintainer, who chose closing an account against a booking for the hardening plan's PR 20
(« Fermeture vs réservation »).

## Context

An account closes only with no stay to come, as traveller or as host (ADR 52): `CloseAccount` asks Booking whether one is, and the
account decides. A booking read nothing of its traveller's or its host's account. Two orders let a stay be made for a closed account
(I12 in the write-lock inventory):

- **one after the other**, under either way of locking: the closing commits, then a booking asked by a session the closing has not yet
  refused, or for a listing its reaction has not yet archived, is made for an account that is gone;
- **side by side**, with locks on resources (ADR 217): the closing reads no stay to come while a booking, not yet committed, is being
  made; both commit.

## Decision

- **`BookStay` asks whether its traveller and its host are open**, through a port Booking owns (`IOpenAccounts`), answered from
  Accounts' read model: an account's view is there while it is open, gone once it is closed. A stay for a closed account is refused as
  `AccountIsClosed`, and books nothing. `BookStay` is the only command that makes a booking; a request already made counts as a stay to
  come, so accepting it or changing its dates needs nothing more.
- **Both sides take the account's lock, `account-open:<account>`**, in their transaction (ADR 217): the booking before it reads the
  accounts, both in one order, after the host's suspension and before the calendar; the closing when it asks whether a stay is to come.
  A booking that comes second waits for the closing and reads the account closed; a closing that comes second waits for the booking and
  finds its stay.
- The routes, the tools and the answers are unchanged, but for the new refusal.

## Consequences

- No stay is made for a closed account, in either way of locking. The I12 line that said closing an account was held in neither way is
  struck from the inventory.
- Bookings of one host already waited for each other on the host's suspension lock (ADR 214); the account's lock adds no wait between
  them, and a traveller's own bookings wait for each other as they already did on their stays (I1).
- The tests: the lock spec, one order and then the other and two accounts side by side, which fails without the closing's lock; and
  `BookStay` refusing a closed traveller and a closed host.
