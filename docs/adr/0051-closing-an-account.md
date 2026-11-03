# 51. Closing an account: Accounts asks Booking whether a stay is to come, and forgets its own email and password

## Context

Feature 50 (`conventions/storms/closing-an-account.yaml`) lets a person leave OpenStay. An account closes itself. It is refused
while the account has a stay to come: a booking requested or confirmed, as traveller, whose check-out is after today, or, as
host, such a booking on a listing it hosts. What goes is the email and the password (the account can no longer sign in, and its
email is free for a new account), its listings (archived), and its holds and favourites. What stays is the money's record and
the bookings, which name the person no longer: a closed account's contact is never shown.

The storm decided its two hot spots before the run: Accounts publishes `AccountClosed`, Listings and Booking react to it, and
Accounts asks Booking through a port it owns (`StaysToCome`). The two integration-event links (`Accounts → Listings`, `Accounts →
Booking`) were declared `planned` in `conventions/domain.yaml` before this code existed, and the `Booking → Accounts` link gained
its contract. No context is new.

## Decision

- **`CloseAccount`, a command of Accounts, at `POST /accounts/me/close`.** A signed-in account closes itself; the caller is the
  only account it can close, and an anonymous call is a 401. It answers `204` once closed, and a refusal is `422` named by its
  exception (`AccountHasStaysToCome`, or `AccountAlreadyClosed` for an account that already closed).
- **The check is a port Accounts owns, `IStaysToCome`, answered by Booking's read side.** `BookingStaysToCome` (Accounts'
  Infrastructure) adapts `IStaysToComeQueries` (Booking's Domain), which `PostgresStaysToComeQueries` answers from committed rows:
  a booking as traveller or as host, requested (and not yet expired) or confirmed, whose check-out is after today. The
  adapter is composed at the composition root (`src/Bootstrap/Fastify/accountsPorts.ts`), as ADR 0050 composed the traveller
  export's adapters, for the same reason: Booking imports Accounts' wiring, so Accounts' wiring cannot import Booking's.
- **A closed account keeps its row and loses its email and password.** `Account.close()` forgets both, keeps its id, roles and
  version, records `AccountClosed`, and refuses a second close. The schema's `email` and `password_hash` become nullable, which
  PostgreSQL's unique constraint allows for many rows, so the email is free again; `closed_at` says when. Sign-in finds no account
  for a closed email, and refuses it as it refuses an unknown one. A closed account is read as absent by `GET /accounts/me` and
  by the contact the other contexts read, which is therefore never shown again.
- **Accounts publishes the fact in the published language.** `AccountClosedHandler` (a domain-event policy) publishes
  `AccountClosedIntegrationEvent` (`SharedKernel/Application/IntegrationEvents/AccountsIntegrationEvents.ts`), and nothing else.
- **Listings archives its listings and forgets its favourites, in one transaction.** `AccountClosedIntegrationEventHandler` archives
  each listing the account hosts that is not archived (each records `ListingArchived`), and deletes the account's favourite list.
  A list that is forgotten is no business fact, so it records nothing.
- **Booking releases the account's running holds, and frees their nights, in one transaction.** Its
  `AccountClosedIntegrationEventHandler` releases each hold running now (each records `HoldReleased`) and frees the nights
  it held in the calendars.

## Consequences

- A closed account's bookings keep their money and their dates; they show the closed account no contact, because its email is
  gone. A host's view of a booking from a closed traveller shows no email: the single booking's contact rule applies unchanged.
- The schema changes in place: `accounts.email` and `accounts.password_hash` lose their `NOT NULL`, and `accounts.closed_at` is
  added, with `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` and `DROP NOT NULL`, which apply to a database already created.
- **An open question for the product, not decided here:** a token issued before the account closed is still a valid bearer token
  (tokens carry no expiry, and `requireSignedIn` asks only who the token names). Such a token cannot sign in again and reads no
  account, but a command that needs only a signed-in caller would still answer for the closed account. Refusing it means checking
  the account's state on each signed-in request, or expiring tokens; both change the authentication shape, so they are a decision
  of their own.
- A closed account that owns an organisation is not handled by this feature: the organisation and its members are Accounts' and
  stay as they were. The storm did not decide it.
