# 20. A host declares the booking window, and a quote and a search refuse the stays outside it

## Context

Request 17 (the booking window, `conventions/storms/booking-window.yaml`) lets a host say how much notice a stay needs,
from 0 to 30 days (0 until set), and how many days ahead a stay may start, from 1 to 730 (365 until set). Days count from
today's UTC date to the check-in date. A quote for a stay that starts with less notice, or further ahead, than the listing
takes is refused, and a search for such dates does not find the listing. A notice longer than the advance is refused when
the host sets the window.

The storm decided two things: the window is a term of the listing, `BookingWindowSet`, read by Booking through
`ListingTerms`; and the quote's handler decides with the time as a parameter, as the quote's validity already does
(DOMAIN-NON-DETERMINISM). It did not say where the search decides, nor how the window reaches the search.

## Decision

- **The window is the listing's terms.** `BookingWindow` is a value object of two whole numbers of days, validated as a
  whole: `InvalidNoticeDays` (0 to 30), `InvalidAdvanceDays` (1 to 730), and `NoticeLongerThanAdvance`, each a refusal
  naming its rule. Until the host sets it the window is 0 and 365, and `BookingWindow.unset()` says so.
- **Only the host sets it, and not once archived.** `Listing.setBookingWindow` checks ownership and the archived state as
  the other host changes do, and records `BookingWindowSet`. Stored as two columns, added by a migration that gives a
  database made before them 0 and 365.
- **The listing reads its window as a read model.** `ListingView` gains `bookingWindow`, and `GET /v1/listings/{id}`
  answers it.
- **Booking decides whether a stay is inside the window, in `stayWithinWindow`.** The days are counted from the UTC day of
  the moment to the check-in. A stay with fewer days than the notice needs is refused as `NoticeTooShort`; one starting
  more days ahead than the advance allows is refused as `StartsTooFarAhead`. The quote's `Quote.create` takes `at` as a
  parameter, defaulting to now, and checks the window with it. A past check-in is still refused first, as before.
- **The search filters by the window, with the same rule.** `SearchListingsQueryHandler` drops a listing whose window does
  not take the stay's check-in. The search only removes listings and never reorders them (ADR 15).
- **A quote given before keeps its window.** Nothing reads the window again once a quote is given, as with the discounts
  (ADR 19), so a quote or booking already given keeps what it showed.

## Consequences

- No context and no relationship is added. The Listings → Booking link stays the one ADR 4 declares, carried by
  `ListingTerms`, whose contract gains `bookingWindow`.
- The rule that refuses a stay lives once, in Booking's `stayWithinWindow`. Listings declares the days and does not decide
  which stays fall outside them.
- The search and the quote use the same function, so a date the search finds is a date the quote accepts, given the same
  moment.

## When to revisit

When a host sets a window per season, or a window that depends on the guests, the terms change shape and the port's
contract says so. When the search must be answered by the port rather than the handler, as ADR 15 anticipates for the
filters, the window filter moves into the query.
