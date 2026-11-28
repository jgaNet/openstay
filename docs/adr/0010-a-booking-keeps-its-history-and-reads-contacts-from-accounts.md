# 10. A booking keeps its history, and reads each party's contact from Accounts once it is confirmed

## Context

Feature 9 (a booking's history, and who may contact whom) is stormed in `conventions/storms/booking-history.yaml`. The
traveller and the host read every change of a booking's state, with the account that made it and when, in order. Each
party sees the other's email once the stay is confirmed (and still once it is cancelled), and never before, nor for a
request that was declined or expired. The map needs no new context and no new relationship: Booking already reads
Accounts through a port it owns (ADR 6), and the relationship Accounts → Booking already carries its `ContactDetails`
contract in `conventions/domain.yaml`.

## Decision

- **The history is a read model of Booking's own facts.** Each change of a booking's state is a `BookingChange` the
  aggregate reports (`Booking.changes()`): where it became (`requested`, `confirmed`, `declined`, `expired`, `cancelled`),
  the account that made it, or null when nobody did, and when, an ISO instant. The aggregate records it in the state
  transition that makes it (`book`, `accept`, `decline`, `cancel`, `expire`), so no handler can write one that the rule did
  not make.
- **Storage.** The repository writes the changes into `booking_history` in the same write as the booking, and in the same
  transaction, so a rolled-back decision stores no entry. A change whose write is refused (a conflict) stores nothing.
- **Who acted.** A request is made by its traveller; a booking confirmed at once is made by nobody; a host's accept or
  decline is by the host; a cancellation is by the account that cancelled; an expiry is by nobody, and is dated at the
  moment the request ran out, not at the sweep that recorded it.
- **Expiry before the sweep.** A request past its time reads as expired from that moment (ADR 8), so its history shows
  the expiry from that moment too, even when the sweep has not yet recorded it. The sweep's own entry is the same moment.
- **Bookings made before this feature.** Opening a database that has no `booking_history` table creates it and gives each
  existing booking one entry, the state it was in: a request by its traveller, a decline by its host, a cancellation by
  whoever cancelled it, an expiry at its expiry, and otherwise at the time it was made. It runs once, when the table is
  created. A confirmed booking's acting account is not stored and is null.
- **Contact details are read, never copied.** Booking owns the question as the `IContactDetails` port (`emailOf`), answered
  by `AccountsContactDetails` from Accounts' read model. `GET /bookings/{id}` reads the other party's email only when the
  booking is confirmed or cancelled, and adds it as `contact`; before that, or when declined or expired, it is absent.
  Booking keeps no copy, so an email changed in Accounts is what a party reads next time.
- **HTTP.** `GET /bookings/{id}/history` answers `200` with the entries, oldest first, `by` an account id or `null`. Only the
  traveller and the host read it; anyone else is the same `404` as a booking that is not there.

## Consequences

- A history is only as good as the facts the aggregate records. A new kind of change to a booking's state must record its
  entry in the same transition, or the history has a hole that no test of the storage would notice.
- The history from before this feature is approximate in two places: a booking confirmed before it has no known acting
  account (it may have been accepted by its host or confirmed at once), and a declined or confirmed booking's time is the
  time it was made, the only one stored. Both are stated here so that a reader does not take them for facts.
- Each `GET /bookings/{id}` for a confirmed booking reads the other party's email from Accounts. That is one read more
  per screen, and a booking whose counterpart has no account reads without `contact`.
- Contacts are visible to exactly the two parties, and only once a stay is agreed. The rule lives once, in the query
  handler, and a screen that shows contacts elsewhere must ask the same question.

## When to revisit

- A notice to the other party (Booking → Notifications, planned) is built: it may react to the same changes, and the
  history is then the place to read them from.
- A host or traveller needs to see who accepted a booking made before this feature: that needs the acting account stored
  at the time it was made, which the backfill cannot recover.
- Payments exist: the refund is a change of state too, and it would be recorded here as the same kind of entry.
