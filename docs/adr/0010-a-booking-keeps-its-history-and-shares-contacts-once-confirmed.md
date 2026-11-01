# 10. A booking keeps each change of its state with who made it and when, and its two parties read each other's email once it was confirmed

## Context

Feature 9 (`conventions/storms/booking-history.yaml`). A booking now has five states (ADR 7, ADR 8, ADR 9): requested, confirmed,
declined, expired and cancelled. Each is reached by a different act: a traveller's request or instant booking, a host's decision,
the sweep that expires a request nobody decided, a traveller's or host's cancellation. When something goes wrong, the parties need
to see what happened, in what order, and who made each change. Until now the booking showed only where it is, and not how it got
there. The parties' contact details are private until a stay is agreed: a request waiting, or one declined or expired, must not
show them to the other party, while a confirmed booking, even one cancelled afterwards, must.

The storm decided two hot spots before the code: the history lives in a read model of Booking's own facts, each change with the
account that acted (none for the application) and its time; and the email comes from Accounts, through a port Booking owns, read
when the booking is read and only once it was confirmed, with no copy kept by Booking. The storm adds no context and no new
relationship. It adds one contract to the relationship between Accounts and Booking that already exists (ADR 6), and one query.

## Decision

- **The history is a read model of Booking, written by the save that changes the booking.** The aggregate records each change of
  its state as a `StatusChange` (the status it changed to, the account that made it or `null`, and when), in the behaviour that
  makes it: `book` (requested by its traveller, or confirmed by nobody), `accept` and `decline` (by the host), `cancel` (by its
  actor), `expire` (by nobody). `SqliteBookings.save` keeps the changes it pulls from the aggregate, in the same transaction as
  the booking's own row, so a change is kept if and only if the state it describes is. No policy reacts to it: the storm declares
  none, and a history written in the save is one fact, not a second reaction to the same fact.
- **A request expires at the moment its time ran out.** The history records `expired` at the request's `expiresAt`, whenever the
  sweep reached it. The read side shows the same entry, at the same moment, for a request whose time is up but which the sweep
  has not yet recorded (`historyShownAt`), so the history agrees with the status the booking shows (ADR 8) and does not change
  between a read and the sweep.
- **The history is read by the two parties, oldest first.** `GET /v1/bookings/:id/history` answers `[{ status, by, at }]`, with
  `by` the account's id or `null`. Anyone else is told the booking is not found, as the booking is (ADR 7); a caller who is not
  signed in is refused as the other reads are.
- **Bookings made before the history was kept get one entry: the state they are in.** `SqliteBookings` gives each booking that has
  no history one row when the database opens, from its own row, and only then. A cancelled booking reads as cancelled by the party
  its row names, at its cancellation; a declined one, by its host, at its creation; a requested one, by its traveller, at its
  creation; a confirmed one, and an expired one, by nobody, at its creation. The database did not keep the times of declines and
  expiries, nor which confirmed bookings were once requests, so those entries carry the creation time or nobody, and that is all the
  history of an old booking says.
- **The email comes from Accounts through a port Booking owns.** Booking declares `IContactDetails.emailOf(accountId)` in its
  Application layer. `AccountsContactDetails` answers it from Accounts' new read port `IAccountContacts`, which `SqliteAccounts`
  implements and Accounts' wiring exports as `accountContacts`, as roles already are (ADR 6). The read is made when the booking is
  read, and only when `contactShared` says the booking was confirmed: a status of `confirmed` or `cancelled`. A requested, declined or
  expired booking shows no contact. Booking keeps no copy of an email.
- **The booking's read shows the other party's contact.** `GET /v1/bookings/:id` gains `contact: { email }`, given to each party
  once the booking was confirmed, the other party's email. It is absent before that, and absent when Accounts has no such account.
- **The relationship between the two contexts carries one more contract, and the map says so.** The Accounts → Booking relationship
  in `conventions/domain.yaml` now carries `ContactDetails` beside `Travellers`, and its reason says when each was carried. The
  Booking language gains the term History.

## Consequences

- No context and no relationship are added. The change is one contract on an existing link, read from the code by the check, and
  one read model in Booking.
- Every save of a booking writes its changes into the history in the same transaction, and every booking read of a confirmed booking
  reads one more row from Accounts. That read is per request and holds no copy, so a change of email would show at once.
- The history of a booking made before this feature is approximate, as the decision above says. It is never invented beyond what
  the row holds.
- The contact is shown on the single-booking read only. The lists of a traveller's bookings and of a listing's bookings do not
  carry it. The storm decided the single read; a screen that lists bookings with contacts is a new read, decided before it is built.
- `expired` is recorded at the time the request ran out, so the sweep's timing is no longer visible in the history. That is the
  intent: the history says when a request expired, not when the process noticed.

## When to revisit

When a list of bookings must show the other party: a read on the lists, through the same `IContactDetails` port, decided in a storm
first. When a host must hear of each change of state: a policy on the facts, which a storm declares, not a second writer of the
history. When Accounts can change an email: the contact is read when the booking is read, so the change shows at once, and nothing in
Booking needs to follow it. When the history of old bookings must be exact: the times of declines and expiries are not in any store
the application keeps, so that needs a source that recorded them.
