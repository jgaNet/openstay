# 7. A booking is its own aggregate; the calendar keeps which booking took which night; the booking and the nights are one transaction

## Context

Feature 6 (book instantly) is stormed in `conventions/storms/book-instantly.yaml`. A traveller books from a quote of
theirs and it is confirmed at once, if every night can still be taken. Several travellers may ask for the same nights
at the same moment, on any number of servers sharing the database, and exactly one is confirmed. A request sent twice
with the same `Idempotency-Key` makes one booking. The map needs no new context and no new relationship: Booking
already reads the listing's terms (ADR 4) and Accounts' answer on travellers (ADR 6), and Booking → Notifications stays
`planned`.

## Decision

- **A booking is `Booking`, an aggregate of Booking** (`Domain/Booking`), not part of the calendar: a listing's bookings
  grow without bound, and a calendar loaded whole for every block, quote and search must not grow with them. `Booking.confirm`
  takes the traveller's `Quote` and the listing's status and host, and refuses a quote that is not the traveller's, a quote
  no longer valid (time is a parameter, default now) and a listing no longer published. It keeps the quote's lines, policy
  and stay as plain values — whatever the listing says afterwards — and records `BookingConfirmed`.
- **The calendar keeps which booking took which night.** `ListingCalendar.take(bookingId, nights)` takes all the nights or
  none: a night blocked by the host or already taken refuses the stay (`NightsNotAvailable`). It records `NightsTaken`.
  A taken night is never freed. `givesEveryNight` and `availability` count a taken night as unavailable, so the calendar
  read, the search and the quote, which already ask the calendar, refuse it without a change; `block` refuses a range
  with a booked night (`NightsAlreadyBooked`).
- **One transaction, one winner.** `BookStay` loads the calendar (or makes it from the listing's host), takes the nights,
  saves the calendar and then the booking, inside the base handler's transaction. The store makes the check atomic three
  ways: the write turn is `BEGIN IMMEDIATE` (a write lock shared by every process on the file), the calendar's row is
  updated `WHERE version = ?`, and `booked_nights` is unique on `(listing_id, night)`. The loser gets a
  `ConcurrencyConflictException`, the handler reads again, and the calendar then refuses it as nights not available.
- **The key is kept with the booking.** `bookings` is unique on `(traveller_id, idempotency_key)` (NULLs are distinct, so a
  booking without a key is unconstrained). A request with a key the traveller already used answers that booking's id and
  records nothing, before the quote is even read; two such requests at once are resolved by the unique index, the loser
  re-reading and finding the winner. A key is text of 1 to 255 characters (`IdempotencyKey`); the header is passed as sent
  and the domain refuses a value that is not a key.
- **Reads.** `GetBooking` answers the traveller and the listing's host; anyone else gets the 404 of an id that is not
  there. `GetMyBookings` and `GetListingBookings` (host only; 404 to anyone else) list the most recently made first
  (`made_at`, then insertion order). The answer shows `status: 'confirmed'`, the only status there is yet.
- **HTTP follows the convention of commands:** `POST /bookings` answers `202 { operationId }`; the booking's id is the
  operation's result. The body is checked for its shape only.
- **Storage:** `bookings` (one row, lines as JSON) and `booked_nights` (one row per taken night, with its booking).

## Consequences

- A host cannot block a booked night, and a booked night is unavailable everywhere the calendar is asked.
- A booking is written once; a later feature (cancellation) adds a status and an update with the version check.
- The booking's host is the listing's host when it was made, which a listing keeps for good.
- Notifying the host of a booking stays with the planned Booking → Notifications relationship: `BookingConfirmed` is the fact it will carry.

## When to revisit

When a booking can be cancelled (its nights are freed, the one case where a taken night is released), when requests hold
nights before a host accepts, or when a listing's calendar grows large enough to keep ranges rather than one row a night.
