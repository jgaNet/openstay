# 8. A request holds its nights until its host decides or its time runs out; the calendar frees them by time, and a sweep records the expiry

## Context

Feature 7 (request to book) is stormed in `conventions/storms/request-to-book.yaml`. A host sets a listing's booking mode:
`instant`, as until now, or `request`. A booking at a listing in request mode is a request: it holds its nights from the
moment it is made, nobody else can book, quote or search them, and the host cannot block them. The host accepts it (it is
confirmed) or declines it (its nights are free again). A request the host does not decide within
`BOOKING_REQUEST_TTL_SECONDS` (86400 when not set) expires: its nights are free, and it reads as expired as soon as its time
has passed, without anyone acting first.

The map needs no new context and no new relationship. Booking already reads the listing's terms through its port (ADR 4),
which now carries the booking mode; Booking → Notifications stays `planned`, as the storm does not carry it. The storm's
hot spots were decided before the run and are kept as they are.

ADR 7 said that a taken night is never freed. That still holds for a confirmed booking. A request is a booking that may
not be confirmed, so its nights must be free again when it is declined or expires. This ADR says how.

## Decision

- **The booking mode is a term of the listing.** `Listing` holds a `BookingMode` (`instant` or `request`, `instant` until
  the host sets one). `SetBookingMode` sets it, records `BookingModeSet`, and is refused for a listing that is archived, as
  every other host change is. A request already made stays a request: the mode decides how later bookings are made. Booking
  reads the mode through `ListingTerms` when a stay is booked, and keeps what it read.
- **A booking records the fact of what it became.** `Booking.book` makes a stay from the quote. At an instant listing it
  is confirmed at once and records `BookingConfirmed`. At a listing in request mode it is a request, expiring
  `BOOKING_REQUEST_TTL_SECONDS` after the moment it is made, and records `BookingRequested` with that expiry. These are the
  two facts the storm's second hot spot names: a booking confirmed at once, and a new request. A host's notice (planned) will
  react to either, and to neither otherwise.
- **The calendar holds a request's nights until the hold runs out.** A night taken by a request carries the moment its hold
  ends; a confirmed booking's night carries none and is kept for good. While a hold is live the night is taken: no booking,
  quote or search takes it, and the host cannot block it. The moment a hold runs out the night is free, without any sweep,
  because the calendar's reads take the time. A night whose hold has run out may be taken or blocked again, and the stale
  hold is dropped then.
- **Accepting keeps the nights; declining or expiring releases them.** Accepting a request `keep`s its nights (no hold; kept
  for good) and confirms the booking. Declining, or the expiry, `release`s the nights of the booking, recording
  `NightsReleased` only when a night was freed, in the same transaction as the booking's own event. A request whose time has
  passed is refused by accept and decline, whether or not the sweep has run.
- **Time is a parameter.** `Booking.book`, `accept`, `decline`, `expire` and the calendar's checks take `at`, which defaults to
  now; a handler reads the time once and passes it to both sides of a decision.
- **The sweep is a command sent by nobody.** `ExpireBookingRequests` expires, in one transaction, up to 100 requests whose
  time has passed, records `BookingRequestExpired` on each, releases their nights, and publishes after the writes, like every
  other handler. `createApplication` sends it every 60 seconds on a timer that does not keep the process alive and is stopped
  before the database closes. It goes through the bus, so the Tracker records each run as an operation, and the outbox and
  the unit of work apply as they do to any command.
- **Storage.** The bookings table gains `status` and `expires_at`, and a migration gives a database made before them every
  booking as confirmed with no expiry. The calendar writes its taken nights whole with its version check, so a hold that was
  kept, released or dropped is written as the calendar now says.

## Consequences

- A request that nobody decides reads as expired at once, and frees its nights at once. The sweep is bookkeeping: it writes
  the history and releases the rows, and a run that finds nothing does nothing.
- Each sweep run is one operation in the Tracker, once a minute. A quiet application writes one row a minute; that is the
  price of the run being an ordinary command. If it grows, the sweep can stop recording a run that expires nothing.
- Two servers sharing the database can both run the sweep. Both may read the same due requests; the version check on the
  booking and the calendar lets one write win, and the other re-reads, finds nothing due, and does nothing.
- A calendar rewrites its taken nights on every save. That is linear in the nights a listing has ever taken, which is fine
  at the pilot's size; a listing with years of history will want the nights stored one row each and changed by key.
- An archived listing's mode can no longer change, as its other terms cannot: archiving stops every host change, as it did
  before. The mode is a host's choice, so a host who wants a listing decided by hand has to set `request` before it is
  published, not after.

## When to revisit

- A host needs a different time to decide per listing: the TTL is then a term of the listing, and `Booking.book` takes it
  from `ListingTerms`.
- A notice to the host (Booking → Notifications) is built: it reacts to `BookingConfirmed` and `BookingRequested`.
- The sweep is too chatty in the Tracker: the run that expires nothing is not recorded, or the sweep moves to a scheduler of
  its own.
