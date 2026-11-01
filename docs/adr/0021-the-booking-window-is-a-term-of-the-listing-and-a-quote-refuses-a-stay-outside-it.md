# 21. The booking window is a term of the listing, and a quote and a search refuse a stay outside it

## Context

Feature 17 (`conventions/storms/booking-window.yaml`) lets a host say how much notice a stay needs (0 to 30 days, 0 until
set) and how many days ahead a stay may start (1 to 730 days, 365 until set). Days count from today to the check-in, in
UTC. The storm decided where the window lives (on the Listing, as a term, like the discounts and the seasons) and who
knows today (the quote's handler, with the time as a parameter, DOMAIN-NON-DETERMINISM).

No new context and no new relationship: the Listings → Booking link already carries `ListingTerms` (ADR 4, 5, 6, 15, 16,
18, 19, 20), and a quote already reads the time it is given at (`Quote.create`'s `at`).

## Decision

- **The window is a value of the listing.** `BookingWindow` (Listings' Domain) holds a notice from 0 to 30 days and an
  advance from 1 to 730 days, whole numbers, and refuses a notice longer than the advance (`InvalidNoticeDays`,
  `InvalidAdvanceDays`, `NoticeAboveAdvance`). The `Listing` aggregate keeps it; `Listing.setBookingWindow` is the host's
  alone (`NotTheHost`), refused on an archived listing, and records `BookingWindowSet`. Setting the same window again is
  allowed and still recorded.
- **Command `SetBookingWindow`** answers 202 on `PUT /v1/listings/:id/booking-window`; the body is refused by the transport
  for its shape only (API-BODY-SHAPE), and a value outside its range, or a notice above the advance, is the operation's
  ERROR. `GET /v1/listings/:id` gains `bookingWindow: { minNoticeDays, maxAdvanceDays }`, shown as the rest of its terms.
- **`ListingTerms` carries the window.** `ITermsOfListings.findTerms` and `IPublishedListings.findPublished` answer
  `bookingWindow`; Booking's `ListingTerms` and `FoundListing` carry it through `ListingsAsTerms`, and the quote's
  `QuotedTerms` takes it as the other terms it freezes.
- **The quote decides, with the time it was given.** `QuoteStayCommandHandler` asks the time once and gives it to every rule
  that depends on it: the calendar's nights and `Quote.create`. `Quote.create` counts the days from the day of `at` to the
  check-in (`noticeDays`, UTC) and refuses a stay with less notice than the window takes (`NoticeTooShort`) or further ahead
  (`AdvanceTooLong`), after the check-in in the past. A quote given before keeps the window it was given with.
- **The search refuses such dates.** `SearchListingsQueryHandler` keeps a listing for a stay only when `allowsCheckIn` takes
  its check-in, with the same `at`. A search that gives no dates is not filtered by the window: the window is about a stay.
- **No stored time in the domain.** The window is compared with the time given, never with a clock the aggregate reads.

## Consequences

- Existing stays dated more than a year ahead, or in the past, are refused by a quote and not found by a search with dates.
  Tests that write stays in a fixed future freeze the clock in their own suite (`freezeClockAt`, which moves on with the
  real clock so that the expiry and retry tests keep their meaning), instead of changing their dates.
- A quote and a booking made from it keep the lines and window they were given with (ADR 15, ADR 19).
- A search with dates in the past finds nothing: a check-in with negative notice is less notice than the 0 days a window
  starts with.

## When to revisit

When a window must differ per room or per season, the window becomes a season-like value of the listing, and its storm is
written first. When a host must refuse a booking inside the notice after it is made (a cancellation rule), that is
Booking's cancellation policy and a new storm.
