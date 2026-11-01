# 6. Booking and the nights it takes: where they live, and how a night is never booked twice

## Context

Feature 6 of the pilot (booking from a quote, decided in `conventions/storms/book-instantly.yaml`) adds three things: a
signed-in traveller books a valid quote of theirs and the stay is confirmed at once; the nights of the stay are taken for
everyone, so that the calendar, search, quotes and the host's blocks all see them; and a repeated request with the same
`Idempotency-Key` makes no new booking. The storm decided four hot spots before any code: the calendar takes the nights and
the booking is created in one transaction; a booking is its own aggregate, not a part of the calendar; a traveller's key is
kept with the booking it made; and a booking keeps everything its quote showed.

ADR 4 already said where the nights would be taken: the calendar, one aggregate per listing, so that the rule against a
night booked twice is one rule. ADR 5 already placed quotes in Booking and the traveller's role behind `ITravellers`. Booking
reaches the listing through `ListingTerms` (ADR 3, 4) and the travellers through `ITravellers` (ADR 5), so the relationships
the feature needs are already declared and carried. No context is added and the context map does not change.

## Decision

- **A night is free, blocked or taken, never two at once, in `ListingCalendar`.** The calendar holds, beside the nights its
  host blocked, a map from each taken night to the booking that took it. `takeNights(bookingId, stay)` takes every night of
  the stay or none: a blocked night refuses it as `NightBlocked`, a taken one as `NightTaken`, each named by its first such
  night. It records `NightsTaken` with only the nights of the stay. `blockNights` refuses a range that holds a taken night
  (`NightIsBooked`), so the host cannot block a night a booking took.
- **Booking is its own aggregate.** `Booking` (in `Domain/Booking`) is made by `Booking.confirm()`, which generates its Id,
  checks the listing is published, checks the key if one was sent, checks the quote is still valid at the moment it is made,
  and records `BookingConfirmed`. It is `confirm()`, not `create()`, on purpose: the storm's inventory reads a command's
  aggregate from the first `create()` of a context's aggregates whose name the handler does not mention, so a second
  `create()` in `Domain/Booking` would be read as the aggregate of every command that makes any other aggregate. A booking
  is confirmed, which is the word the product and the event use. It takes the quote's lines and cancellation policy as plain values, so it never reads the
  quote again and what it keeps is what the quote showed. A listing's bookings grow without bound, so they are not part of the
  calendar: the calendar holds only which booking took which night.
- **The calendar and the booking are written in one transaction, and the calendar's version decides the race.** The
  `BookStay` handler loads the calendar, takes the nights, saves the calendar (`UPDATE ... WHERE version = ?`) and saves the
  booking, all in the base handler's transaction. Two travellers who read the same calendar version: the first wins; the
  second's save is a `ConcurrencyConflictException`, and the base handler re-runs `execute()` from a fresh read, where the night
  is taken, so the second is refused as `NightTaken`. Six concurrent requests for one stay confirm exactly one (the e2e spec
  proves it). Two servers on one database behave the same, since the version is in the database. A first booking of a listing
  inserts the calendar; a second first booking hits the unique key and is a conflict, the same path.
- **The taken nights live in a table of their own, `taken_nights`.** Reads (calendar, search, quotes) count a night that is
  blocked or taken as unavailable; `IListingCalendarQueries` keeps its two methods and answers both, so no caller changed.
  `ListingCalendar` saves them with its version, as it saves its blocked nights.
- **A repeated Idempotency-Key answers the booking it made.** The `BookStay` command carries the request's `Idempotency-Key`
  header, if sent. Before anything else, the handler asks `IBookingRepository.findByIdempotencyKey(traveller, key)`: if the
  traveller made a booking with that key, the handler answers its id and records nothing, even when the quote has since
  expired. The bookings table has `UNIQUE (traveller_id, idempotency_key)`, so a key is one booking's for one traveller. A key
  that is blank or longer than 255 characters is refused by the domain (`IdempotencyKeyInvalid`).
- **Who may book, and what is refused.** The caller must be a traveller (`NotATraveller`, 403). A quote that is not theirs
  does not exist for them: 404, as ADR 5 decided for reading a quote. A listing that is not visible to the traveller, which
  for a traveller means not published, is refused as `ListingNotPublished` (422). A quote that stopped being valid is refused
  as `QuoteExpired` (422), and a night of the stay that is blocked or taken since the quote is refused by the calendar (422).
- **Who reads a booking.** `GET /bookings/{id}` answers the traveller who made it and the host of its listing, and 404 to
  anyone else. `GET /bookings/mine` answers the caller's own bookings. `GET /listings/{id}/bookings` answers the host of a
  listing, using `requireHostOf` as the calendar does: 404 for a listing the caller does not see, 403 for one they do not host.
  All three are ordered by when they were made, most recent first, with ties broken by insertion order.
- **Who knows the time.** `Booking.confirm()` takes the moment of the booking as a parameter with a default (`new Date()`),
  as `Quote.create()` does, and the validity of the quote is judged at that moment.

## Consequences

- **No context is added and the context map does not change.** The relationships the handler reads (Listings, Accounts)
  were already declared and carried.
- **The public API** gains `POST /v1/bookings` (201 with `{ id }`), `GET /v1/bookings/{id}`, `GET /v1/bookings/mine` and
  `GET /v1/listings/{id}/bookings`. Refusals answer 403 (not a traveller, not the host), 404 (a quote or a booking that is not
  theirs), 401 (not signed in), 422 with the rule's name (published, validity, key, nights), and 400 for a malformed read.
- **Persistence.** Two tables are created (`taken_nights`, `bookings`), with `CREATE TABLE IF NOT EXISTS`. The calendar's
  existing tables are unchanged. A database made before this feature gains the tables on start; there is no migration step
  in the pilot yet, as ADR 4 said.
- **A night a booking took cannot be freed.** There is no cancellation in this feature, so a taken night stays taken. The host
  can only block nights that no booking took.
- **Cost.** The race is decided by a retry, so a loser makes one more round trip in the database; at the pilot's size that
  is cheap. A stay of a year touches up to 365 rows in each of the calendar's tables on every save, as blocks already did.

## When to revisit

When cancellation arrives: a cancelled booking releases its nights, so `taken_nights` gains a state of its own and the
cancellation policy and refund become facts of their own (ADR 1 places refunds in the booking's vocabulary). When the host
must hear of a new booking at once: the planned relationship Booking → Notifications (`conventions/domain.yaml`) carries it, as
an integration event, decided in a storm. When the stay's price changes after a quote, the quote's frozen lines are still the
truth of the booking; a change of price is a new quote, never a change of a booking.
