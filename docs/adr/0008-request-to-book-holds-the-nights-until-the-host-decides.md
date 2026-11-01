# 8. A listing chooses how its bookings are confirmed; a request holds its nights until its host decides or its time is up

## Context

Feature 6 (`conventions/storms/book-instantly.yaml`, ADR 7) confirms a booking at once: a traveller books from a quote and the
calendar takes its nights in the same transaction. Some hosts want to say yes or no first. Feature 7
(`conventions/storms/request-to-book.yaml`) lets a host set a listing's booking mode, `instant` (as until now) or `request`. In a
request listing a booking is a request: it holds its nights, nobody else can book or quote them, the host cannot block them and a
search does not find them. The host accepts it, which confirms the booking, or declines it, which frees the nights. A request the
host leaves undecided expires after `BOOKING_REQUEST_TTL_SECONDS` (86400 by default); an expired request frees its nights and can
no longer be decided.

The storm decided four things before the code: the booking mode lives in Listings, as a term of the listing that Booking reads
through `ListingTerms`; accepting is a fact of its own, `BookingRequestAccepted`; a request expires both ways, by reading as expired
at once and by a scheduled sweep that records `BookingRequestExpired` by nobody; declining releases the nights in the same
transaction, as booking takes them. No context is added and no relationship: Booking already reads the terms of a listing through
`ListingTerms` (ADR 5, ADR 6), and the mode is one more term of it.

## Decision

- **The booking mode is a term of the listing, `instant` until its host says otherwise.** `Listing.setBookingMode` records
  `BookingModeSet` and refuses a value the domain does not allow (`InvalidBookingMode`) from the string the body sent, as a stay
  limit is refused (API-BODY-SHAPE). The mode is read through `ListingTerms.bookingMode` when a booking is made. A request already
  made stays a request: the booking keeps the status it was made with.
- **A booking records the fact of its status: `BookingConfirmed` when it is confirmed at once, `BookingRequested` when it waits.**
  `Booking.book` gives an instant listing's booking the status `confirmed`, with no expiry, and records `BookingConfirmed` as ADR 7
  has it. It gives a request listing's booking the status `requested`, with an `expiresAt` that is `requestTtlSeconds` after it was
  made, and records `BookingRequested`. Either fact tells the host of a new booking, which is what the storm's hot spot asks for.
  `BookingConfirmed` is kept rather than replaced: feature 6's storm is done and still holds it.
- **A request is decided by its host alone, while it is waiting and its time is not up.** `Booking.accept` and `Booking.decline`
  refuse a caller who is not the host (`NotTheHostOfBooking`), a request no longer waiting (`BookingNotWaiting`), and a request whose
  time is up (`RequestExpired`). Accepting records `BookingRequestAccepted`; declining records `BookingDeclined`. A caller who is
  neither the traveller nor the host is told the booking is not found, as the read side does (ADR 7).
- **The calendar holds a request's nights until its time is up.** A taken night carries `holdUntil`: null for a confirmed booking,
  the request's `expiresAt` for a waiting one. A night is held at a time while its hold has not ended; a hold that has ended is
  free, and another booking may take it over. The host cannot block a held night, search and quotes do not give one, and the read
  side shows it unavailable, all at the time they are asked. `ListingCalendar.settle` makes an accepted request's nights final
  (no event: they were already its own), and `ListingCalendar.release` frees the nights a booking holds and no others, recording
  `NightsReleased` only if it held one of them.
- **A request expires two ways, and both agree.** The read side shows a request whose time is up as `expired`, with no
  `expiresAt`, from the moment it is up (`statusShownAt`, one rule for the aggregate and the read side). The sweep
  (`ExpireBookingRequestsSweep`) makes that true in the store: each due request is expired in a transaction of its own, read afresh,
  so a request its host decided meanwhile is left alone; expiring it records `BookingRequestExpired` and releases its nights in the
  same transaction, and both are durable with the state they describe (ADR 24).
- **The sweep runs on a timer the composition root starts, and is not a command.** No caller asks for it, so it is not on the
  wiring as a command, and the storm says the expiry is recorded by nobody. It runs every minute, in a context of its own, with its
  timer unreferenced so that a stopped application does not hold it open.
- **A booking is versioned, and its status is what changes.** A booking was written once (ADR 7); it now changes only in its status,
  by its host's decision or by the sweep, and each save is over the version it was read at (`UPDATE ... WHERE version = ?`),
  refused as a concurrency conflict otherwise (the rule CONC-OPTIMISTIC). The calendar's rows and the booking's row are saved in the
  same transaction as before.
- **The API.** `PUT /v1/listings/:id/booking-mode` answers `202`; `POST /v1/bookings/:id/accept` and `.../decline` answer `202`; a
  booking's read answers `status` as `requested`, `confirmed`, `declined` or `expired`, and `expiresAt` for a waiting request only.
  The listing's read answers `bookingMode`. The request's time is `BOOKING_REQUEST_TTL_SECONDS`, read at start by the composition
  root and refused there if it is not a whole number of seconds from 1.

## Consequences

- `ListingTerms` gains `bookingMode`, and `TermsOfListing` (Listings' read port) gains it too. The contract between the two contexts
  is still one port Booking owns, answered by an adapter over Listings' read port.
- The factory that makes a booking is `Booking.book`, not `Booking.confirm` as ADR 7 names it: a booking may now wait for its host.
  The rest of ADR 7 stands, including the rule that a booking is never changed except in its status.
- `BookingReadModel` gains `expiresAt`, and its `status` takes the four values above. The schema of a booking's read answers
  `expiresAt` as a string or null.
- `ICalendars.canGiveNights` and `ICalendarQueries.unavailableBetween` take the time they answer at. The handlers that ask pass the
  time of the request, so the same question at the same time gets the same answer.
- The `taken_nights` table gains `hold_until`, and `bookings` gains `expires_at` and `version`. Both are added on start for a
  database made before requests existed: its nights and bookings are confirmed, which is correct.
- A host is not notified of a new booking by a policy: the storm puts no policy on the board for it, so none is written. Its two
  facts are there for one when it is decided.

## When to revisit

When a host should hear of a new request, or of an expiry: a policy on `BookingConfirmed`, `BookingRequested` and
`BookingRequestExpired`, declared in a storm first. When cancellation arrives: a cancelled booking frees its nights by the same
`release`, which already takes a booking's nights and no others. When several servers share one database: each runs the sweep, and
the version check keeps one expiry per request; a sweep that must run once per deployment becomes a job of its own. When a
listing's calendar holds many nights, rewriting the holds on each save costs more than the nights it adds and frees.
