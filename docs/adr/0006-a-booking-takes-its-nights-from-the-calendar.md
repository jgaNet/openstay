# 6. A booking is its own aggregate; the calendar takes its nights in the same transaction

## Context

Feature 6 (book instantly) makes a traveller book the stay of a quote of theirs, confirmed at once.
The storm decided four hot spots: the ListingCalendar takes the nights and the Booking is created in
one transaction, the calendar's version refusing a second writer; a Booking is its own aggregate,
because a listing's bookings grow without bound, and the calendar holds only which booking took which
night; a booking keeps the traveller's `Idempotency-Key`, and the same key sent again answers that
booking and records nothing; a booking keeps everything its quote showed. No context and no
relationship between contexts is new: Booking already reads Listings' terms (ADR 4).

## Decision

- **Booking is an aggregate of Booking** (`Booking/Domain/Booking`). `Booking.confirm()` refuses a
  quote whose `validUntil` has passed (`QuoteExpired`) and a listing no longer published
  (`ListingNotPublished`), copies the quote's stay, guests, lines and policy, takes the host from the
  listing's terms, and records `BookingConfirmed`. Its status is `confirmed`, the only one today.
- **The calendar takes the nights**: `ListingCalendar.take(nights, bookingId)` refuses, every night or
  none, when one is blocked or already taken (`NightsNotAvailable`, the name a quote already gives the
  same rule), and records `NightsTaken`. A host may not block a booked night (`NightsBooked`); freeing
  only ever frees blocked nights.
- **The domain service `StayBooking`** spans the two: a quote that is not the caller's does not exist
  (`NotFound`, as when it is read); then `Booking.confirm()`, then `calendar.take()`. The handler saves
  the calendar and the booking in one unit of work. Of two travellers who read the same calendar, the
  second is refused at save with a `ConcurrencyConflictException`, re-decided by the base handler from
  a fresh read (ADR 25 of the reference), and refused as `NightsNotAvailable`.
- **Across servers on one file**, the calendar's `UPDATE ... WHERE version = ?` at commit, inside
  SQLite's `BEGIN IMMEDIATE`, refuses the second writer; and a booked night is a row of
  `calendar_nights` (`reason = 'booked'`, with its `booking_id`) whose primary key is the listing and
  the night, so the file itself never holds a night twice.
- **The key** is stored on the booking; `bookings` holds `UNIQUE (traveller_id, idempotency_key)`.
  The repository answers `findByIdempotencyKey()`, a fact the rule needs. The header is read by the
  controller and carried in the command.
- **Who reads a booking**: its traveller and the listing's host (`GET /bookings/{id}`, 404 to anyone
  else); the traveller lists theirs (`GET /bookings/mine`), the host a listing's
  (`GET /listings/{id}/bookings`, 404 to anyone but its host), the most recently made first.

## Consequences

- Search, the calendar and quotes need no change to see booked nights taken: they already read every
  row of `calendar_nights`, whatever its reason.
- A second server that loses the race at commit sees its transaction fail as an unexpected error, not
  as a conflict the base handler re-decides: its booking is refused, but not by the name
  `NightsNotAvailable`. Turning a commit-time version check into a conflict is the building blocks'
  business, not this feature's.
- The booking keeps the quote's id; a quote may be booked more than once only if its nights are free
  again, which nothing frees today (no cancellation yet).
