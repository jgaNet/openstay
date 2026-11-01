# 21. A host declares the arrival days, and a quote and a search refuse the stays that start or end on other days

## Context

Request 18 (the arrival and departure days, `conventions/storms/arrival-days.yaml`) lets a host say on which weekdays a
stay may start, and on which it may end. Each is a non-empty list of `monday` … `sunday`, and every day is allowed until
the host sets them. A quote whose check-in or check-out falls on a day the listing does not allow is refused, and a search
for such dates does not find the listing. Days are those of the dates, in UTC.

The storm decided that the rule is the quote's, in Booking, and that the days are a term of the listing, `ArrivalDaysSet`,
read through `ListingTerms`. It did not say where the search decides, nor how a day list is validated and kept.

## Decision

- **The days are the listing's terms.** `ArrivalDays` is a value object of two lists, `checkInDays` and `checkOutDays`,
  validated as a whole: each list is non-empty and every name is one of the seven (`InvalidArrivalDays`, `UnknownWeekday`).
  A day repeated is kept once, and each list is kept in the order of the week, so the listing reads the same whatever order
  the host gave. Until the host sets them both lists are every day.
- **Only the host sets them, and not once archived.** `Listing.setArrivalDays` checks ownership and the archived state as the
  other host changes do, and records `ArrivalDaysSetEvent`. Stored as two JSON columns, added by a migration that gives a
  database made before them every day, as `amenities_json` was.
- **The listing reads its days as a read model.** `ListingView` gains `arrivalDays`, and `GET /v1/listings/{id}` answers it.
- **Booking decides whether a stay's dates fall on the listing's days, in `staysOnArrivalDays`.** The weekday of each date is
  that of the UTC day it starts at. A check-in on a day outside `checkInDays` is refused as `CheckInDayNotAllowed`; a
  check-out on a day outside `checkOutDays` as `CheckOutDayNotAllowed`. The two lists are judged separately.
- **The quote and the search use the same function.** `Quote.create` checks the stay after the booking window and before the
  nights, and `SearchListingsQueryHandler` drops a listing whose days do not take the stay's dates. The search only removes
  listings and never reorders them (ADR 15), so a date the search finds is a date the quote accepts.
- **A quote given before keeps its days.** Nothing reads the days again once a quote is given, as with the window (ADR 20).

## Consequences

- No context and no relationship is added. The Listings → Booking link stays the one ADR 4 declares, carried by
  `ListingTerms`, whose contract gains `arrivalDays`.
- The rule that refuses a stay lives once, in Booking's `staysOnArrivalDays`. Listings declares the days and does not decide
  which dates fall outside them.
- The HTTP shape is the one the API table gives: a body without both lists is a 400 from the transport, and a list the domain
  refuses (empty, or a name that is not a day) is the operation's ERROR, named by its exception.

## When to revisit

When a host sets days per season, or per guest count, the terms change shape and the port's contract says so. When a host
needs a day refused only for one of the two dates, or a rule that depends on the nights between them rather than on the two
ends, that is a new rule in Booking and is decided there, not in Listings.
