# 7. A booking is its own aggregate; the calendar takes its nights in the same transaction; a traveller's key answers the booking it made

## Context

Feature 6 (`conventions/storms/book-instantly.yaml`) lets a signed-in traveller book from a quote that is still theirs and
valid, on a published listing, and be confirmed at once. Exactly one of several travellers who ask for the same nights at
the same moment is confirmed; a request sent twice with one `Idempotency-Key` answers the booking it made; a booked night
is unavailable in the calendar, out of search, quoted for no one, and cannot be blocked by the host; and the traveller and
the host of a listing read a booking, each their own, most recently made first.

The storm decided four things before the code: the calendar holds which booking took which night, and the booking is its
own aggregate because a listing's bookings grow without bound; the calendar and the booking are written in one transaction;
a second writer of the same calendar is refused by its version, and the base handler re-decides from a fresh read; and the
booking keeps each traveller's key with the booking it made. No context is added and no relationship is: Booking already
owns the calendar and the quotes, reads the terms of a listing through `ListingTerms` (ADR 4, ADR 5, ADR 6), and asks for
the signed-in caller through `requireSignedIn`.

## Decision

- **A booking is Booking's aggregate, `Booking`, confirmed from a quote and never changed.** `Booking.confirm` refuses, in the
  order the rules are stated: a quote that is not the caller's (`NotYourQuote`), a quote whose validity is up (`QuoteExpired`,
  at its `validUntil`), a listing that is not published (`ListingNoLongerPublished`). It copies the quote's lines, total,
  policy and stay as they were given, so a later change to the listing does not reach it (ADR 6). Its identity is generated
  there and `BookingConfirmed` is recorded there. The factory is named `confirm`, not `create`, because the storm checker
  matches each `X.create(` call against the factories of a context: two factories named `create` in one context would take each
  other's events. The time is a parameter with a default, as the quote's is.
- **The calendar takes the nights, and the booking and the calendar are saved in one transaction.** `ListingCalendar.take`
  holds each night for the booking that takes it, and refuses with `NightsTaken` when one of them is blocked or already held;
  it then takes none. `NightsTaken` is recorded with the booking that holds the nights. `BookStayCommandHandler` loads the
  calendar, takes the nights, saves the booking and the calendar, and publishes both aggregates' events, inside the
  transaction the base handler opens (`SqliteDatabase` begins it `IMMEDIATE`, so two servers on one file take turns).
- **A second writer is refused by the calendar's version, and re-decided from a fresh read.** Under one process or several, a
  calendar saved over a newer version is a `ConcurrencyConflict` (ADR 8), the base handler runs the command again from a fresh
  read, and the second request is then refused as `NightsTaken`. The third conflict is the operation's refusal.
- **A traveller's key answers the booking it made, and records nothing.** The key comes from the `Idempotency-Key` header
  and is kept with the booking (`idempotency_key`, unique per traveller). The handler looks the key up on every attempt, before
  anything else, so a request that lost the race for the nights finds the booking the other made with the same key and answers
  it. A key used by another booking at the same moment is a unique-key conflict (ADR 8), and is re-read the same way.
- **The host cannot block a night a booking holds, and the calendar shows it unavailable.** `ListingCalendar.block` refuses
  with `NightsTaken` for a range that holds a taken night. `GetCalendar` answers the blocked and the taken nights as
  unavailable (`ICalendarQueries.unavailableBetween`). `canGiveNights` counts both, so search keeps no listing for those nights
  and a quote is refused for them.
- **Who reads a booking.** `GetBooking` answers the traveller who made it and the host of its listing, and "not found" for
  anyone else. `GetMyBookings` answers the signed-in traveller's bookings, and `GetListingBookings` a listing's bookings to its
  host, both most recently made first (the rowid order of the writes, which one transaction at a time makes).
- **The API.** `POST /v1/bookings` answers `202 { operationId }`; the booking's id is the operation's result, as every
  command's created id is (ADR 3, ADR 6). `GET /v1/bookings/:id`, `GET /v1/bookings/mine` and `GET /v1/listings/:id/bookings`
  answer the shapes the feature gives.

## Consequences

- `Quote` gains a `load` on its write port (`IQuotes`), since a booking books from a quote it did not create in the same
  request. The quote is still never changed.
- `ListingCalendar` gains `takenNights` in its snapshot, and its table `taken_nights` is created on start. A database made before
  the bookings has no taken nights, which is correct: nothing was booked.
- The calendar's write saves all its taken nights each time, as it already did for its blocked nights. A listing's calendar grows
  with its bookings; the saving cost grows with it.
- `ICalendarQueries.blockedBetween` is renamed `unavailableBetween`, since it now answers the nights a booking holds as well.
- The quote's refusal `NightsNotBookable` and the calendar's `NightsTaken` are two rules with two names: the first is about a
  quote, the second is the calendar's own. A booking's refusal of a night is `NightsTaken`.

## When to revisit

When cancellation arrives: a cancelled booking frees its nights, which the calendar must release by the booking that holds them,
not by a range. When requests arrive: a request that holds nights for a traveller who has not paid is a second holder of a
night, and the calendar's rule changes from one holder to a holder with an expiry. When a calendar's taken nights grow large
enough that rewriting them on each save costs: the calendar's write becomes the nights it adds and frees, not all it holds.
