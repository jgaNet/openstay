# 7. A request holds its nights until it is decided or expires; a sweep writes the expiry down

## Context

Feature 7 (request to book) lets a host say yes or no before a stay is confirmed. The storm decided
four hot spots: the booking mode is a term of the listing, which Booking reads through ListingTerms
when a booking is made; accepting a request is a fact of its own (`BookingRequestAccepted`), not a
booking confirmed at once; a request past its time reads as expired at once, and a scheduled sweep
records `BookingRequestExpired` by nobody, releasing its nights; declining releases the nights in
the same transaction. No context and no relationship between contexts is new: the mode travels on
the existing Listings → Booking owned port (ADR 4).

## Decision

- **The mode is Listings'**: `Listing.setBookingMode()` (the value object `BookingMode`, `instant` or
  `request`, refused otherwise as `UnknownBookingMode`) records `BookingModeSet`; a listing is
  `instant` until its host sets it. `ListingTerms` gains `bookingMode`, read when a stay is booked;
  changing it later leaves a request made as it is.
- **A booking has four statuses**: `Booking.book()` (formerly `confirm()`) makes a booking confirmed
  at once (`BookingConfirmed`) or a request (`BookingRequested`) with `expiresAt = now + TTL`
  (`BOOKING_REQUEST_TTL_SECONDS`, 86400 when unset — a constructor dependency of the handler). Only
  the listing's host accepts (`BookingRequestAccepted`) or declines (`BookingDeclined`), only while
  it waits: `NotTheBookingHost`, `RequestNotWaiting`, `RequestExpired`. `expire()` refuses a booking
  that is not a request past its time.
- **The calendar holds a request's nights until a time**: a booked night carries `heldUntil` (the
  column `calendar_nights.held_until`), null for a confirmed booking. A night held past its time is
  free to everyone at once — `take()`, `block()`, search, the calendar and quotes — with no write.
  Accepting turns the hold into a booking for good (`keep()`, refused as `NightsNotAvailable` should
  the nights have been taken by someone else once free); declining and expiring `release()` the nights
  the booking still holds (`NightsReleased`). The booking and its calendar are saved in one unit of
  work, the calendar's version refusing a second writer, as in ADR 6. A booking is now saved again
  after it is made: `UPDATE ... WHERE version = ?`.
- **Reading is right without the sweep**: the read model shows a `requested` booking whose
  `expires_at` has passed as `expired`, and `expiresAt` only on a request still waiting. Time is a
  parameter of the queries (a clock with a default).
- **The sweep** is the command `ExpireBookingRequest`, which no route builds and whose guard refuses
  any caller: the wiring file exports `sweepExpiredBookingRequests(context)`, which asks the
  repository for the requests past their time (`requestsExpiredAt(now)`, a fact the rule needs) and
  sends one command each; the composition root runs it every `BOOKING_REQUEST_SWEEP_SECONDS` (60
  when unset) through `FastifyApplication.every()`, in a context with no caller and a unit of work of
  its own, so each expiry is a transaction of its own and its facts go through the outbox.

## Consequences

- A request nobody decided frees its nights at its exact time, not at the next sweep; the sweep only
  writes the history (`BookingRequestExpired`, `NightsReleased`). If a new booking took a night freed
  that way before the sweep runs, the sweep releases nothing of it.
- The sweep's command is in the inventory although the storm names no sticky for it (a storm has none
  for a timer); its actor reads as `anyone`, which no route makes true.
- Notifications still has nothing to say: the integration events that will tell the host of a new
  booking or request (Booking → Notifications, `planned`) come with the feature that needs them.
