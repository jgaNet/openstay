# 8. A booking's history is a read model written with its state; Booking asks Accounts for a party's email

## Context

Feature 9 (a booking's history, and who may contact whom) makes the traveller and the host read every
change of a booking's state, who made it and when, and each see the other's email once the stay is
agreed. The storm (`conventions/storms/booking-history.yaml`) decided two hot spots: the history is a
read model of Booking's own facts, each with the account that acted (none for the application) and its
time; the email comes from Accounts, through a port Booking owns (ContactDetails), read when the booking
is read and only once it was confirmed, and Booking keeps no copy. The relationship Accounts → Booking
already exists (owned port, Travellers, ADR 5); this decision adds a second contract to it.

## Decision

- **The aggregate says who changed it.** Every behaviour that changes a booking's state appends a
  `StatusChange` — `{ status, by, at }` — to the changes made since it was read (`Booking.changes`): a
  request by its traveller, a booking confirmed at once by nobody (the application did), an acceptance
  or a decline by the host, a cancellation by whoever cancelled, an expiry by nobody at the request's
  time. Rebuilt from a snapshot, a booking has none; the history is not part of its state and no rule
  reads it.
- **The history is a read model, written with the state.** `SqliteBookingRepository.save()` appends
  those changes to the `booking_history` table in the same unit of work as the row they describe
  (ADR 2): a conflicting or rolled-back save stores neither, so the history never says what the state
  does not. It is not a projection from the bus: a projection would be a reaction in a transaction of its
  own, delivered at least once, with nothing the history would gain from it.
- **A request past its time reads as expired** in its history as it does on the booking (ADR 7): until
  the sweep writes it down, the history ends with `expired`, by nobody, at the request's time.
- **Bookings made before the history was kept** get one entry when the table is created, from the state
  their row is in: by the party the row names (the traveller of a request, the host of a request
  confirmed or declined, whoever cancelled), by nobody otherwise; at the time the row says it happened,
  or the time it was booked. What happened before that state is not known and is not invented.
- **`GET /v1/bookings/{id}/history`** (`GetBookingHistory`) answers the traveller and the host, the
  oldest change first; to anyone else the booking does not exist (404).
- **The ContactDetails port is Booking's**: `IContactDetails.emailOf(accountId)`, in
  `Booking/Domain/Booking/Ports`, answered by `AccountsContactDetails` over Accounts' read model
  (`IAccountQueries`), as `AccountsTravellers` is. `GetBookingQueryHandler` asks it for the other party
  only when the booking is `confirmed` or `cancelled` (`CONTACT_SHOWN_IN`: only a confirmed booking is
  cancelled); otherwise `contact` is `null`. Booking stores no email.

## Consequences

- An email changed in Accounts shows at once on every confirmed booking; there is nothing to keep in sync.
- Reading a confirmed booking costs one read of Accounts' read model more.
- A pre-existing booking's history starts at the state it was in, and may name a time that is the
  booking's, not the change's (a request accepted before the history was kept reads as confirmed by its
  host at the time it was booked).
