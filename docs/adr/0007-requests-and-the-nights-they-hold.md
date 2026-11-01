# 7. Requests and the nights they hold: where the mode and the request live, and how a night comes back

## Context

Feature 7 of the pilot (request to book, decided in `conventions/storms/request-to-book.yaml`) adds a booking mode to a
listing and a second way of booking: in `request` mode a traveller's booking waits for the listing's host, holding its
nights until the host accepts or declines it, or until it expires with nobody acting. The storm decided four hot spots
before any code: the mode lives in Listings and Booking reads it through `ListingTerms`; accepting a request is a fact of
its own, not a confirmation made at once; a request expires both ways, by reading as expired at its time and by a
scheduled sweep that records the expiry; and declining releases the nights in the same transaction as the decision.

The storm names the sweep but has no sticky for a timer, so how the sweep runs is decided here. The product says a
request that is not decided "is expired: its nights are free again". A sweep that runs every minute would leave a night
held for up to a minute after its time, and that is not what "free again" says.

## Decision

- **The booking mode is a term of the listing.** `BookingMode` (in `Listings/Domain/Listing`) is a value object with two
  names, `instant` and `request`; a listing is `instant` until its host sets otherwise. `SetBookingMode` is the host's
  command, and `BookingModeSet` the fact. Booking reads the mode through `ListingTerms.bookingMode` when a booking is
  made, so the mode is Listings' fact and Booking asks for it through the port it already owns (ADR 3, ADR 5). A request
  already made stays a request: the mode is read only when a booking is made.
- **A booking is requested, confirmed, declined or expired.** `Booking.request()` makes a request that waits until
  `at + ttlSeconds`, and records `BookingRequested` with its expiry. `Booking.confirm()` is unchanged: an instant listing
  confirms at once and records `BookingConfirmed`. `BookStay` is one command with one handler; the handler reads the mode and
  calls one of the two factories. Both keep the checks of a booking (published, usable key, quote still valid at the
  moment) in one private place.
- **Accepting and declining are the host's, and only while the request waits.** `accept()` records `BookingRequestAccepted`
  and nothing else: the booking becomes confirmed, and the storm's "accepted is a fact of its own" holds. `decline()` records
  `BookingDeclined`, and the handler releases the nights in the same transaction (`ListingCalendar.releaseNights`, which
  records `NightsReleased`). A traveller who reads a booking and tries to decide it is refused as not the host (403); a
  stranger is told it does not exist (404); a decision on a request that is decided or expired is a 409, named.
- **A held night is free the moment its hold ends, for every reader and every writer.** The calendar keeps, beside each
  taken night, the moment its hold ends (`taken_nights.held_until`; NULL for a confirmed booking's night). A night whose
  hold has ended is free to `takeNights`, to `blockNights` (which then drops the stale hold), and to the reads of search,
  quotes and the calendar, whichever comes first, without anyone acting. The reads take the moment asked about as a
  parameter with a default (`at`, the present), as `Booking.confirm()` takes its moment.
- **A request reads as expired at its time.** `statusAt(stored, expiresAt, at)` is the one rule: a request past its
  expiry reads as expired, whether or not that is recorded yet. The bookings' reads (one booking, mine, a listing's) apply
  it, and only a waiting request carries `expiresAt`.
- **The sweep records the expiry, and is not a command.** `ExpireBookingRequestsSweep` (in `Booking/Application/Sweeps`)
  finds the requests recorded as waiting whose time has passed, and expires each in a transaction of its own:
  `Booking.expire()` records `BookingRequestExpired`, the calendar releases what the booking still holds, and both are saved
  at their versions with their events published after the commit. It is exported by Booking's wiring, not listed in the
  Module, so no operation records it and no client asks for it. The composition root runs it on a timer every 60 seconds;
  the timer is `unref`'d, and it stops with the application. A request that changed meanwhile is left alone, and one that
  loses a race to a writer is picked up by the next sweep; two servers on one database both run it, and the version check
  makes the second writer's expiry a conflict that is skipped, so the sweep needs no leader.
- **Bookings change now, at a version.** `IBookingRepository` loads a booking by id, lists the requests due by a moment, and
  saves at the version the booking was read at (`UPDATE ... WHERE version = ?`), as the calendar does. A booking is still
  added once, with `INSERT`, at version 1.
- **The time a request waits is read from the environment at start.** `BOOKING_REQUEST_TTL_SECONDS` is a whole number of
  seconds, at least 1, 86400 when it is not set; a value that is not one stops the application at start, as
  `QUOTE_TTL_SECONDS` does (`Bootstrap/Fastify/bookingRequestTtl.ts`).

## Consequences

- **No context is added and the context map does not change.** The relationships the feature reads (Listings through
  `ListingTerms`, Accounts through `ITravellers`) are already declared and carried. The host hearing of a new request at
  once is the planned relationship Booking → Notifications, and it is not built here.
- **The public API** gains `PUT /v1/listings/{id}/booking-mode` (204; 422 for a mode that is neither name; 403 for a caller
  who is not the host; 409 for an archived listing), `POST /v1/bookings/{id}/accept` and `POST /v1/bookings/{id}/decline`
  (204; 403 for a traveller or another host; 404 for a booking the caller does not see; 409 for a request that is decided or
  expired). `GET /v1/listings/{id}` gains `bookingMode`, and a booking's `status` may be `requested`, `declined` or `expired`,
  with `expiresAt` while a request waits.
- **Persistence.** The tables gain columns: `listings.booking_mode` (default `instant`), `bookings.expires_at` and
  `bookings.version`, `taken_nights.held_until`. `CREATE TABLE IF NOT EXISTS` does not add a column to a table that already
  exists, so a database made before this feature must be created again; the pilot has no migration step yet, as ADR 4 and
  ADR 6 said.
- **A request's expiry is recorded up to a minute late.** Nothing a client reads depends on that: a request already reads as
  expired at its time, and its nights are already free. Only the history (`BookingRequestExpired`, the stored `expired`
  status) waits for the sweep.
- **Cost.** A read of a calendar range filters its taken nights by their hold, one comparison per taken night. The sweep
  reads the requests due by the moment, which an index on `(status, expires_at)` answers.

## When to revisit

When cancellation arrives: a cancelled booking releases its nights as a declined one does, and its refund is a fact of its
own (ADR 1 places refunds in the booking's vocabulary). When the host must hear of a request at once: the planned relationship
Booking → Notifications carries it, as an integration event, decided in a storm. When the sweep's history must be exact to
the second, the timer's interval is the knob; the reads do not change. When the pilot gains migrations, the columns named above
are the first to add to an existing database.
