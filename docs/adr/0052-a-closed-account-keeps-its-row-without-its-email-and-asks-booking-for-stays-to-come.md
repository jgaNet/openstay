# 52. A closed account keeps its row without its email and password, and Accounts asks Booking for the stays to come

## Context

Request 50 (`conventions/storms/closing-an-account.yaml`) lets an account close itself. Its email and password go, so it can no
longer sign in and its email is free for a new account; its listings are archived; its holds and favourites are gone; its
bookings, payments, refunds, payouts and receipts stay, and say nothing about the person where they named them. Closing is
refused while the account has a stay to come, as traveller or as host. The storm decided the two hot spots: Accounts publishes
`AccountClosed`, and it asks Booking whether a stay is to come through a port it owns (`StaysToCome`).

The map already held the two reactions to `AccountClosed` (Accounts → Listings, Accounts → Booking) as planned. Booking → Accounts
already carried `TravellerBookings` (ADR 51), and gains `StaysToCome` on the same mechanism.

## Decision

- **The account keeps its row and its id; it loses its email and its password.** `email` and `password_hash` become nullable, and
  an account with no email is closed (`Account.close()` records `AccountClosed` and sets both to null). A `UNIQUE` column takes
  any number of nulls, so the email is free at once for a new account. The row is kept because the bookings, payments and
  receipts name the account by its id, and the money's record is kept (ADR 32, ADR 35).
- **A closed account is absent from the read models.** `findView` answers null for it, so a closed account is no host, no
  administrator and no contact (Booking's `ContactDetails` reads `findView` and so shows nothing); `findCredentials` finds no
  email, so signing in is refused with the same answer as any wrong email. The organisation members list leaves closed accounts out.
- **Closing is refused by the domain, on a fact the port answers.** `CloseAccount` asks `IStaysToCome` (owned by Accounts, answered
  by `StaysOfAccounts` over Booking's read model) whether a stay is to come for the caller, as traveller or as host; the aggregate
  decides with `close({ staysToCome })`, refusing when true. A stay to come is a booking that is confirmed, or requested and not yet
  expired, whose check-out is after today.
- **`AccountClosed` reaches the other contexts as an integration event**, through a policy on the domain event, the same as
  Booking's `BookingCancelled`. Listings archives the host's listings and forgets the traveller's favourites; Booking releases the
  traveller's running holds (`HoldReleased`, freeing their nights). Each reaction runs in its own transaction (EVENT-AFTER-COMMIT).
- **Links.** Accounts → Listings and Accounts → Booking, held as planned, are carried now; Booking → Accounts carries `StaysToCome`
  beside `TravellerBookings`.
- **The route is `POST /v1/accounts/me/close`**, answered 202 with the operation's id, like the other commands. A token issued before
  the closing is not revoked: tokens carry no revocation list, and a closed account's queries find nothing.

## Consequences

- A closed account's row is still there, with its id and its roles, so an old booking or receipt still resolves to an account
  that no longer has a name, and shows no contact.
- The database schema drops two `NOT NULL` constraints. A database created before this feature gets them dropped at start.
- A token of a closed account still verifies until it expires: an account can be closed while a signed-in client holds one.
  Revoking tokens on closing would make `authenticate` read Accounts on every request; it is not done here.

## When to revisit

When tokens must stop at once, `authenticate` reads whether the account is closed. When closing must also cancel the account's
bookings or hosted listings' bookings, that is a new decision: the storm refuses a closing while a stay is to come, so none is cancelled.
