# 9. The booking history and contact details: where they live, and who sees whose email

## Context

Feature 9 of the pilot (a booking's history, and who may contact whom, decided in `conventions/storms/booking-history.yaml`)
lets the traveller and the host of a booking read every change of its state, with who made it and when, and lets each see
the other's email once the stay is agreed, and not before. The storm decided two hot spots before any code: the history is
a read model of Booking's own facts, each step with the account that acted (none for the application) and its time; and the
email is Accounts' fact, read through a port Booking owns (`ContactDetails`), read when the booking is read and only once it
was confirmed, with Booking keeping no copy. No context and no relationship between contexts is added: Booking already reads
Accounts through `Travellers`, and the context map already declares that link.

## Decision

- **The history is kept as rows, written with the booking.** `booking_history` holds one row per step of a booking's state
  (`booking_id`, `seq`, `status`, `made_by`, `made_at`). The aggregate records each step as it changes state
  (`Booking.history`), and the repository writes the steps in the same write as the state change, after the version check,
  so a conflict writes nothing and a rolled-back transaction stores nothing.
- **Who made each step follows from the rule that acted, not from a new argument.** Only the traveller makes a request, and a
  booking confirmed at once is made by nobody (`null`). Only the host accepts or declines a request. A request that expires
  is expired by nobody, at the moment it expired (its `expires_at`). A cancellation is made by the party that cancelled it:
  the traveller or the host of its listing. The transitions keep their signatures.
- **A booking made before the history was kept reads as the one state its row records** (`storedStateHistory`, in the
  domain). The row says who made a request and when, who cancelled and when, and when a request expired; a confirmed booking
  made at once is confirmed by nobody at its creation. A booking that was declined, or whose request was accepted, does not
  record when that happened, so its one step reads at the moment it was made. These are approximations, and they are the
  only ones: no booking gains a step it never had. The first save of such a booking writes that step, so from then on its
  rows are complete.
- **A request past its time reads as expired in its history at once,** whether or not the sweep has recorded it
  (`historyAt`), with the same moment the sweep records, so the history agrees with the booking's status before the sweep runs.
- **The email is read through a port Booking owns.** `IContactDetails.emailOf(accountId)` is answered by an adapter
  (`AccountsContactDetails`) over Accounts' read model (`IAccountContacts`, exported from Accounts' module as
  `accountContacts`). `GetBookingQueryHandler` asks for the other party's email only when the booking reads as confirmed or
  cancelled (a cancelled booking was confirmed, since only a confirmed one can be cancelled), and returns it as `contact`.
  Nothing is stored: the email is read when the booking is read, and a request that waits, is declined or expires never asks.
- **Who reads the history is the one who reads the booking.** `GetBookingHistoryQueryHandler` answers the traveller who made
  the booking and the host of its listing, and is 404 for anyone else, as `GetBooking` is; anonymous callers are 401.

## Consequences

- **The public API** gains `GET /v1/bookings/{id}/history` (200 with `[ { status, by, at } ]`, oldest first, `by` an account id
  or `null`), and `GET /v1/bookings/{id}` gains `contact: { email }` once the booking has been confirmed. Other reads of
  bookings (`/bookings/mine`, a listing's bookings) do not show contact details: the storm asked for the booking read only.
- **Persistence.** One table is added, `booking_history`, created by `CREATE TABLE IF NOT EXISTS` on existing databases
  too, since it is a new table and no column is added to an old one. The existing `bookings` table is unchanged.
- **The context map does not change.** The link Accounts → Booking carries one more contract (`ContactDetails`), as the
  storm decided; its `why` in `conventions/domain.yaml` already names it.
- **Cost.** A booking's read loads its history (one query on the booking's steps, or one reading of its row for a booking
  made before the history was kept); a save writes its new steps in the same write. Each step is a short row.

## When to revisit

When a booking's history must be shown to the host of a listing as a list (`/listings/{id}/bookings`), its steps should
come with it, and the query must keep to the same parties. When the email must be shown before the booking is confirmed
(a product decision, not a technical one), the storm changes first. When a stay can be cancelled after check-in, the history
gains no new kind of step: it is still `cancelled`, by whoever cancelled it.
